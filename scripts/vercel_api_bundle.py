"""
Build the folder deployed as the Vercel project `glucolens-api` (the FastAPI backend as a
Vercel Python function).

  python scripts/vercel_api_bundle.py --out <scratch>/vercel-api
  cd <scratch>/vercel-api && vercel link --project glucolens-api --yes && vercel deploy --prod

Writes into --out:
  backend/          the API package, without tests, caches or any .env file
  index.py          `from backend.main import app` (Vercel's FastAPI entrypoint)
  requirements.txt  pinned runtime packages (backend/requirements.txt + constraints.txt, no pytest)
  vercel.json       function limits (maxDuration covers the 75 s pipeline)
  .vercelignore

Settings and secrets are Vercel environment variables, never files (docs/Deployment.md).
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEV_ONLY = {"pytest", "pytest-asyncio"}


def _ignore(directory: str, names: list[str]) -> set[str]:
    skip = {"__pycache__", "tests", ".pytest_cache"}
    return {n for n in names if n in skip or n.endswith(".pyc") or n.startswith(".env")}


def _requirements() -> str:
    pins: dict[str, str] = {}
    for line in (ROOT / "backend" / "constraints.txt").read_text(encoding="utf-8").splitlines():
        if "==" in line and not line.startswith("#"):
            name, ver = line.strip().split("==")
            pins[name.lower().replace("_", "-")] = ver
    out = []
    for line in (ROOT / "backend" / "requirements.txt").read_text(encoding="utf-8").splitlines():
        line = line.split("#")[0].strip()
        if not line:
            continue
        base = re.split(r"[\[<>=]", line)[0].lower().replace("_", "-")
        if base in DEV_ONLY:
            continue
        out.append(f"{line}=={pins[base]}" if base in pins else line)
    return "\n".join(out) + "\n"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    out = Path(args.out)
    keep = out / ".vercel"            # keep the project link between rebuilds
    saved = None
    if keep.exists():
        saved = out.with_name(out.name + ".vercel-link")
        shutil.rmtree(saved, ignore_errors=True)
        shutil.copytree(keep, saved)
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    if saved:
        shutil.copytree(saved, keep)
        shutil.rmtree(saved, ignore_errors=True)

    shutil.copytree(ROOT / "backend", out / "backend", ignore=_ignore)
    (out / "index.py").write_text(
        '"""Vercel entrypoint for the GlucoLens API (see scripts/vercel_api_bundle.py)."""\n'
        "from backend.main import app  # noqa: F401\n", encoding="utf-8")
    (out / "requirements.txt").write_text(_requirements(), encoding="utf-8")
    (out / "vercel.json").write_text(json.dumps({
        "$schema": "https://openapi.vercel.sh/vercel.json",
        "framework": "fastapi",
        "regions": ["sin1"],   # next to Firestore/RTDB (asia-southeast1)
        "functions": {"index.py": {"maxDuration": 120, "memory": 2048}},
    }, indent=2) + "\n", encoding="utf-8")
    (out / ".vercelignore").write_text(".env\n.env.*\n**/__pycache__/\n", encoding="utf-8")

    leaked = [p for p in out.rglob(".env*") if p.name != ".vercelignore"]
    if leaked:
        raise SystemExit(f"refusing: env files in bundle: {leaked}")
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file() and ".vercel" not in p.parts)
    print(f"bundle {out}  ({size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
