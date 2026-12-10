"""Build the public documentation into the project's build directory."""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]


def main():
    build = ROOT / "build"
    output = build / "docs-site"
    source = ROOT / "docs"
    schema = ROOT / "src/api/src/fzzc_paperformat_api/schemas/response-v1.json"
    contract = json.loads(schema.read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(contract)
    validator = Draft202012Validator(contract)
    for example in (source / "examples").glob("*.json"):
        validator.validate(json.loads(example.read_text(encoding="utf-8")))
    # A disposable source tree lets the site include the same schema used by CLI.
    build.mkdir(exist_ok=True)
    staging = tempfile.TemporaryDirectory(prefix="docs-source-", dir=build)
    staged_docs = Path(staging.name) / "docs"
    shutil.copytree(source, staged_docs, ignore=shutil.ignore_patterns("internal", "requirements.txt", "__pycache__"))
    (staged_docs / "schema").mkdir(exist_ok=True)
    shutil.copy2(schema, staged_docs / "schema/response-v1.json")
    interface = staged_docs / "interface.md"
    interface.write_text(interface.read_text(encoding="utf-8").replace(
        "../src/api/src/fzzc_paperformat_api/schemas/response-v1.json", "schema/response-v1.json"), encoding="utf-8")
    config = (ROOT / "zensical.toml").read_text(encoding="utf-8")
    for key, path in {"docs_dir": staged_docs, "site_dir": output}.items():
        relative = Path(os.path.relpath(path, build)).as_posix()
        config = re.sub(rf"^{key} = .*$", lambda _: key + " = " + json.dumps(relative, ensure_ascii=False), config, flags=re.M)
    command = Path(sys.executable).parent / ("zensical.exe" if os.name == "nt" else "zensical")
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", prefix=".zensical-", suffix=".toml", dir=build, delete=False) as handle:
        handle.write(config)
        generated = Path(handle.name)
    try:
        subprocess.run([str(command), "build", "--strict", "--config-file", str(generated)], cwd=build, check=True)
    finally:
        generated.unlink()
        staging.cleanup()
    print(output)


if __name__ == "__main__":
    main()
