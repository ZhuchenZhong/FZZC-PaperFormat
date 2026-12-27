"""Local student filing and immutable manuscript versions; no account system."""

import hashlib
import json
import logging
import re
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fzzc_paperformat_engine.config import settings
from fzzc_paperformat_engine.selfcheck.annotations import annotate_document
from fzzc_paperformat_engine.selfcheck.checker import PAPER_TYPES, check_document, compare_reports
from fzzc_paperformat_engine.selfcheck.conversion import normalize_word
from fzzc_paperformat_engine.selfcheck.corrector import correct_document
from fzzc_paperformat_engine.selfcheck.document import compact, read_document
from fzzc_paperformat_engine.selfcheck.formatting import infer_paper_type
from fzzc_paperformat_engine.selfcheck.materials import MATERIAL_TYPES, material_evidence
from fzzc_paperformat_engine.selfcheck.rendering import apply_layout_report, layout_changed, layout_fixes, refresh_layout
from fzzc_paperformat_engine.selfcheck.consistency import compare_materials

logger = logging.getLogger(__name__)


def root() -> Path:
    return settings.DATA_DIR / "workbench"


@contextmanager
def database():
    connection = sqlite3.connect(root() / "index.sqlite3", timeout=30)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    root().mkdir(parents=True, exist_ok=True)
    with database() as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS students (
                id TEXT PRIMARY KEY, student_no TEXT NOT NULL, name TEXT NOT NULL,
                UNIQUE(student_no, name)
            );
            CREATE TABLE IF NOT EXISTS papers (
                id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id),
                title TEXT NOT NULL, title_key TEXT NOT NULL,
                material_type TEXT NOT NULL DEFAULT 'thesis',
                UNIQUE(student_id, title_key, material_type)
            );
            CREATE TABLE IF NOT EXISTS uploads (
                id TEXT PRIMARY KEY, filename TEXT NOT NULL, relative_path TEXT NOT NULL,
                sha256 TEXT NOT NULL, identity_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS versions (
                id TEXT PRIMARY KEY, paper_id TEXT NOT NULL REFERENCES papers(id),
                upload_id TEXT NOT NULL UNIQUE REFERENCES uploads(id),
                number INTEGER NOT NULL, paper_type TEXT NOT NULL, status TEXT NOT NULL,
                created_at TEXT NOT NULL, result_json TEXT, error TEXT,
                identity_confirmed INTEGER NOT NULL,
                material_type TEXT NOT NULL DEFAULT 'thesis',
                UNIQUE(paper_id, number)
            );
        """)
        if "material_type" not in {
            r["name"] for r in db.execute("PRAGMA table_info(papers)")
        }:
            backup_dir = root() / "backups"
            backup_dir.mkdir(exist_ok=True)
            backup_path = backup_dir / f"before-material-types-{uuid4().hex}.sqlite3"
            with sqlite3.connect(backup_path) as backup:
                db.backup(backup)
                if backup.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                    raise RuntimeError("归档数据库备份校验失败")
            db.execute("PRAGMA foreign_keys=OFF")
            try:
                db.execute("BEGIN IMMEDIATE")
                db.execute("""CREATE TABLE papers_new (
                    id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id),
                    title TEXT NOT NULL, title_key TEXT NOT NULL,
                    material_type TEXT NOT NULL DEFAULT 'thesis',
                    UNIQUE(student_id, title_key, material_type))""")
                db.execute(
                    "INSERT INTO papers_new SELECT id,student_id,title,title_key,'thesis' FROM papers"
                )
                db.execute("DROP TABLE papers")
                db.execute("ALTER TABLE papers_new RENAME TO papers")
                db.execute(
                    "ALTER TABLE versions ADD COLUMN material_type TEXT NOT NULL DEFAULT 'thesis'"
                )
                if db.execute("PRAGMA foreign_key_check").fetchall():
                    raise RuntimeError("归档数据库关联校验失败")
                db.commit()
            except Exception:
                db.rollback()
                raise
            finally:
                db.execute("PRAGMA foreign_keys=ON")


def recover_interrupted():
    with database() as db:
        db.execute(
            "UPDATE versions SET status='failed', error=? WHERE status IN ('queued','running','fixing','rechecking')",
            ("服务上次退出时检查未完成，请重新检查；原稿已保留。",),
        )


def now():
    return datetime.now(UTC).isoformat()


def original_name(filename, suffix):
    """Keep the stored file's type even for names truncated by older releases."""
    name = (filename or "论文").replace("\\", "/").rsplit("/", 1)[-1]
    stem = Path(name).stem if Path(name).suffix.lower() in {".doc", ".docx"} else name
    return stem[:200 - len(suffix)] + suffix


