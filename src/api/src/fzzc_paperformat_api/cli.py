"""Public CLI adapter; domain behavior stays in the compiled engine."""

import argparse
import json
import os
import sys
from pathlib import Path


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError(message)


def parser():
    root = Arguments(prog="zcformat", description="至诚学院论文格式检查与修复")
    sub = root.add_subparsers(dest="command", required=True)
    sub.add_parser("capabilities", help="查看规范、材料类型和接口版本")
    sub.add_parser("schema", help="导出 JSON Schema，供调用方验证响应")
    for command, label in [("inspect", "识别材料与身份字段"), ("check", "检查文档"), ("fix", "修复并检查文档")]:
        p = sub.add_parser(command, help=label)
        p.add_argument("source", type=Path)
        p.add_argument("--data-dir", type=Path, help="设置运行数据目录")
        p.add_argument("--report", type=Path, help="另存 JSON 报告（新文件）")
        if command != "inspect":
            p.add_argument("--material", help="材料类型；省略时自动识别")
            p.add_argument("--paper-type", help="论文类别；省略时依据专业判断")
            p.add_argument("--title", help="用于报告的论文题目")
            p.add_argument("--render", action="store_true", help="使用本机 Word 核验分页和更新目录")
            p.add_argument("--fail-on", choices=["issue", "incomplete", "never"], default="issue")
        if command == "fix":
            p.add_argument("--output", type=Path, required=True, help="新 DOCX 的保存路径")
    return root


def write_json(payload):
    print(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), flush=True)


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    try:
        args = parser().parse_args(argv)
        if args.command == "schema":
            write_json(json.loads((Path(__file__).parent / "schemas/response-v1.json").read_text(encoding="utf-8")))
            return 0
        storage = Path(os.environ.get("FZZC_PAPERFORMAT_STORAGE_DIR", str(Path.cwd() / ".zcformat"))).resolve()
        data = getattr(args, "data_dir", None)
        if data:
            os.environ["FZZC_PAPERFORMAT_DATA_DIR"] = str(data.resolve())
            storage = data.resolve().parent if data.name == "data" else data.resolve()
            os.environ["FZZC_PAPERFORMAT_STORAGE_DIR"] = str(storage)
        else:
            os.environ.setdefault("FZZC_PAPERFORMAT_DATA_DIR", str(storage / "data"))
        os.environ.setdefault("FZZC_PAPERFORMAT_STORAGE_DIR", str(storage))
        from fzzc_paperformat_engine.api import capabilities, process_file
        if args.command == "capabilities":
            write_json(capabilities())
            return 0
        report = args.report.resolve() if args.report else None
        source = args.source.resolve()
        output = getattr(args, "output", None)
        if report and (report.exists() or report == source or (output and report == output.resolve())):
            raise FileExistsError("报告路径须是独立的新文件")
        payload = process_file(source, operation=args.command, output=output, material_type=getattr(args, "material", None), paper_type=getattr(args, "paper_type", None), title=getattr(args, "title", None), render=getattr(args, "render", False), work_dir=storage / "cache" / "cli")
        if report:
            report.parent.mkdir(parents=True, exist_ok=True)
            with report.open("x", encoding="utf-8") as handle:
                json.dump(payload, handle, ensure_ascii=False, indent=2)
                handle.write("\n")
        write_json(payload)
        result = payload.get("result", {})
        mode = getattr(args, "fail_on", "never")
        if mode != "never" and result.get("counts", {}).get("issue", 0):
            return 1
        if mode == "incomplete" and result.get("category_counts", {}).get("unavailable", 0):
            return 4
        return 0
    except (ValueError, FileNotFoundError, FileExistsError) as error:
        write_json({"schema_version": 1, "error": {"code": "invalid_input", "message": str(error)}})
        return 2
    except Exception as error:
        write_json({"schema_version": 1, "error": {"code": "processing_failed", "message": str(error)}})
        return 3


if __name__ == "__main__":
    raise SystemExit(main())
