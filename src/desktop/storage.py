"""Keep portable data and temporary processing files beside the application."""

import hashlib
import json
import os
import shutil
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from uuid import uuid4


@contextmanager
def legacy_instance(source):
    """Hold the same per-directory mutex as Launcher.cs during the snapshot."""
    if os.name != "nt":
        yield
        return
    import ctypes
    from ctypes import wintypes

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.argtypes = [wintypes.LPVOID, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.CreateMutexW.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    digest = hashlib.sha256(str(source.absolute()).upper().encode("utf-8")).digest()
    name = "Local\\AIBase-" + digest.hex("-").upper()
    ctypes.set_last_error(0)
    handle = kernel.CreateMutexW(None, False, name)
    error = ctypes.get_last_error()
    if not handle:
        raise ctypes.WinError(error)
    try:
        if error == 183:  # ERROR_ALREADY_EXISTS
            raise RuntimeError("旧版正在使用数据目录，请退出旧版后再打开。")
        yield
    finally:
        kernel.CloseHandle(handle)


def migrate(source, destination):
    if destination.exists() or not (source / "workbench/index.sqlite3").is_file():
        return False
    staging = destination.parent / ("migration-" + uuid4().hex)
    database = source / "workbench/index.sqlite3"
    # An interrupted job is recovered by the API on the copy, never on the source.
    with legacy_instance(source), closing(sqlite3.connect(database, timeout=0)) as guard:
        try:
            guard.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as exc:
            if exc.sqlite_errorcode in {sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED}:
                raise RuntimeError("旧版数据库正在写入，请退出旧版后再打开。") from exc
            raise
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
        migrate(Path(legacy).absolute(), Path(os.environ["FZZC_PAPERFORMAT_DATA_DIR"]).resolve())