def inspect_upload(upload):
    suffix = Path(upload.filename or "").suffix.lower()
    if suffix not in {".doc", ".docx"}:
        raise ValueError("请上传 DOC 或 DOCX 文档")
    upload_id = uuid4().hex
    directory = root() / "originals" / upload_id
    directory.mkdir(parents=True)
    path = directory / f"original{suffix}"
    try:
        total = 0
        digest = hashlib.sha256()
        with path.open("xb") as handle:
            while chunk := upload.file.read(1024 * 1024):
                total += len(chunk)
                if total > 40 * 1024 * 1024:
                    raise ValueError("文件超过 40 MB，请压缩文档图片后重试")
                digest.update(chunk)
                handle.write(chunk)
        return _register_upload(upload_id, path, upload.filename, digest.hexdigest())
    except Exception:
        shutil.rmtree(directory)
        raise


def _register_upload(upload_id, path, filename, sha256):
    document = read_document(normalize_word(path))
    identity = document["identity"]
    evidence = material_evidence(document)
    material_type = evidence["type"]
    identity["warnings"].extend(evidence["warnings"])
    identity["suggested_material"] = evidence["suggested"]
    identity["detected_material"] = material_type
    identity["detected_paper_type"] = infer_paper_type(document)
    with database() as db:
        conflicts = db.execute(
            "SELECT student_no,name FROM students WHERE student_no=? AND name<>?",
            (identity["values"]["student_no"], identity["values"]["name"]),
        ).fetchall()
        if conflicts:
            identity["warnings"].append(
                "该学号已有其他姓名的记录，请核对姓名和学号"
            )
        filename = original_name(filename, path.suffix.lower())
        db.execute(
            "INSERT INTO uploads VALUES (?,?,?,?,?,?)",
            (
                upload_id,
                filename,
                path.resolve().relative_to(root().resolve()).as_posix(),
                sha256,
                json.dumps(identity, ensure_ascii=False),
                now(),
            ),
        )
    return {
        "upload_id": upload_id,
        "filename": filename,
        "identity": identity,
        "material_type": material_type,
        "paper_type": identity["detected_paper_type"],
    }


def recheck_submission(item, path, material_type, paper_type):
    """Keep explicit decisions. Reconcile old automatic values before allocating a version."""
    with path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    if digest != item["sha256"]:
        raise ValueError("原稿内容与归档记录不同，请重新上传")
    # Versions share the immutable original. Each has its own inspection, report and output.
    inspected = _register_upload(uuid4().hex, path, item["filename"], digest)
    old = item["identity"]
    fresh = inspected["identity"]
    labels = {"name": "姓名", "student_no": "学号", "title": "题目"}
    # Legacy rechecks and material selections also set identity_confirmed.
    # Keep previous edits in the form but ask once if their origin is unclear.
    confirmed = bool(old.get("confirmed_by_user"))
    values, changed = {}, []
    for key, label in labels.items():
        detected = fresh["values"][key]
        edited = item["identity_confirmed"] and old.get("values", {}).get(key) != item[key]
        values[key] = item[key] if confirmed or edited else detected
        if not confirmed and item[key] != detected:
            changed.append(f"{label}（识别为“{detected}”）" if edited and detected else label)
    selected = bool(old.get("material_selected") or material_type and material_type != item["material_type"])
    material = material_type if selected else None
    if not material:
        material = item["material_type"] if confirmed or selected else inspected["material_type"]
    if material and material != item["material_type"] and not selected:
        changed.append("材料类型")
    if changed:
        fresh["warnings"].append("本次识别的" + "、".join(changed) + "与原记录不同，请核对")
    paper = paper_type or (
        item["paper_type"] if confirmed or item["paper_type"] != old.get("detected_paper_type")
        else inspected["paper_type"]
    )
    if paper not in PAPER_TYPES:
        paper = inspected["paper_type"] or "unclassified"
    new_warnings = set(fresh["warnings"]) - set(old.get("warnings", ()))
    if material not in MATERIAL_TYPES or (new_warnings if confirmed else fresh["warnings"]):
        # Persist the gate as well as displaying it. An API client may submit this
        # upload later through /versions without going through the form.
        with database() as db:
            db.execute("UPDATE uploads SET identity_json=? WHERE id=?",
                       (json.dumps(fresh, ensure_ascii=False), inspected["upload_id"]))
        fresh["values"].update(values)
        if material in MATERIAL_TYPES:
            fresh["suggested_material"] = material
        inspected.update(material_type=material, paper_type=paper, version=None)
        return inspected
    return create_version(
        inspected["upload_id"], **values, paper_type=paper, confirmed=confirmed,
        material_type=material, material_selected=selected,
    )


