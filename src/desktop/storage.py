"""Keep portable data and temporary processing files beside the application."""

import json
import os
import shutil
import sqlite3
from contextlib import closing
from pathlib import Path
from uuid import uuid4


def migrate(source, destination):
    if destination.exists() or not (source / "workbench/index.sqlite3").is_file():
        return False
    staging = destination.parent / ("migration-" + uuid4().hex)
    database = source / "workbench/index.sqlite3"
    with closing(sqlite3.connect(database, timeout=0)) as guard:
        guard.execute("BEGIN IMMEDIATE")
        if guard.execute("SELECT COUNT(*) FROM versions WHERE status IN ('queued','running','fixing','rechecking')").fetchone()[0]:
            raise RuntimeError("旧版还有正在处理的文档，请完成并退出旧版后再打开。")
        try:
            shutil.copytree(source, staging, ignore=shutil.ignore_patterns("index.sqlite3", "index.sqlite3-wal", "index.sqlite3-shm"))
            with closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as reader:
                with closing(sqlite3.connect(staging / "workbench/index.sqlite3")) as snapshot:
                    reader.backup(snapshot)
                    if snapshot.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                        raise RuntimeError("旧版数据复制校验失败，原数据已保留。")
            (staging / "migration.json").write_text(json.dumps({"copied_from": str(source)}, ensure_ascii=False), encoding="utf-8")
            staging.rename(destination)
        finally:
            if staging.exists():
                if staging.resolve().parent != destination.parent.resolve():
                    raise RuntimeError("Unexpected migration cleanup path.")
                shutil.rmtree(staging)
    return True


def prepare():
    storage = Path(os.environ["FZZC_PAPERFORMAT_STORAGE_DIR"]).resolve()
    for name in ("cache", "logs", "runtime"):
        (storage / name).mkdir(parents=True, exist_ok=True)
    for name in ("TMP", "TEMP", "TMPDIR"):
        os.environ[name] = str(storage / "cache")
    legacy = os.environ.get("FZZC_PAPERFORMAT_LEGACY_DATA_DIR")
    if legacy:
        migrate(Path(legacy).resolve(), Path(os.environ["FZZC_PAPERFORMAT_DATA_DIR"]).resolve())
