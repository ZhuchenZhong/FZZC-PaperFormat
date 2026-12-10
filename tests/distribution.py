"""Check compiled engines, packaged runtimes and desktop command-line entrypoints."""

import argparse
import hashlib
import importlib.machinery
import importlib.util
import io
import json
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from zipfile import ZipFile

from docx import Document

ROOT = Path(__file__).resolve().parents[1]


def check_engine(inside=False):
    if inside:
        import importlib.machinery
        import importlib.util
        spec = importlib.util.find_spec("fzzc_paperformat_engine")
        assert isinstance(spec.loader, importlib.machinery.ExtensionFileLoader), "Source engine was imported."
        sys.path.insert(0, str(ROOT / "src/api/src"))
        sys.path.insert(0, str(ROOT / "tests"))
        import pytest
        raise SystemExit(pytest.main([str(ROOT / "tests"), "-q", "--basetemp=" + str(ROOT / "build/native-test-data")]))
    wheel = next((ROOT / "dist/engine").glob("*.whl"))
    environment = ROOT / "build/native-tests"
    build_env = os.environ.copy()
    build_env.pop("VIRTUAL_ENV", None)
    build_env["UV_PROJECT_ENVIRONMENT"] = str(environment)
    subprocess.run(["uv", "sync", "--locked", "--no-install-workspace", "--python", "3.11"],
                   env=build_env, cwd=ROOT, check=True)
    python = environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run(["uv", "pip", "install", "--python", str(python), "--no-deps", str(wheel)], check=True)
    env = os.environ.copy()
    env["FZZC_PAPERFORMAT_ROOT"] = str(ROOT)
    env["FZZC_PAPERFORMAT_DATA_DIR"] = str(ROOT / "build/native-api-data")
    component = next(p for p in (ROOT / "dist/engine").glob("FZZC-engine-*") if p.suffix in {".pyd", ".so"})
    standalone = (
        "import importlib.util,sys; "
        "name='fzzc_paperformat_engine'; "
        "spec=importlib.util.spec_from_file_location(name,sys.argv[1]); "
        "module=importlib.util.module_from_spec(spec); sys.modules[name]=module; "
        "spec.loader.exec_module(module); "
        "from fzzc_paperformat_engine.api import capabilities; "
        "assert capabilities()['schema_version']==1; print('Single-file component loaded.')"
    )
    subprocess.run([str(python), "-I", "-B", "-c", standalone, str(component)], env=env, check=True, cwd=ROOT)
    subprocess.run([str(python), "-I", "-B", __file__, "engine", "--inside"], env=env, check=True, cwd=ROOT)