def create_version(
    upload_id, student_no, name, title, paper_type, confirmed, material_type=None,
    *, material_selected=False,
):
    student_no, name, title = compact(student_no), compact(name), title.strip()
    if not re.fullmatch(r"[A-Za-z0-9-]{4,32}", student_no) or not re.search(
        r"\d", student_no
    ):
        raise ValueError("学号需为 4—32 位字母、数字或连字符，且包含数字")
    if not re.fullmatch(r"[\u3400-\u9fffA-Za-z·.]{2,30}", name):
        raise ValueError("请填写完整姓名（2—30 个字符）")
    if not 2 <= len(title) <= 200:
        raise ValueError("请填写课题名称")
    with database() as db:
        # Reserve the version number and resolve filing conflicts in one transaction.
        db.execute("BEGIN IMMEDIATE")
        upload = db.execute("SELECT * FROM uploads WHERE id=?", (upload_id,)).fetchone()
        if upload is None:
            raise ValueError("上传记录不存在，请重新上传")
        existing = db.execute(
            "SELECT id FROM versions WHERE upload_id=?", (upload_id,)
        ).fetchone()
        if existing:
            return existing["id"]
        identity = json.loads(upload["identity_json"])
        detected = identity.get("detected_material")
        material_type = material_type or detected
        if material_type not in MATERIAL_TYPES:
            raise ValueError("未能确定材料类型，请选择对应规范")
        if detected and detected != material_type and not (confirmed or material_selected):
            raise ValueError("所选材料类型与文档标题不同，请核对后确认")
        if material_type == "thesis" and paper_type not in PAPER_TYPES:
            raise ValueError("请选择论文类型")
        if material_type != "thesis":
            paper_type = "not_applicable"
        conflicts = db.execute(
            "SELECT id FROM students WHERE student_no=? AND name<>?", (student_no, name)
        ).fetchall()
        changed = any(
            identity["values"].get(k) != v
            for k, v in [("student_no", student_no), ("name", name), ("title", title)]
        )
        if (identity["warnings"] or conflicts or changed) and not confirmed:
            raise ValueError("身份信息缺失、冲突或已修改，请核对并确认归档信息")
        student = db.execute(
            "SELECT id FROM students WHERE student_no=? AND name=?", (student_no, name)
        ).fetchone()
        student_id = student["id"] if student else uuid4().hex
        if not student:
            db.execute(
                "INSERT INTO students VALUES (?,?,?)", (student_id, student_no, name)
            )
        title_key = compact(title)
        paper = db.execute(
            "SELECT id,title FROM papers WHERE student_id=? AND title_key=? AND material_type=?",
            (student_id, title_key, material_type),
        ).fetchone()
        paper_id = paper["id"] if paper else uuid4().hex
        if not paper:
            db.execute(
                "INSERT INTO papers (id,student_id,title,title_key,material_type) VALUES (?,?,?,?,?)",
                (paper_id, student_id, title, title_key, material_type),
            )
        elif paper["title"] != title:
            # Versions share a space-insensitive grouping key, not a display title.
            identity["filed_title"] = title
        if confirmed or material_selected or "filed_title" in identity:
            identity["confirmed_by_user"] = bool(confirmed)
            identity["material_selected"] = bool(material_selected)
            db.execute(
                "UPDATE uploads SET identity_json=? WHERE id=?",
                (json.dumps(identity, ensure_ascii=False), upload_id),
            )
        number = db.execute(
            "SELECT COALESCE(MAX(number),0)+1 FROM versions WHERE paper_id=?",
            (paper_id,),
        ).fetchone()[0]
        version_id = uuid4().hex
        db.execute(
            "INSERT INTO versions (id,paper_id,upload_id,number,paper_type,status,created_at,identity_confirmed,material_type) VALUES (?,?,?,?,?,'queued',?,?,?)",
            (
                version_id,
                paper_id,
                upload_id,
                number,
                paper_type,
                now(),
                int(confirmed),
                material_type,
            ),
        )
    return version_id


