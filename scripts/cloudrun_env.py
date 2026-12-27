"""
Split backend/.env into Cloud Run settings for the hosted API.

  python scripts/cloudrun_env.py --out <scratch>/cloudrun.env.yaml --frontend-url https://glucolens-phi.vercel.app

Writes the NON-secret settings as a YAML file for `gcloud run deploy --env-vars-file`, with the
hosted overrides (APP_ENV=production, rate limits on, the frontend URL for CORS). The secrets
(SECRET_KEYS) are left out; they go to Secret Manager and are mounted with `--set-secrets`
(docs/Deployment.md). Prints only variable names, never values. Keep the output file out of git.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]

# Env var -> Secret Manager secret name.
SECRET_KEYS = {
    "OPENAI_API_KEY": "glucolens-openai-api-key",
    "TAVILY_API_KEY": "glucolens-tavily-api-key",
    "FIREBASE_PRIVATE_KEY": "glucolens-firebase-private-key",
}

# Local-only settings that must not reach the hosted service.
DROP_KEYS = {"BACKEND_URL", "PORT"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--env", default=str(ROOT / "backend" / ".env"))
    ap.add_argument("--out", required=True, help="YAML file to write (outside the repo)")
    ap.add_argument("--frontend-url", required=True)
    args = ap.parse_args()

    values = {k: v for k, v in dotenv_values(args.env).items() if v is not None}
    missing = [k for k in SECRET_KEYS if not values.get(k)]
    if missing:
        raise SystemExit(f"missing in {args.env}: {', '.join(missing)}")

    config = {k: v for k, v in values.items() if k not in SECRET_KEYS and k not in DROP_KEYS}
    config.update({
        "APP_ENV": "production",
        "LOG_LEVEL": "INFO",
        "RATE_LIMITS_ENABLED": "true",
        "FRONTEND_URL": args.frontend_url.rstrip("/"),
    })
    # JSON strings are valid YAML scalars, so values with ':' or quotes stay intact.
    Path(args.out).write_text("".join(f"{k}: {json.dumps(v)}\n" for k, v in sorted(config.items())),
                              encoding="utf-8")
    print("wrote", args.out)
    print("config:", ", ".join(sorted(config)))
    print("secrets (Secret Manager):", ", ".join(f"{k} -> {s}" for k, s in SECRET_KEYS.items()))


if __name__ == "__main__":
    main()
