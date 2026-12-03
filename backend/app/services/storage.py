"""Isolated temporary storage for per-job audio files with automatic cleanup.

Uses randomized filenames and isolated job directories; never trusts user
filenames for filesystem paths (02_SYSTEM_ARCHITECTURE.md §11).
"""

from __future__ import annotations

import shutil
import time
import uuid
from pathlib import Path

from fastapi import UploadFile


class UploadTooLargeError(Exception):
    def __init__(self, max_bytes: int) -> None:
        max_mb = max_bytes / (1024 * 1024)
        super().__init__(f"Uploaded file exceeds maximum size of {max_mb:.0f} MB.")
        self.max_bytes = max_bytes


class JobStorage:
    def __init__(self, base_dir: Path) -> None:
        self._base_dir = base_dir.resolve()
        self._base_dir.mkdir(parents=True, exist_ok=True)

    @property
    def base_dir(self) -> Path:
        return self._base_dir

    def create_job_dir(self, job_id: str) -> Path:
        safe_id = "".join(ch for ch in job_id if ch.isalnum() or ch in ("-", "_"))
        if not safe_id:
            raise ValueError("Invalid job_id")
        job_dir = (self._base_dir / safe_id).resolve()
        if self._base_dir not in job_dir.parents:
            raise ValueError("Path traversal detected")
        job_dir.mkdir(parents=True, exist_ok=True)
        return job_dir

    async def save_upload(
        self,
        job_id: str,
        upload: UploadFile,
        *,
        max_bytes: int,
        chunk_size: int = 1024 * 1024,
    ) -> Path:
        """Stream an uploaded file to a randomized path while enforcing max_bytes."""
        job_dir = self.create_job_dir(job_id)
        random_name = f"upload-{uuid.uuid4().hex}.bin"
        dest = job_dir / random_name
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
            self.delete_job_dir(job_id)
            raise
        finally:
            await upload.close()

        return dest

    def delete_job_dir(self, job_id: str) -> bool:
        safe_id = "".join(ch for ch in job_id if ch.isalnum() or ch in ("-", "_"))
        if not safe_id:
            return False
        job_dir = (self._base_dir / safe_id).resolve()
        if self._base_dir not in job_dir.parents:
            return False
        if job_dir.exists():
            shutil.rmtree(job_dir, ignore_errors=True)
            return True
        return False

    def cleanup_expired(self, ttl_seconds: float, *, now: float | None = None) -> int:
        """Remove job directories older than ttl_seconds; returns number removed."""
        current = now if now is not None else time.time()
        removed = 0
        if not self._base_dir.exists():
            return 0
        for child in self._base_dir.iterdir():
            if not child.is_dir():
                continue
            try:
                age = current - child.stat().st_mtime
                if age >= ttl_seconds:
                    shutil.rmtree(child, ignore_errors=True)
                    removed += 1
            except OSError:
                continue
        return removed