def get_version(version_id, student_id=None):
    with database() as db:
        row = db.execute(
            """SELECT v.*, p.title, p.student_id, s.name, s.student_no,
                         u.filename, u.relative_path, u.sha256, u.identity_json
                         FROM versions v JOIN papers p ON p.id=v.paper_id
                         JOIN students s ON s.id=p.student_id JOIN uploads u ON u.id=v.upload_id
                         WHERE v.id=?""",
            (version_id,),
        ).fetchone()
    if row is None or (student_id and row["student_id"] != student_id):
        return None
    item = dict(row)
    result = item.pop("result_json")
    item["result"] = json.loads(result) if result else None
    item["identity"] = json.loads(item.pop("identity_json"))
    item["title"] = item["identity"].get("filed_title", item["title"])
    item.pop("relative_path")
    return item


def original_path(version_id, student_id):
    with database() as db:
        row = db.execute(
            """SELECT u.relative_path FROM versions v JOIN papers p ON p.id=v.paper_id
                          JOIN uploads u ON u.id=v.upload_id WHERE v.id=? AND p.student_id=?""",
            (version_id, student_id),
        ).fetchone()
    if not row:
        return None
    path = (root() / row["relative_path"].replace("\\", "/")).resolve()
    if not path.is_relative_to(root().resolve()):
        raise ValueError("文件记录路径异常")
    return path


def list_students():
    with database() as db:
        rows = db.execute("""SELECT s.*, COUNT(DISTINCT p.id) AS paper_count, COUNT(v.id) AS version_count,
                            MAX(v.created_at) AS updated_at FROM students s
                            LEFT JOIN papers p ON p.student_id=s.id LEFT JOIN versions v ON v.paper_id=p.id
                            GROUP BY s.id ORDER BY updated_at DESC, s.id""").fetchall()
    return [dict(row) for row in rows]


def list_versions(student_id):
    with database() as db:
        rows = db.execute(
            """SELECT v.id,v.paper_id,v.number,v.paper_type,v.material_type,v.status,v.created_at,p.title,u.filename,u.identity_json,v.result_json
                            FROM versions v JOIN papers p ON p.id=v.paper_id JOIN uploads u ON u.id=v.upload_id
                            WHERE p.student_id=? ORDER BY v.created_at DESC,v.number DESC""",
            (student_id,),
        ).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        item["title"] = json.loads(item.pop("identity_json")).get("filed_title", item["title"])
        result = json.loads(item.pop("result_json") or "null")
        item["summary"] = (
            None
            if not result
            else {
                "fixed": len(result.get("fixes", [])),
                "issues": result["counts"].get("issue", 0),
                "pending": result["counts"].get("pending", 0),
                "passed": result["counts"].get("pass", 0),
                "rule_version": result["rule_version"],
                "has_correction": bool(result.get("corrected_sha256")),
            }
        )
        items.append(item)
    return items


