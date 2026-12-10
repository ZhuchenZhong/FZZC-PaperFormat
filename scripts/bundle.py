"""Stage the minimal portable Python and WebView2 SDK files used by the launcher."""

import argparse
import os
import shutil
import tarfile
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

RUNTIME_FILES = {
    "LICENSE.txt", "python.exe", "python3.dll", "python311.dll",
    "vcruntime140.dll", "vcruntime140_1.dll",
}
EXCLUDED_LIBS = {"test", "idlelib", "tkinter", "turtledemo", "ensurepip", "site-packages"}
WEBVIEW_FILES = (
    "lib/net462/Microsoft.Web.WebView2.Core.dll",
    "lib/net462/Microsoft.Web.WebView2.WinForms.dll",
    "runtimes/win-x64/native/WebView2Loader.dll",
)


def prune(payload):
    build = (Path(__file__).resolve().parents[1] / "build").resolve()
    python = (payload / "python").resolve(strict=True)
    if not python.is_relative_to(build) or python == build:
        raise ValueError("Runtime cleanup requires a staged Python under build/.")
    removed = 0
    for directory, folders, files in os.walk(python):
        for name in list(folders):
            if name not in {"test", "tests", "__pycache__"}:
                continue
            target = Path(directory) / name
            if not target.resolve().is_relative_to(python):
                raise ValueError(f"Runtime cleanup escaped the Python directory: {target}")
            if target.is_symlink():
                target.unlink()
            else:
                shutil.rmtree(target)
            folders.remove(name)
            removed += 1
        for name in files:
            if not name.endswith((".pyc", ".pyo")):
                continue
            target = Path(directory) / name
            if not target.resolve().is_relative_to(python):
                raise ValueError(f"Runtime cleanup escaped the Python directory: {target}")
            target.unlink()
            removed += 1
    print(f"Pruned {removed} test and cache entries from the staged Python.")


def wanted(path):
    head = path.parts[0]
    if len(path.parts) == 1:
        return head in RUNTIME_FILES
    if head == "DLLs":
        return path.suffix in {".dll", ".pyd"} and not path.name.startswith(
            ("_test", "_ctypes_test", "_tkinter", "tcl", "tk86")
        )
    return (
        head == "Lib"
        and path.parts[1] not in EXCLUDED_LIBS
        and "__pycache__" not in path.parts
        and path.suffix != ".pyc"
    )


def prepare(payload, runtime, webview):
    python = payload / "python"
    with tarfile.open(runtime, "r:gz") as archive:
        for entry in archive:
            path = PurePosixPath(entry.name)
            if not entry.isfile() or path.parts[:1] != ("python",) or ".." in path.parts:
                continue
            relative = path.relative_to("python")
            if not wanted(relative):
                continue
            destination = python.joinpath(*relative.parts)
            destination.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(entry) as source, destination.open("wb") as target:
                shutil.copyfileobj(source, target)
    (python / "python311._pth").write_text(".\nLib\nDLLs\nLib/site-packages\n", encoding="ascii")

    sdk = payload / "webview"
    sdk.mkdir()
    with ZipFile(webview) as archive:
        for entry in WEBVIEW_FILES:
            (sdk / PurePosixPath(entry).name).write_bytes(archive.read(entry))
        for entry in archive.namelist():
            if PurePosixPath(entry).name.lower() in {"license.txt", "license", "license.md"}:
                (sdk / PurePosixPath(entry).name).write_bytes(archive.read(entry))


def compress(payload, output):
    with ZipFile(output, "w") as archive:
        for file in sorted(payload.rglob("*")):
            if file.is_file() and "__pycache__" not in file.parts and file.suffix != ".pyc":
                # Keep the extraction cache key independent of staging timestamps.
                entry = ZipInfo(file.relative_to(payload).as_posix())
                archive.writestr(entry, file.read_bytes(), ZIP_DEFLATED, compresslevel=9)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("payload", type=Path)
    parser.add_argument("--runtime", type=Path)
    parser.add_argument("--webview", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--prune", action="store_true")
    args = parser.parse_args()
    if args.prune:
        prune(args.payload)
    elif args.output:
        compress(args.payload, args.output)
    else:
        prepare(args.payload, args.runtime, args.webview)
