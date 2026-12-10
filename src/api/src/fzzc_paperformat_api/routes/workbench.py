import json
import secrets
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import httpx
from fzzc_paperformat_engine.config import settings
from fzzc_paperformat_engine.selfcheck.checker import PAPER_TYPES, RULE_VERSION, SOURCE_URL
from fzzc_paperformat_engine.selfcheck.materials import MATERIAL_TYPES
from fastapi import (
    APIRouter,
    BackgroundTasks,
    File,
    Form,
    Header,
    HTTPException,
    Request,
    UploadFile,
)
from fastapi.responses import FileResponse, HTMLResponse, Response
from pydantic import BaseModel, Field

from fzzc_paperformat_api.services import evidence_review, review_settings
from fzzc_paperformat_api.services import workbench as service
from fzzc_paperformat_api.services.document_preview import preview_document
from fzzc_paperformat_api.services.report import REPORT_CSP, render_report, word_counts


@asynccontextmanager
async def lifespan(app):
    service.initialize()
    service.recover_interrupted()
    evidence_review.initialize()
    yield


router = APIRouter(prefix="/workbench", tags=["student-selfcheck"], lifespan=lifespan)


@router.get("/review-config")
def review_config():
    return evidence_review.configuration()


@router.get("/review-settings")
def get_review_settings(response: Response):
    response.headers["Cache-Control"] = "no-store"
    try:
        return {**review_settings.public(), "csrf_token": review_settings.TOKEN}
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc


def protect_settings(request: Request, token: str):
    if not secrets.compare_digest(token, review_settings.TOKEN):
        raise HTTPException(403, "设置页面已过期，请刷新后重试")
    origin = request.headers.get("origin")
    if origin and origin not in {
        str(request.base_url).rstrip("/"),
        *settings.CORS_ORIGINS,
    }:
        raise HTTPException(403, "请从本应用的设置页面操作")


@router.put("/review-settings")
def save_review_settings(
    body: review_settings.SettingsInput,
    request: Request,
    response: Response,
    x_fzzc_paperformat_settings: Annotated[str, Header()],
):
    protect_settings(request, x_fzzc_paperformat_settings)
    response.headers["Cache-Control"] = "no-store"
    try:
        return {**review_settings.save(body), "csrf_token": review_settings.TOKEN}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    except OSError as exc:
        raise HTTPException(500, "设置未能保存，请检查本机数据目录是否可写") from exc


