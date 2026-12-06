"""FastAPI application factory for the LYRICA audio/lyrics/creative backend."""

from __future__ import annotations

import logging
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.alignment.aligner import WordAligner
from app.alignment.forced_aligner import CacheAwareForcedAligner
from app.api.v1 import router as v1_router
from app.api.v2_songs import router as v2_songs_router
from app.api.v3_lookup import router as v3_lookup_router
from app.config import Settings, get_settings
from app.db.session import Database
from app.jobs.manager import JobManager
from app.lyrics_providers.base import LyricsProvider
from app.lyrics_providers.resolver import LyricsResolver
from app.services.object_storage import LocalStorageBackend
from app.services.rate_limiter import SlidingWindowRateLimiter
from app.services.storage import JobStorage
from app.transcription.engine import Transcriber
from app.worker.runner import JobEventHub, SongWorker

logger = logging.getLogger("lyrica.api")


def create_app(
    *,
    settings: Settings | None = None,
    transcriber: Transcriber | None = None,
    aligner: WordAligner | None = None,
    forced_aligner: CacheAwareForcedAligner | None = None,
    lyrics_providers: list[LyricsProvider] | None = None,
) -> FastAPI:
    cfg = settings or get_settings()
    storage = JobStorage(cfg.temp_dir)
    object_storage = LocalStorageBackend(cfg.storage_dir)
    db = Database(cfg.effective_database_url)
    lyrics_resolver = LyricsResolver(db, providers=lyrics_providers)
    event_hub = JobEventHub()
    song_worker = SongWorker(
        cfg,
        db,
        object_storage,
        event_hub,
        transcriber=transcriber,
        aligner=forced_aligner,
    )
    job_manager = JobManager(
        cfg,
        storage,
        transcriber=transcriber,
        aligner=aligner,
    )
    rate_limiter = SlidingWindowRateLimiter(
        max_requests=cfg.rate_limit_requests,
        window_seconds=cfg.rate_limit_window_seconds,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        await db.init_schema()
        job_manager.start_cleanup_loop()
        if cfg.run_inline_worker:
            song_worker.start()
        try:
            yield
        finally:
            await song_worker.stop()
            await job_manager.shutdown()
            await db.close()

    app = FastAPI(
        title="LYRICA Backend API",
        version="2.0.0",
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.storage = storage
    app.state.object_storage = object_storage
    app.state.db = db
    app.state.lyrics_resolver = lyrics_resolver
    app.state.event_hub = event_hub
    app.state.song_worker = song_worker
    app.state.job_manager = job_manager
    app.state.rate_limiter = rate_limiter

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_origin_regex=r"^chrome-extension://[a-z]{32}$",
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "Range"],
        expose_headers=["Content-Range", "Accept-Ranges", "Content-Disposition"],
    )

    @app.middleware("http")
    async def attach_request_id(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or f"req_{uuid.uuid4().hex[:10]}"
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.exception_handler(Exception)
    async def safe_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        req_id = getattr(request.state, "request_id", "unknown")
        logger.exception("Unhandled API error [%s]", req_id)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected server error occurred.",
                },
                "request_id": req_id,
            },
        )

    app.include_router(v1_router)
    app.include_router(v2_songs_router)
    app.include_router(v3_lookup_router)
    return app


app = create_app()
