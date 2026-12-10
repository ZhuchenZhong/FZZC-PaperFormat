"""Collect licenses from the exact runtime and frontend dependency versions."""

import argparse
import json
import shutil
from pathlib import Path


def collect(root, destination):
    destination.mkdir(parents=True, exist_ok=True)
    for name in ("LICENSE", "ENGINE-LICENSE", "THIRD-PARTY-NOTICES.md"):
        shutil.copy2(root / name, destination / name)
    shutil.copytree(root / "licenses", destination / "licenses", dirs_exist_ok=True)
    web = root / "src/web"
    packages = json.loads((web / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    for path, metadata in packages.items():
        if "node_modules/" not in path or metadata.get("dev") or metadata.get("link"):
            continue
        package = web / path
        files = [f for f in package.iterdir() if f.is_file() and f.name.lower().startswith(("license", "licence", "copying", "notice"))]
        if not files:
            files = [f for f in package.iterdir() if f.is_file() and f.name.lower().startswith("readme")
                     and "Permission is hereby granted" in f.read_text(encoding="utf-8", errors="replace")]
        if not files:
            raise RuntimeError(f"Missing frontend license: {path}")
        folder = destination / "licenses" / path.replace("node_modules/", "").replace("/", "_")
        folder.mkdir(parents=True, exist_ok=True)
        for file in files:
            shutil.copy2(file, folder / file.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    collect(Path(__file__).resolve().parents[1], args.destination)