def check_runtime(runtime):
    runtime = runtime.resolve()
    spec = importlib.util.find_spec("fzzc_paperformat_engine")
    assert spec and isinstance(spec.loader, importlib.machinery.ExtensionFileLoader), "A native engine must be installed."
    validation = ROOT / "build/validation"
    validation.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="fzzc-distribution-", dir=validation) as temporary:
        env = os.environ.copy()
        for key in list(env):
            if key.startswith(("AIBASE_", "FZZC_PAPERFORMAT_", "PYTHONPATH", "PYTHONHOME")):
                env.pop(key)
        env.update(FZZC_PAPERFORMAT_ROOT=str(runtime), FZZC_PAPERFORMAT_DATA_DIR=temporary,
                   FZZC_PAPERFORMAT_STORAGE_DIR=temporary,
                   FZZC_PAPERFORMAT_CORS_ORIGINS="", FZZC_PAPERFORMAT_API_PORT="0")
        process = subprocess.Popen([sys.executable, "-I", "-B", str(runtime / "backend.py")],
                                   stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.PIPE, text=True, env=env, cwd=runtime)
        try:
            process.stdin.write("start\n")
            process.stdin.flush()
            lines = queue.Queue()
            threading.Thread(target=lambda: lines.put(process.stdout.readline()), daemon=True).start()
            port = int(lines.get(timeout=30).strip())
            base = f"http://127.0.0.1:{port}"
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

            def request(path, body=None, content_type=None):
                headers = {"Content-Type": content_type} if content_type else {}
                with opener.open(urllib.request.Request(base + path, body, headers), timeout=20) as response:
                    return response.read()

            for _ in range(60):
                try:
                    assert json.loads(request("/api/health"))["status"] == "ok"
                    break
                except (OSError, urllib.error.URLError):
                    time.sleep(0.2)
            else:
                raise RuntimeError("Packaged API did not become healthy.")
            assert b"<html" in request("/").lower()
            doc = Document()
            doc.add_paragraph("福州大学至诚学院毕业设计（论文）开题报告")
            table = doc.add_table(rows=3, cols=2)
            for row, pair in zip(table.rows, [("学生学号", "00000000"), ("学生姓名", "构建验证"), ("题目", "分发包验证样例")]):
                row.cells[0].text, row.cells[1].text = pair
            for text in ("一、选题依据", "二、本课题拟解决的问题", "三、解决办法或设计方案", "四、进度安排"):
                doc.add_paragraph(text)
                doc.add_paragraph("仅用于验证发行包中的识别与修正流程。")
            stream = io.BytesIO()
            doc.save(stream)
            original = stream.getvalue()
            boundary = "FZZCDistributionBoundary"
            body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"synthetic.docx\"\r\n"
                    "Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n").encode() + original + f"\r\n--{boundary}--\r\n".encode()
            uploaded = json.loads(request("/api/workbench/uploads", body, f"multipart/form-data; boundary={boundary}"))
            version = json.loads(request("/api/workbench/versions", json.dumps({
                "upload_id": uploaded["upload_id"], "student_no": "00000000", "name": "构建验证",
                "title": "分发包验证样例", "paper_type": "software", "material_type": "proposal", "confirmed": True,
            }).encode(), "application/json"))
            path = f"/api/workbench/students/{version['student_id']}/versions/{version['id']}"
            for _ in range(100):
                item = json.loads(request(path))
                if item["status"] in {"completed", "failed"}:
                    break
                time.sleep(0.2)
            assert item["status"] == "completed", item.get("error")
            assert request(path + "/original") == original
            for kind in ("corrected", "annotated"):
                with ZipFile(io.BytesIO(request(path + "/" + kind))) as archive:
                    assert "word/document.xml" in archive.namelist()
            assert request(path + "/preview/original")
            print("Packaged native engine: health, UI, upload, correction, annotation, preview and downloads passed.")
        finally:
            process.stdin.close()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=5)
                raise RuntimeError("Packaged backend did not stop when its control pipe closed.")
            if process.returncode:
                raise RuntimeError("Packaged backend failed:\n" + process.stderr.read()[-4000:])


def check_cli(executable):
    executable = executable.resolve()
    validation = ROOT / "build/validation"
    validation.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="cli-", dir=validation) as temporary:
        folder = Path(temporary)
        if sys.platform == "win32":
            portable = folder / "便携目录 with spaces" / ("nested-" * 12)
            portable.mkdir(parents=True)
            copied = portable / executable.name
            shutil.copy2(executable, copied)
            executable = copied
        source, output, report = [folder / n for n in ("原稿 with spaces.docx", "修改后.docx", "report.json")]
        doc = Document()
        doc.add_paragraph("福州大学至诚学院毕业设计（论文）")
        doc.add_paragraph("题目：命令行验证")
        doc.add_paragraph("姓名：测试")
        doc.add_paragraph("学号：00000000")
        doc.save(source)
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        def invoke(*arguments, code=0):
            result = subprocess.run([str(executable), *map(str, arguments)], capture_output=True, timeout=90, encoding="utf-8")
            assert result.returncode == code, (result.returncode, result.stderr, result.stdout[:500])
            return json.loads(result.stdout)
        assert invoke("capabilities")["schema_version"] == 1
        assert invoke("schema")["$id"] == "urn:fzzc-paperformat:cli-response:1"
        assert invoke("inspect", source, "--data-dir", folder / "data")["identity"]["values"]["title"] == "命令行验证"
        result = invoke("fix", source, "--material", "thesis_cover", "--output", output, "--report", report, "--data-dir", folder / "data", "--fail-on", "never")
        assert output.is_file() and result["result"]["fixes"]
        assert json.loads(report.read_text(encoding="utf-8"))["output_sha256"] == hashlib.sha256(output.read_bytes()).hexdigest()
        invoke("fix", source, "--material", "thesis_cover", "--output", output, code=2)
        assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
        print("Desktop CLI: JSON, Unicode/space paths, repair, report, exit codes and source preservation passed.")

def main():
    parser = argparse.ArgumentParser(description="Check a desktop distribution.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("engine").add_argument("--inside", action="store_true", help=argparse.SUPPRESS)
    commands.add_parser("runtime").add_argument("path", type=Path)
    commands.add_parser("cli").add_argument("path", type=Path)
    args = parser.parse_args()
    if args.command == "engine":
        check_engine(args.inside)
    elif args.command == "runtime":
        check_runtime(args.path)
    else:
        check_cli(args.path)


if __name__ == "__main__":
    main()
