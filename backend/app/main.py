"""FastAPI application factory for the LYRICA audio/lyrics/creative backend."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.alignment.aligner import WordAligner
from app.api.v1 import router as v1_router
from app.config import Settings, get_settings
from app.jobs.manager import JobManager
from app.services.rate_limiter import SlidingWindowRateLimiter
from app.services.storage import JobStorage
from app.transcription.engine import Transcriber


def create_app(
    *,
    settings: Settings | None = None,
    transcriber: Transcriber | None = None,
    aligner: WordAligner | None = None,
) -> FastAPI:
    cfg = settings or get_settings()
    storage = JobStorage(cfg.temp_dir)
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
        job_manager.start_cleanup_loop()
        try:
            yield
        finally:
            await job_manager.shutdown()

    app = FastAPI(
        title="LYRICA Backend API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.storage = storage
    app.state.job_manager = job_manager
    app.state.rate_limiter = rate_limiter

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origin_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    @app.exception_handler(Exception)
    async def safe_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "detail": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected server error occurred.",
                }
            },
        )

    app.include_router(v1_router)
    return app


app = create_app()
