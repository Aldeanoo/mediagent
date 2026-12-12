import argparse
import json
import os
from pathlib import Path
import re
import sys
import tempfile

from .transcription import asset_id, iso_now, transcribe_one


def write_json(path, result):
    content = json.dumps(result, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    if path == "-":
        sys.stdout.write(content)
        return
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=target.parent,
                                     suffix=".part.json", delete=False) as temp:
        draft = Path(temp.name)
        try:
            temp.write(content)
        except BaseException:
            temp.close()
            draft.unlink(missing_ok=True)
            raise
    try:
        os.replace(draft, target)
    finally:
        draft.unlink(missing_ok=True)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) > 1 and sys.argv[1] == "reference":
        from .reference import main as analyze_reference
        sys.argv.pop(1)
        analyze_reference()
        return
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(prog="mos_worker")
    commands = parser.add_subparsers(dest="command", required=True)
    transcribe = commands.add_parser("transcribe")
    transcribe.add_argument("--input", type=Path, required=True)
    transcribe.add_argument("--language")
    transcribe.add_argument("--model", default="large-v3")
    transcribe.add_argument("--asset-id", default=None)
    transcribe.add_argument("--out", required=True)
    guard = commands.add_parser("guard")
    guard.add_argument("--manifest", type=Path, required=True)
    commands.add_parser("whisper-server")
    args = parser.parse_args()
    if args.command == "whisper-server":
        from .whisper_server import main as serve_whisper

        serve_whisper()
        return
    if args.command == "transcribe":
        identifier = args.asset_id or asset_id()
        if not re.fullmatch(r"ast_[0-9A-HJKMNP-TV-Z]{26}", identifier):
            parser.error("--asset-id no es un ID de recurso válido.")
        if args.out != "-" and args.input.resolve() == Path(args.out).resolve():
            parser.error("La salida de transcripción coincide con el original.")
        result = transcribe_one(args.input, args.language, args.model, identifier)
        write_json(args.out, result)
    else:
        from . import audio_guard
        from .narration_guard import check

        sha256 = None
        try:
            data = json.loads(args.manifest.read_text(encoding="utf-8-sig"))
            checks, sha256 = audio_guard.validate(data)
        except (OSError, ValueError, TypeError, KeyError, RuntimeError) as error:
            checks = [check("narration_manifest", False, str(error))]
        result = {
            "checks": checks, "at": iso_now(),
            "passed": all(item["passed"] or item["severity"] != "blocker" for item in checks),
        }
        if sha256:
            result["fileSha256"] = sha256
        write_json("-", result)


if __name__ == "__main__":
    main()
