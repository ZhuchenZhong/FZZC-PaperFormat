import shutil
from pathlib import Path, PureWindowsPath
from uuid import uuid4

from fastapi import HTTPException, UploadFile


def save_upload(file: UploadFile, directory: Path, suffixes: set[str]) -> Path:
    filename = PureWindowsPath(file.filename or "upload")
    suffix = filename.suffix.lower()
    if suffix not in suffixes:
        raise HTTPException(400, f"支持的文件格式为 {'、'.join(sorted(suffixes))}")
    directory.mkdir(parents=True, exist_ok=True)
    stem = "".join(c if c.isalnum() or c in "-_." else "_" for c in filename.stem)
    stem = stem.strip(".")[:80] or "upload"
    target = directory / f"{stem}-{uuid4().hex}{suffix}"
    try:
        with target.open("xb") as handle:
            shutil.copyfileobj(file.file, handle)
    except OSError:
        target.unlink(missing_ok=True)
        raise
    return target
