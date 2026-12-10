"""Run the packaged API while the desktop launcher holds its control pipe."""

import socket
import sys
import os
import runpy
import logging
from pathlib import Path
from threading import Thread


def main():
    if os.name == "nt":
        # Keep the prefix when Python resolves native modules in a deep portable folder.
        for index, path in enumerate(sys.path):
            if os.path.isabs(path) and not path.startswith("\\\\?\\"):
                sys.path[index] = "\\\\?\\UNC\\" + path[2:] if path.startswith("\\\\") else "\\\\?\\" + path
    if len(sys.argv) > 1 and sys.argv[1] == "--cli":
        from fzzc_paperformat_api.cli import main as cli_main
        raise SystemExit(cli_main(sys.argv[2:]))
    # The launcher only sends this line after assigning the process to its job.
    if sys.stdin.readline() != "start\n":
        return
    if os.environ.get("FZZC_PAPERFORMAT_STORAGE_DIR"):
        logs = Path(os.environ["FZZC_PAPERFORMAT_STORAGE_DIR"]) / "logs"
        logs.mkdir(parents=True, exist_ok=True)
        logging.basicConfig(filename=str(logs / "backend.log"),
                            level=logging.WARNING, encoding="utf-8")
        try:
            runpy.run_path(str(Path(__file__).with_name("storage.py")))["prepare"]()
        except Exception:
            logging.exception("Portable data preparation failed")
            raise
    import uvicorn

    server = uvicorn.Server(
        uvicorn.Config("fzzc_paperformat_api.main:app", access_log=False, timeout_graceful_shutdown=2)
    )

    def stop_on_exit():
        sys.stdin.read()
        server.should_exit = True

    Thread(target=stop_on_exit, daemon=True).start()
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        print(listener.getsockname()[1], flush=True)
        server.run(sockets=[listener])


if __name__ == "__main__":
    main()
