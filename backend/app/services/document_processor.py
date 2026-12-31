"""PDF and image processing service using PyMuPDF (fitz) and Pillow."""
from __future__ import annotations

import io
import shutil
from dataclasses import dataclass
from pathlib import Path

import pymupdf
from PIL import Image, ImageOps, UnidentifiedImageError


class DocumentProcessingError(RuntimeError):
    """Raised when a PDF or image cannot be parsed, exceeds limits, or fails rendering."""

    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class ProcessedDocument:
    page_count: int
    has_embedded_text: bool
    embedded_text: str | None
    rendered_pages: list[str]


def process_pdf(
    pdf_path: Path,
    file_hash: str,
    rendered_pages_dir: Path,
    *,
    max_pages: int = 15,
    render_dpi: int = 150,
    backend_root: Path | None = None,
) -> ProcessedDocument:
    """Extract embedded text and render each page of a PDF to PNG via PyMuPDF.

    Handles scanned/image-only PDFs gracefully (has_embedded_text=False, embedded_text=None).
    """
    # Open from memory bytes so PyMuPDF cannot leak an OS file lock on corrupt PDFs (Windows).
    try:
        pdf_bytes = pdf_path.read_bytes()
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    except Exception as exc:
        raise DocumentProcessingError(
            f"Unable to open PDF document: {type(exc).__name__}.",
            status_code=422,
        ) from exc

    out_dir: Path | None = None
    try:
        if doc.needs_pass:
            raise DocumentProcessingError(
                "Password-protected PDFs are not supported. Upload an unlocked PDF.",
                status_code=422,
            )

        page_count = doc.page_count
        if page_count == 0:
            raise DocumentProcessingError("PDF document contains no pages.", status_code=422)

        if page_count > max_pages:
            raise DocumentProcessingError(
                f"PDF has {page_count} pages, exceeding the maximum limit of {max_pages} pages.",
                status_code=422,
            )

        out_dir = (rendered_pages_dir / file_hash).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)

        zoom = render_dpi / 72.0
        matrix = pymupdf.Matrix(zoom, zoom)

        page_texts: list[str] = []
        rendered_paths: list[str] = []

        for idx in range(page_count):
            page = doc.load_page(idx)
            raw_text = (page.get_text("text") or "").strip()
            if raw_text:
                page_texts.append(f"--- Page {idx + 1} ---\n{raw_text}")

            pix = page.get_pixmap(matrix=matrix, alpha=False)
            page_file = out_dir / f"page_{idx + 1:03d}.png"
            pix.save(str(page_file))

            if backend_root is not None:
                try:
                    rendered_paths.append(page_file.relative_to(backend_root).as_posix())
                except ValueError:
                    rendered_paths.append(page_file.as_posix())
            else:
                rendered_paths.append(page_file.as_posix())

        combined_text = "\n\n".join(page_texts) if page_texts else None
        return ProcessedDocument(
            page_count=page_count,
            has_embedded_text=bool(combined_text),
            embedded_text=combined_text,
            rendered_pages=rendered_paths,
        )
    except DocumentProcessingError:
        if out_dir is not None:
            shutil.rmtree(out_dir, ignore_errors=True)
        raise
    except Exception as exc:
        if out_dir is not None:
            shutil.rmtree(out_dir, ignore_errors=True)
        raise DocumentProcessingError(
            f"PDF processing failed: {type(exc).__name__}.",
            status_code=422,
        ) from exc
    finally:
        doc.close()


def process_image(
    image_bytes: bytes,
    expected_mime: str,
    *,
    file_hash: str | None = None,
    rendered_pages_dir: Path | None = None,
    backend_root: Path | None = None,
) -> ProcessedDocument:
    """Verify image integrity, format consistency, and normalize EXIF rotation via Pillow.

    When an image carries a non-default EXIF Orientation tag (common on phone camera
    uploads), an upright PNG copy is saved in rendered_pages_dir while preserving
    the original uploaded file bytes and SHA-256 hash intact.
    """
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            img.verify()
        with Image.open(io.BytesIO(image_bytes)) as img:
            detected_format = (img.format or "").upper()
            width, height = img.size
            exif = img.getexif()
            orientation = int(exif.get(274, 1)) if exif else 1
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise DocumentProcessingError(
            "Image file is corrupted or unreadable.",
            status_code=422,
        ) from exc

    if width <= 0 or height <= 0:
        raise DocumentProcessingError("Image has invalid dimensions.", status_code=422)

    valid_formats = {
        "image/png": {"PNG"},
        "image/jpeg": {"JPEG", "MPO"},
    }
    if detected_format not in valid_formats.get(expected_mime, set()):
        raise DocumentProcessingError(
            f"Image content format '{detected_format or 'unknown'}' does not match expected type '{expected_mime}'.",
            status_code=400,
        )

    rendered_paths: list[str] = []
    if orientation != 1 and file_hash and rendered_pages_dir is not None:
        try:
            with Image.open(io.BytesIO(image_bytes)) as img:
                upright = ImageOps.exif_transpose(img).convert("RGB")
                out_dir = (rendered_pages_dir / file_hash).resolve()
                out_dir.mkdir(parents=True, exist_ok=True)
                page_file = out_dir / "page_001.png"
                upright.save(str(page_file), format="PNG")
            if backend_root is not None:
                try:
                    rendered_paths.append(page_file.relative_to(backend_root).as_posix())
                except ValueError:
                    rendered_paths.append(page_file.as_posix())
            else:
                rendered_paths.append(page_file.as_posix())
        except Exception:
            # Keep original image usable even if EXIF transposition fails
            rendered_paths = []

    return ProcessedDocument(
        page_count=1,
        has_embedded_text=False,
        embedded_text=None,
        rendered_pages=rendered_paths,
    )
