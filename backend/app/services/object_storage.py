"""Swappable durable audio/artifact storage backend (local filesystem / S3-ready).

All keys are sanitized and confined to base_dir. Original audio is preserved
until retention expiry or explicit deletion so users can re-align corrected
lyrics without re-uploading.
"""

from __future__ import annotations

import shutil
import uuid
from pathlib import Path
from typing import Protocol

from fastapi import UploadFile

from app.services.storage import UploadTooLargeError


class StorageBackend(Protocol):
    def resolve_path(self, key: str) -> Path: ...
    async def save_upload(
        self, song_id: str, upload: UploadFile, *, ext: str, max_bytes: int
    ) -> tuple[str, int]: ...
    def put_file(self, key: str, source_path: Path) -> str: ...
    def exists(self, key: str) -> bool: ...
    def delete_prefix(self, prefix: str) -> bool: ...
    def health_check(self) -> bool: ...


class LocalStorageBackend:
    def __init__(self, base_dir: Path) -> None:
        self._base_dir = base_dir.resolve()
        self._base_dir.mkdir(parents=True, exist_ok=True)

    @property
    def base_dir(self) -> Path:
        return self._base_dir

    def resolve_path(self, key: str) -> Path:
        clean = key.lstrip("/\\").replace("\\", "/")
        target = (self._base_dir / clean).resolve()
        if target != self._base_dir and self._base_dir not in target.parents:
            raise ValueError("Invalid storage key: path traversal blocked")
        return target

    async def save_upload(
        self,
        song_id: str,
        upload: UploadFile,
        *,
        ext: str,
        max_bytes: int,
        chunk_size: int = 1024 * 1024,
    ) -> tuple[str, int]:
        safe_ext = "".join(ch for ch in ext.lower() if ch.isalnum())[:8] or "bin"
        key = f"songs/{song_id}/original_{uuid.uuid4().hex[:8]}.{safe_ext}"
        dest = self.resolve_path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        total = 0
        try:
            with dest.open("wb") as handle:
                while True:
                    chunk = await upload.read(chunk_size)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > max_bytes:
                        raise UploadTooLargeError(max_bytes)
                    handle.write(chunk)
        except Exception:
            if dest.exists():
                dest.unlink(missing_ok=True)
            raise
        finally:
            await upload.close()
        return key, total

    def put_file(self, key: str, source_path: Path) -> str:
        dest = self.resolve_path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if source_path.resolve() != dest:
            shutil.copy2(source_path, dest)
        return key

    def exists(self, key: str) -> bool:
        try:
            return self.resolve_path(key).is_file()
        except ValueError:
            return False

    def delete_prefix(self, prefix: str) -> bool:
        try:
            target = self.resolve_path(prefix)
        except ValueError:
            return False
        if target.is_dir():
            shutil.rmtree(target, ignore_errors=True)
            return True
        if target.is_file():
            target.unlink(missing_ok=True)
            return True
        return False

    def health_check(self) -> bool:
        try:
            self._base_dir.mkdir(parents=True, exist_ok=True)
            return self._base_dir.is_dir()
        except OSError:
            return False
