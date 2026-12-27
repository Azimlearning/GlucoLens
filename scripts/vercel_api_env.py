"""
Push backend/.env (plus the hosted overrides) to the linked Vercel project `glucolens-api`.
Prints variable names only, never values. Keys are stored as sensitive variables.

  python scripts/vercel_api_env.py backend/.env <bundle folder> https://glucolens-phi.vercel.app
"""
import subprocess, sys
from dotenv import dotenv_values
env_path, cwd, frontend = sys.argv[1], sys.argv[2], sys.argv[3]
vals = {k: v for k, v in dotenv_values(env_path).items() if v}
for k in ("BACKEND_URL", "PORT"):
    vals.pop(k, None)
vals.update({"APP_ENV": "production", "LOG_LEVEL": "INFO", "RATE_LIMITS_ENABLED": "true",
             "FRONTEND_URL": frontend, "MPLBACKEND": "Agg"})
secret = {"OPENAI_API_KEY", "TAVILY_API_KEY", "FIREBASE_PRIVATE_KEY"}
for k, v in sorted(vals.items()):
    args = ["vercel", "env", "add", k, "production", "--force", "--yes"]
    if k in secret:
        args.insert(5, "--sensitive")
    r = subprocess.run(args, input=v, text=True, capture_output=True, cwd=cwd, shell=True)
    print(("ok  " if r.returncode == 0 else "FAIL") + " " + k + ("" if r.returncode == 0 else " :: " + (r.stderr or r.stdout).strip().splitlines()[-1][:120]))
