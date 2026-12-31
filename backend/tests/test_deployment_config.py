"""Unit tests for Render/Vercel deployment configuration helpers."""
from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from app import config


def test_parse_origins_strips_whitespace_and_trailing_slashes():
    origins = config._parse_origins(" https://app.vercel.app/ , http://localhost:5173/ , ")
    assert origins == ["https://app.vercel.app", "http://localhost:5173"]


def test_data_dir_routes_sqlite_and_storage_when_explicit_vars_absent(monkeypatch):
    tmp_dir = Path(tempfile.mkdtemp(prefix="ig_deploy_cfg_"))
    try:
        monkeypatch.setenv("DATA_DIR", str(tmp_dir))
        monkeypatch.delenv("DATABASE_URL", raising=False)
        monkeypatch.delenv("UPLOAD_DIR", raising=False)
        monkeypatch.delenv("RENDERED_PAGES_DIR", raising=False)

        cfg = config.Settings()
        assert cfg.database_url == f"sqlite:///{(tmp_dir / 'invoiceguard.db').resolve().as_posix()}"
        assert cfg.upload_dir == (tmp_dir / "uploads").resolve()
        assert cfg.rendered_pages_dir == (tmp_dir / "rendered_pages").resolve()
        assert cfg.upload_dir.is_dir()
        assert cfg.rendered_pages_dir.is_dir()
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def test_explicit_storage_vars_override_data_dir(monkeypatch):
    base_dir = Path(tempfile.mkdtemp(prefix="ig_deploy_base_"))
    custom_uploads = Path(tempfile.mkdtemp(prefix="ig_deploy_uploads_"))
    try:
        monkeypatch.setenv("DATA_DIR", str(base_dir))
        monkeypatch.setenv("UPLOAD_DIR", str(custom_uploads))
        monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(base_dir / 'custom.db').as_posix()}")

        cfg = config.Settings()
        assert cfg.upload_dir == custom_uploads.resolve()
        assert cfg.database_url == f"sqlite:///{(base_dir / 'custom.db').as_posix()}"
        assert cfg.rendered_pages_dir == (base_dir / "rendered_pages").resolve()
    finally:
        shutil.rmtree(base_dir, ignore_errors=True)
        shutil.rmtree(custom_uploads, ignore_errors=True)


def test_render_yaml_and_vercel_json_present_and_valid():
    repo_root = Path(__file__).resolve().parent.parent.parent
    render_yaml = (repo_root / "render.yaml").read_text(encoding="utf-8")
    assert "mountPath: /var/data" in render_yaml
    assert "--port $PORT" in render_yaml
    assert "sqlite:////var/data/invoiceguard.db" in render_yaml
    assert "healthCheckPath: /api/health" in render_yaml
    assert "GEMINI_API_KEY" in render_yaml
    assert "sync: false" in render_yaml

    import json

    vercel_cfg = json.loads((repo_root / "frontend" / "vercel.json").read_text(encoding="utf-8"))
    assert vercel_cfg["rewrites"] == [{"source": "/(.*)", "destination": "/index.html"}]
