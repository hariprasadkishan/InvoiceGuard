"""Upload validation, magic-byte signature verification, hashing, and safe storage."""
from __future__ import annotations

import hashlib
import os
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path

ALLOWED_EXTENSIONS: dict[str, tuple[str, str]] = {
    ".pdf": ("application/pdf", ".pdf"),
    ".png": ("image/png", ".png"),
    ".jpg": ("image/jpeg", ".jpg"),
    ".jpeg": ("image/jpeg", ".jpg"),
}

MAGIC_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    ".pdf": (b"%PDF-",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
}


class FileValidationError(ValueError):
    """Raised when an uploaded file fails type, size, or signature validation."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class ValidatedFile:
    original_filename: str
    canonical_ext: str
    mime_type: str
    file_size_bytes: int
    sha256_hash: str


def sanitize_display_filename(raw_name: str | None) -> str:
    """Clean a user-supplied filename for display/database metadata only.

    Never use the returned value as a filesystem path.
    """
    if not raw_name:
        return "uploaded_invoice"

    base = Path(raw_name.replace("\\", "/")).name
    cleaned = re.sub(r"[^A-Za-z0-9._ -]+", "_", base).strip()
    cleaned = cleaned.strip(".") or "uploaded_invoice"

    if len(cleaned) > 180:
        suffix = Path(cleaned).suffix[:10]
        stem = cleaned[: 180 - len(suffix)]
        cleaned = f"{stem}{suffix}"
    return cleaned


def compute_sha256(data: bytes) -> str:
    """Compute hex-encoded SHA-256 hash of raw file bytes."""
    return hashlib.sha256(data).hexdigest()


def detect_magic_mime(data: bytes) -> str | None:
    """Identify supported file type from leading magic bytes."""
    for ext, signatures in MAGIC_SIGNATURES.items():
        if any(data.startswith(sig) for sig in signatures):
            return ALLOWED_EXTENSIONS[ext][0]
    return None


def validate_upload_bytes(
    raw_filename: str | None,
    data: bytes,
    max_upload_bytes: int,
) -> ValidatedFile:
    """Validate uploaded filename extension, emptiness, size cap, and magic bytes."""
    display_name = sanitize_display_filename(raw_filename)
    ext = Path(display_name).suffix.lower()

    if ext not in ALLOWED_EXTENSIONS:
        raise FileValidationError(
            f"Unsupported file extension '{ext or '(none)'}'. Allowed formats: PDF, PNG, JPG, JPEG.",
            status_code=400,
        )

    size = len(data)
    if size == 0:
        raise FileValidationError("The uploaded file is empty.", status_code=400)

    if size > max_upload_bytes:
        max_mb = max_upload_bytes // (1024 * 1024)
        raise FileValidationError(
            f"File exceeds the maximum allowed size of {max_mb} MB.",
            status_code=413,
        )

    expected_mime, canonical_ext = ALLOWED_EXTENSIONS[ext]
    signatures = MAGIC_SIGNATURES[ext]
    if not any(data.startswith(sig) for sig in signatures):
        detected_mime = detect_magic_mime(data)
        if detected_mime:
            raise FileValidationError(
                f"File signature mismatch: extension '{ext}' does not match detected content ({detected_mime}).",
                status_code=400,
            )
        raise FileValidationError(
            f"Invalid file signature for '{ext}'. File content is corrupted or not a supported PDF/PNG/JPG.",
            status_code=400,
        )

    return ValidatedFile(
        original_filename=display_name,
        canonical_ext=canonical_ext,
        mime_type=expected_mime,
        file_size_bytes=size,
        sha256_hash=compute_sha256(data),
    )


def save_hashed_file(
    data: bytes,
    sha256_hash: str,
    canonical_ext: str,
    upload_dir: Path,
) -> Path:
    """Persist file using only its SHA-256 hash and canonical extension."""
    upload_dir.mkdir(parents=True, exist_ok=True)
    target = (upload_dir / f"{sha256_hash}{canonical_ext}").resolve()

    if target.parent != upload_dir.resolve():
        raise FileValidationError("Invalid storage path.", status_code=400)

    if not target.exists():
        fd, tmp_name = tempfile.mkstemp(
            dir=str(upload_dir),
            prefix=f".{sha256_hash}.",
            suffix=f"{canonical_ext}.tmp",
        )
        tmp_path = Path(tmp_name)
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
            tmp_path.replace(target)
        except Exception:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)
            raise
    return target
