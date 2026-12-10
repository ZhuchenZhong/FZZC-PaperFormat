from fzzc_paperformat_engine.config import settings
from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from fzzc_paperformat_api.routes import system, workbench


def create_app() -> FastAPI:
    settings.ensure_directories()
    app = FastAPI(title=settings.API_TITLE, version=settings.API_VERSION)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, exc: RequestValidationError):
        if request.url.path.startswith("/api/workbench/review-settings"):
            # Validation errors must never reflect a submitted secret back to the browser.
            return JSONResponse(
                status_code=422,
                content={"detail": "设置内容不完整或格式不正确，请检查后重试"},
            )
        return await request_validation_exception_handler(request, exc)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    for router in (system.router, workbench.router):
        app.include_router(router, prefix="/api")
    web = settings.WORKSPACE_ROOT / "src" / "web" / "dist"
    if (web / "index.html").is_file():
        app.mount("/", StaticFiles(directory=web, html=True), name="web")
    return app


app = create_app()
