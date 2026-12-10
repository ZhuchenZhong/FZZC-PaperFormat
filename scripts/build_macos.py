"""Package the native macOS window with a verified binary engine wheel."""

import argparse
import hashlib
import os
import platform
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIMES = {
    "arm64": ("aarch64", "edec2309e3b07ea0c54a5962965018a0f87fd33b61b8fe6b04c002687caebe3a"),
    "x86_64": ("x86_64", "c55d6f6f31c2d2a6089736e5322717f2788b32e65e09ef52490db2aebbacef2b"),
}


def run(*args, **kwargs):
    subprocess.run([str(arg) for arg in args], check=True, cwd=ROOT, **kwargs)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--engine-wheel", type=Path, required=True)
    args = parser.parse_args()
    if sys.platform != "darwin" or platform.machine() not in RUNTIMES:
        raise SystemExit("Run this builder on an arm64 or x86_64 Mac.")
    arch = platform.machine()
    runtime_arch, expected = RUNTIMES[arch]
    build = ROOT / "build/macos"
    build.mkdir(parents=True, exist_ok=True)
    downloads = build / "downloads"
    downloads.mkdir(exist_ok=True)
    filename = f"cpython-3.11.18+20261208-{runtime_arch}-apple-darwin-install_only_stripped.tar.gz"
    archive = downloads / filename
    if not archive.is_file() or hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        url = "https://github.com/astral-sh/python-build-standalone/releases/download/20261208/" + filename.replace("+", "%2B")
        urllib.request.urlretrieve(url, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        raise RuntimeError("Python runtime checksum mismatch.")
    engine = args.engine_wheel.resolve()
    run(sys.executable, ROOT / "scripts/verify_bundle.py", engine)
    run("npm", "--prefix", "src/web", "ci", "--no-audit", "--no-fund")
    run("npm", "--prefix", "src/web", "run", "build")
    with tempfile.TemporaryDirectory(dir=build) as temporary:
        work = Path(temporary)
        app = work / "FZZC-PaperFormat.app"
        contents = app / "Contents"
        runtime = contents / "Resources/runtime"
        executable = contents / "MacOS/FZZC-PaperFormat"
        executable.parent.mkdir(parents=True)
        runtime.mkdir(parents=True)

        def runtime_filter(entry, destination):
            path = Path(entry.name)
            if any(part in {"test", "tests", "__pycache__", "idlelib", "tkinter", "turtledemo", "ensurepip"} for part in path.parts):
                return None
            if path.parts[:2] in {("python", "include"), ("python", "share")}:
                return None
            return tarfile.data_filter(entry, destination)

        with tarfile.open(archive, "r:gz") as source:
            source.extractall(runtime, filter=runtime_filter)
        python = runtime / "python/bin/python3.11"
        site = runtime / "python/lib/python3.11/site-packages"
        requirements = ROOT / "requirements.txt"
        if not requirements.exists():
            requirements = work / "requirements.txt"
            run("uv", "export", "--locked", "--no-dev", "--no-emit-workspace", "--output-file", requirements)
        run("uv", "pip", "install", "--python", python, "--target", site,
            "--require-hashes", "--no-deps", "--only-binary", ":all:", "-r", requirements)
        run("uv", "pip", "install", "--python", python, "--target", site, "--no-deps", engine)
        shutil.copytree(ROOT / "src/api/src/fzzc_paperformat_api", site / "fzzc_paperformat_api",
                        ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        shutil.copytree(ROOT / "src/web/dist", runtime / "src/web/dist",
                        ignore=shutil.ignore_patterns("zhicheng-logo.png"))
        for name in ("backend.py", "storage.py"):
            shutil.copy2(ROOT / "src/desktop" / name, runtime / name)
        run(sys.executable, ROOT / "scripts/bundle.py", runtime, "--prune")
        run(sys.executable, ROOT / "scripts/stage_licenses.py", runtime)
        run(sys.executable, ROOT / "scripts/verify_bundle.py", runtime)
        run(python, "-I", "-B", ROOT / "tests/distribution.py", "runtime", runtime)
        run("xcrun", "swiftc", "-O", "-swift-version", "5", "-target", arch + "-apple-macos13.0",
            ROOT / "src/desktop/Launcher.swift", "-framework", "Cocoa", "-framework", "WebKit", "-o", executable)
        (contents / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleName": "FZZC-PaperFormat", "CFBundleDisplayName": "至诚论文格式助手",
            "CFBundleIdentifier": "com.zhuchenzhong.fzzc-paperformat", "CFBundlePackageType": "APPL",
            "CFBundleExecutable": "FZZC-PaperFormat", "CFBundleShortVersionString": "0.1.1",
            "CFBundleVersion": "2", "LSMinimumSystemVersion": "13.0", "NSHighResolutionCapable": True,
            "NSAppTransportSecurity": {"NSAllowsLocalNetworking": True},
        }))
        run("codesign", "--force", "--deep", "--sign", "-", "--timestamp=none", app)
        run("codesign", "--verify", "--deep", "--strict", app)
        try:
            run(executable, "--smoke-test", timeout=65)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            for log in sorted((work / ".zcformat/logs").glob("*.log")):
                print(f"{log.name}:\n{log.read_text(encoding='utf-8', errors='replace')[-4000:]}", flush=True)
            raise
        run(sys.executable, ROOT / "tests/distribution.py", "cli", executable)
        release = ROOT / "dist/release"
        release.mkdir(parents=True, exist_ok=True)
        label = "arm64" if arch == "arm64" else "x64"
        output = release / f"FZZC-PaperFormat-macos-{label}.zip"
        run("ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", app, output)
        print(output)


if __name__ == "__main__":
    main()