def run_check(version_id):
    with database() as db:
        claimed = db.execute(
            "UPDATE versions SET status='running',error=NULL WHERE id=? AND status='queued'",
            (version_id,),
        ).rowcount
    if not claimed:
        return
    try:
        item = get_version(version_id)
        source = original_path(version_id, item["student_id"])
        source = normalize_word(source)
        confirmed_title = item["title"] if item["identity_confirmed"] else None
        document = read_document(source, confirmed_title=confirmed_title)
        before = check_document(
            document, item["paper_type"], item["title"], item["material_type"]
        )
        set_status(version_id, "fixing")
        destination = root() / "corrected" / version_id / "corrected.docx"
        fixes = correct_document(source, destination, document, item["material_type"])
        set_status(version_id, "rechecking")
        corrected = read_document(destination, confirmed_title=confirmed_title)
        layout = refresh_layout(destination, corrected) if item["material_type"] == "thesis" else None
        if layout_changed(layout):
            corrected = read_document(destination, confirmed_title=confirmed_title)
            fixes = list(layout_fixes(layout, corrected, fixes))
        result = check_document(
            corrected, item["paper_type"], item["title"], item["material_type"]
        )
        if layout:
            apply_layout_report(result, layout, corrected)
        with database() as db:
            peers = db.execute("""SELECT v.material_type,v.number,u.identity_json,v.result_json
                FROM versions v JOIN papers p ON p.id=v.paper_id JOIN uploads u ON u.id=v.upload_id
                WHERE p.student_id=? AND v.status='completed' AND v.id<>?
                ORDER BY v.created_at DESC,v.number DESC""", (item["student_id"], version_id)).fetchall()
        records, seen = [], set()
        for peer in peers:
            if peer["material_type"] in seen:
                continue
            seen.add(peer["material_type"])
            report = json.loads(peer["result_json"] or "{}")
            front = []
            for b in report.get("blocks", []):
                if b["kind"] in {"abstract_zh", "abstract_en", "chapter", "toc"}:
                    break
                front.append(b["text"])
            records.append({"material_type": peer["material_type"], "label": MATERIAL_TYPES[peer["material_type"]] + f" V{peer['number']}", "values": json.loads(peer["identity_json"])["values"], "front_text": "\n".join(front)})
        result["findings"].extend(compare_materials(corrected, item["material_type"], records))
        from collections import Counter
        result["counts"] = {key: sum(f["status"] == key for f in result["findings"]) for key in ("pass", "issue", "pending")}
        result["category_counts"] = dict(Counter(f["category"] for f in result["findings"] if f["status"] != "pass"))
        result["fixes"] = fixes
        result["original_counts"] = before["counts"]
        result["original_findings"] = before["findings"]
        result["corrected_sha256"] = hashlib.sha256(
            destination.read_bytes()
        ).hexdigest()
        result["correction_skipped"] = document["has_revisions"]
        annotated = destination.with_name("annotated.docx")
        result["annotation_count"] = annotate_document(
            destination, annotated, result["findings"]
        )
        result["annotated_sha256"] = hashlib.sha256(annotated.read_bytes()).hexdigest()
        with database() as db:
            previous = db.execute(
                """SELECT number,result_json FROM versions WHERE paper_id=? AND number<?
                                   AND status='completed' AND paper_type=? ORDER BY number DESC LIMIT 1""",
                (item["paper_id"], item["number"], item["paper_type"]),
            ).fetchone()
            if previous:
                previous_result = json.loads(previous["result_json"])
                if previous_result["rule_version"] == result["rule_version"]:
                    result["comparison"] = {
                        "previous_version": previous["number"],
                        **compare_reports(
                            {
                                "findings": previous_result.get(
                                    "original_findings", previous_result["findings"]
                                )
                            },
                            before,
                        ),
                    }
            db.execute(
                "UPDATE versions SET status='completed',result_json=? WHERE id=?",
                (json.dumps(result, ensure_ascii=False), version_id),
            )
    except Exception:
        logger.exception("Self-check failed for version %s", version_id)
        with database() as db:
            db.execute(
                "UPDATE versions SET status='failed',error=? WHERE id=?",
                (
                    "文档检查未完成，原稿已保留。可重试；若持续失败，请检查文件是否损坏或含不支持的结构。",
                    version_id,
                ),
            )


def retry(version_id, student_id):
    item = get_version(version_id, student_id)
    if not item:
        raise ValueError("未找到该学生的版本")
    with database() as db:
        return bool(
            db.execute(
                "UPDATE versions SET status='queued',error=NULL WHERE id=? AND status='failed'",
                (version_id,),
            ).rowcount
        )


def set_status(version_id, status):
    with database() as db:
        db.execute("UPDATE versions SET status=? WHERE id=?", (status, version_id))


def corrected_path(version_id, student_id):
    item = get_version(version_id, student_id)
    if (
        not item
        or item["status"] != "completed"
        or not (item["result"] or {}).get("corrected_sha256")
    ):
        return None
    path = root() / "corrected" / item["id"] / "corrected.docx"
    return path if path.is_file() else None
