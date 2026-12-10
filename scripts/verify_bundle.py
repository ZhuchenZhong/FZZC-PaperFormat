"""Fail closed when a release carries private inputs or engine source."""

import argparse
import re
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

ENGINE = "fzzc_paperformat_engine"
SENSITIVE = re.compile(rb"(?:gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{30,}|sk-proj-[A-Za-z0-9_-]{30,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)")


def audit_wheel(path):
    with ZipFile(path) as archive:
        names = archive.namelist()
        native = [n for n in names if n.startswith(ENGINE + ".") and n.endswith((".pyd", ".so")) and "/" not in n]
        if len(native) != 1:
            raise ValueError("Engine wheel must contain exactly one native module.")
        for name in names:
            metadata = name.startswith(ENGINE + "-") and ".dist-info/" in name
            if name not in native and not metadata:
                raise ValueError(f"Unexpected wheel member: {name}")
            if PurePosixPath(name).suffix in {".py", ".pyc", ".pyo", ".c", ".cpp", ".h", ".json"}:
                raise ValueError(f"Source or rule data in engine wheel: {name}")
            if SENSITIVE.search(archive.read(name)):
                raise ValueError(f"Credential pattern in wheel member: {name}")
        magic = archive.read(native[0])[:4]
        if not (magic.startswith(b"MZ") or magic in {b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe"}):
            raise ValueError("Engine is not a native PE/Mach-O binary.")
    print(f"Binary-only engine verified: {path.name}")


def audit_tree(root):
    count = 0
    for file in root.rglob("*"):
        if file.is_symlink() or not file.is_file():
            continue
        relative = file.relative_to(root)
        parts = set(relative.parts)
        if parts & {"archive", ".git", "originals", "corrected", "workbench", "tests"}:
            raise ValueError(f"Private/development directory in payload: {relative}")
        if file.name in {"rules.json", "catalog.json", "review-settings.json", "zhicheng-logo.png"} or file.suffix in {".sqlite", ".sqlite3", ".pdb"} or file.name.startswith(".env"):
            raise ValueError(f"Private data in payload: {relative}")
        if ENGINE in parts:
            raise ValueError(f"Uncompiled engine package in payload: {relative}")
        if file.suffix in {".py", ".js", ".json", ".txt", ".ps1", ".html", ".md"} and SENSITIVE.search(file.read_bytes()):
            raise ValueError(f"Credential pattern in payload: {relative}")
        count += 1
    natives = list(root.rglob(ENGINE + "*.pyd")) + list(root.rglob(ENGINE + "*.so"))
    if len(natives) != 1:
        raise ValueError("Payload must have exactly one compiled engine.")
    print(f"Payload verified: {count} files, one native engine, no engine source or user records.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    if args.path.suffix == ".whl":
        audit_wheel(args.path)
    else:
        audit_tree(args.path)
