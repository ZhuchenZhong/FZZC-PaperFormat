"""Serve the built React application and API on one local port."""

import argparse
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.environ.setdefault("FZZC_PAPERFORMAT_ROOT", os.getenv("AIBASE_ROOT", str(ROOT)))
sys.path.insert(0, str(ROOT / "src/api/src"))

if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] in {"capabilities", "schema", "inspect", "check", "fix", "--cli"}:
    from fzzc_paperformat_api.cli import main as cli_main
    raise SystemExit(cli_main(sys.argv[2:] if sys.argv[1] == "--cli" else sys.argv[1:]))
import json
import threading
import time
import urllib.error
import urllib.request
import webbrowser

import uvicorn
from fzzc_paperformat_engine.config import settings


def open_when_ready() -> None:
    url = f"http://127.0.0.1:{settings.API_PORT}"
    # Loopback health checks must not go through a system HTTP proxy.
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for _ in range(60):
        try:
            with opener.open(url + "/api/health", timeout=1) as response:
                health = json.load(response)
            if health.get("status") == "ok" and str(
                health.get("standard", "")
            ).startswith("zhicheng-"):
                if not webbrowser.open(url):
                    print(f"请在浏览器中打开 {url}", flush=True)
                return
        except (OSError, urllib.error.URLError, ValueError):
            pass
        time.sleep(0.5)
    print(f"页面未能自动打开，请稍后访问 {url}", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="至诚论文格式助手")
    parser.add_argument(
        "--open-browser", action="store_true", help="服务就绪后打开浏览器"
    )
    args = parser.parse_args()
    if not (settings.WORKSPACE_ROOT / "src/web/dist/index.html").is_file():
        raise SystemExit("请先运行 npm --prefix src/web ci 和 npm --prefix src/web run build")
    if args.open_browser:
        threading.Thread(target=open_when_ready, daemon=True).start()
    uvicorn.run("fzzc_paperformat_api.main:app", host="127.0.0.1", port=settings.API_PORT)