@router.post("/review-settings/test")
def test_review_settings(
    body: review_settings.SettingsInput,
    request: Request,
    x_fzzc_paperformat_settings: Annotated[str, Header()],
):
    protect_settings(request, x_fzzc_paperformat_settings)
    try:
        config = review_settings.candidate(body)
        if not review_settings.public(config)["model"]:
            raise ValueError("请启用模型复核并填写接口地址和模型名称")
        headers = (
            {"Authorization": "Bearer " + config["api_key"]}
            if config["api_key"]
            else {}
        )
        with httpx.Client(timeout=12, follow_redirects=False) as client:
            payload = evidence_review.read_json(
                client, "GET", config["base_url"] + "/models", headers=headers
            )
        models = payload.get("data", [])
        if not isinstance(models, list):
            raise TypeError("接口未返回兼容的模型列表，请核对接口地址")
        found = any(
            isinstance(m, dict) and m.get("id") == config["model_name"] for m in models
        )
        return {
            "ok": True,
            "message": "连接正常，已找到所选模型"
            if found
            else "连接正常，列表中未找到所填模型，请核对模型名称",
        }
    except httpx.HTTPStatusError as exc:
        code = exc.response.status_code
        detail = (
            "密钥无效或没有访问权限"
            if code in {401, 403}
            else "接口未提供模型列表；可保存设置后尝试复核"
            if code in {404, 405}
            else f"接口返回 HTTP {code}，请稍后重试"
        )
        raise HTTPException(400, detail) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(400, "连接失败，请检查接口地址和网络") from exc
    except (ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(
            400,
            str(exc)
            if isinstance(exc, ValueError) and not isinstance(exc, json.JSONDecodeError)
            else "接口未返回有效的模型列表",
        ) from exc


@router.get("/students/{student_id}/versions/{version_id}/reviews")
def reviews(student_id: str, version_id: str):
    require_version(student_id, version_id)
    return evidence_review.history(version_id)


@router.post(
    "/students/{student_id}/versions/{version_id}/reviews/{kind}", status_code=202
)
def start_review(
    student_id: str,
    version_id: str,
    kind: Literal["references", "model"],
    background: BackgroundTasks,
    x_fzzc_paperformat_review: Annotated[Literal["1"], Header()],
):
    item = require_version(student_id, version_id)
    try:
        review_id, created = evidence_review.create(item, kind)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    if created:
        background.add_task(evidence_review.run, review_id, item, kind)
    return {"id": review_id}


class Submission(BaseModel):
    upload_id: str = Field(min_length=32, max_length=32)
    student_no: str = Field(max_length=32)
    name: str = Field(max_length=30)
    title: str = Field(max_length=200)
    paper_type: str | None = None
    material_type: str | None = None
    confirmed: bool = False


@router.get("/standard")
def standard():
    return {
        "version": RULE_VERSION,
        "name": "至诚学院 · 2027 届",
        "source_url": SOURCE_URL,
        "paper_types": PAPER_TYPES,
        "material_types": MATERIAL_TYPES,
        "formats": ["doc", "docx"],
    }


@router.post("/uploads")
def upload(file: Annotated[UploadFile, File()]):
    try:
        return service.inspect_upload(file)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/process", status_code=202)
def process(
    file: Annotated[UploadFile, File()],
    background: BackgroundTasks,
    material_type: Annotated[str | None, Form()] = None,
):
    try:
        inspected = service.inspect_upload(file)
        if material_type:
            if material_type not in MATERIAL_TYPES:
                raise ValueError("请选择支持的材料规范")
            inspected["material_type"] = material_type
        values = inspected["identity"]["values"]
        if (
            inspected["identity"]["warnings"]
            or inspected["material_type"] not in MATERIAL_TYPES
        ):
            return {**inspected, "version": None}
        version_id = service.create_version(
            inspected["upload_id"],
            values["student_no"],
            values["name"],
            values["title"],
            inspected["paper_type"],
            bool(material_type),
            inspected["material_type"],
        )
        background.add_task(service.run_check, version_id)
        return {**inspected, "version": service.get_version(version_id)}
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/versions", status_code=202)
def submit(body: Submission, background: BackgroundTasks):
    try:
        version_id = service.create_version(**body.model_dump())
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    background.add_task(service.run_check, version_id)
    return service.get_version(version_id)


@router.get("/students")
def students():
    return service.list_students()


@router.get("/students/{student_id}/versions")
def versions(student_id: str):
    return service.list_versions(student_id)


def require_version(student_id, version_id):
    item = service.get_version(version_id, student_id)
    if not item:
        raise HTTPException(404, "未找到该学生的检查记录")
    return item


@router.get("/students/{student_id}/versions/{version_id}")
def detail(student_id: str, version_id: str):
    item = require_version(student_id, version_id)
    if item["result"]:
        item["result"]["statistics"] = word_counts(
            item["result"]["blocks"], item["material_type"]
        )
    return item


@router.post("/students/{student_id}/versions/{version_id}/recheck", status_code=202)
def recheck(
    student_id: str,
    version_id: str,
    background: BackgroundTasks,
    paper_type: str | None = None,
    material_type: str | None = None,
):
    item = require_version(student_id, version_id)
    if item["status"] not in {"completed", "failed"}:
        raise HTTPException(409, "这份文档仍在处理中")
    material = material_type or item["material_type"]
    if material not in MATERIAL_TYPES:
        raise HTTPException(400, "请选择材料类型")
    selected = paper_type or (
        item["paper_type"] if item["paper_type"] in PAPER_TYPES else "unclassified"
    )
    if material == "thesis" and selected not in PAPER_TYPES:
        raise HTTPException(400, "请选择论文类型")
    # Re-check is a new version, preserving the original record and report.
    from starlette.datastructures import UploadFile as StoredUpload

    with service.original_path(version_id, student_id).open("rb") as handle:
        inspected = service.inspect_upload(
            StoredUpload(file=handle, filename=item["filename"])
        )
    new_id = service.create_version(
        inspected["upload_id"],
        item["student_no"],
        item["name"],
        item["title"],
        selected,
        True,
        material,
    )
    background.add_task(service.run_check, new_id)
    return service.get_version(new_id)


@router.post("/students/{student_id}/versions/{version_id}/retry", status_code=202)
def retry(student_id: str, version_id: str, background: BackgroundTasks):
    require_version(student_id, version_id)
    if not service.retry(version_id, student_id):
        raise HTTPException(409, "只有检查失败的记录可以重试")
    background.add_task(service.run_check, version_id)
    return {"status": "queued"}


@router.get("/students/{student_id}/versions/{version_id}/original")
def original(student_id: str, version_id: str):
    item = require_version(student_id, version_id)
    path = service.original_path(version_id, student_id)
    if not path or not path.exists():
        raise HTTPException(404, "原稿文件缺失")
    return FileResponse(
        path,
        filename=item["filename"],
        media_type="application/msword"
        if path.suffix.lower() == ".doc"
        else "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@router.get("/students/{student_id}/versions/{version_id}/corrected")
def corrected(student_id: str, version_id: str):
    item = require_version(student_id, version_id)
    path = service.corrected_path(version_id, student_id)
    if not path:
        raise HTTPException(404, "这条记录还没有修复稿，请重新检测")
    return FileResponse(
        path,
        filename=f"{item['filename'].rsplit('.', 1)[0]}_修改后.docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@router.get("/students/{student_id}/versions/{version_id}/preview/{variant}")
def preview(
    student_id: str, version_id: str, variant: Literal["original", "corrected"]
):
    item = require_version(student_id, version_id)
    if item["status"] != "completed":
        raise HTTPException(409, "文档仍在处理中")
    path = (
        service.original_path(version_id, student_id)
        if variant == "original"
        else service.corrected_path(version_id, student_id)
    )
    if not path or not path.is_file():
        raise HTTPException(404, "这份文档无法预览，请重新检测")
    try:
        payload = preview_document(path)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return Response(
        payload,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/students/{student_id}/versions/{version_id}/annotated")
def annotated(student_id: str, version_id: str):
    item = require_version(student_id, version_id)
    corrected = service.corrected_path(version_id, student_id)
    path = corrected.with_name("annotated.docx") if corrected else None
    if not path or not path.is_file() or not item["result"].get("annotated_sha256"):
        raise HTTPException(404, "这条记录还没有批注版，请重新检测")
    return FileResponse(
        path,
        filename=f"{item['filename'].rsplit('.', 1)[0]}_含批注.docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@router.get("/students/{student_id}/versions/{version_id}/report")
def report(student_id: str, version_id: str):
    item = require_version(student_id, version_id)
    result = item["result"]
    if not result:
        raise HTTPException(409, "检查尚未完成")
    html = render_report(item)
    return HTMLResponse(
        html,
        headers={
            "Content-Disposition": 'attachment; filename="zhicheng-selfcheck.html"',
            "Content-Security-Policy": REPORT_CSP,
        },
    )
