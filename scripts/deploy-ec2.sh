#!/usr/bin/env bash
set -euo pipefail

# Deploy MyVault API code + RDS config to EC2 and recreate the container.
KEY="${MYVAULT_SSH_KEY:-$HOME/Downloads/myvault-ec2-key.pem}"
HOST="${MYVAULT_EC2_HOST:-32.236.201.222}"
USER_NAME="${MYVAULT_EC2_USER:-ec2-user}"
RDS_HOST="myvault-db.chca2ysu2i2o.ap-southeast-2.rds.amazonaws.com"
REMOTE_BACKEND="/home/ec2-user/MyVault/backend"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [[ ! -r "$KEY" ]]; then
  echo "Cannot read SSH key: $KEY"
  echo "Copy it somewhere readable, e.g.:"
  echo "  cp ~/Downloads/myvault-ec2-key.pem ~/.ssh/myvault-ec2-key.pem && chmod 400 ~/.ssh/myvault-ec2-key.pem"
  echo "  MYVAULT_SSH_KEY=~/.ssh/myvault-ec2-key.pem $0"
  exit 1
fi

SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20)
SCP=(scp -i "$KEY" -o StrictHostKeyChecking=accept-new)

echo "==> Syncing backend files to EC2"
"${SCP[@]}" \
  "$ROOT/backend/app/database.py" \
  "$ROOT/backend/app/security.py" \
  "$ROOT/backend/app/storage.py" \
  "$ROOT/backend/app/main.py" \
  "$USER_NAME@$HOST:$REMOTE_BACKEND/app/"

"${SCP[@]}" \
  "$ROOT/backend/requirements.txt" \
  "$USER_NAME@$HOST:$REMOTE_BACKEND/requirements.txt"

"${SCP[@]}" \
  "$ROOT/backend/migrations/env.py" \
  "$USER_NAME@$HOST:$REMOTE_BACKEND/migrations/env.py"

echo "==> Updating env, rebuilding container, migrating, smoke-testing"
"${SSH[@]}" "$USER_NAME@$HOST" \
  RDS_HOST="$RDS_HOST" \
  REMOTE_BACKEND="$REMOTE_BACKEND" \
  bash -s <<'REMOTE'
set -euo pipefail
cd "$REMOTE_BACKEND"

python3 - <<'PY'
from pathlib import Path
import re
from urllib.parse import parse_qsl, urlencode

env_path = Path("/home/ec2-user/MyVault/backend/.env")
text = env_path.read_text()
rds_host = "myvault-db.chca2ysu2i2o.ap-southeast-2.rds.amazonaws.com"

def rewrite(url: str) -> str:
    m = re.match(
        r"^(postgresql(?:\+psycopg)?://[^@]+)@([^/:]+)(:\d+)?(/[^?]*)?(\?.*)?$",
        url,
    )
    if not m:
        raise SystemExit(f"Unrecognized DATABASE_URL format: {url[:48]}...")
    prefix, _old_host, port, path, query = m.groups()
    port = port or ":5432"
    path = path or "/postgres"
    q = dict(parse_qsl((query or "").lstrip("?"), keep_blank_values=True))
    q["sslmode"] = "require"
    return f"{prefix}@{rds_host}{port}{path}?{urlencode(q)}"

lines = []
found = False
for line in text.splitlines():
    if line.startswith("DATABASE_URL="):
        lines.append("DATABASE_URL=" + rewrite(line.split("=", 1)[1].strip()))
        found = True
    elif line.startswith("AWS_REGION="):
        lines.append("AWS_REGION=ap-southeast-2")
    else:
        lines.append(line)
if not found:
    raise SystemExit("DATABASE_URL missing from .env")

joined = "\n".join(lines) + "\n"
if "CORS_ORIGINS=" in joined and "32.236.201.222" not in joined:
    joined = re.sub(
        r"^CORS_ORIGINS=.*$",
        "CORS_ORIGINS=http://32.236.201.222:8479,http://localhost:5173,http://127.0.0.1:5173",
        joined,
        flags=re.M,
    )
env_path.write_text(joined)
for line in env_path.read_text().splitlines():
    if line.startswith("DATABASE_URL="):
        print("DATABASE_URL host now:", re.sub(r"://[^@]+@", "://***:***@", line))
PY

echo "==> DNS check"
nslookup "$RDS_HOST" | head -8

echo "==> Rebuild + restart API"
sudo docker build -t myvault-api .
sudo docker rm -f myvault-api >/dev/null 2>&1 || true
sudo docker run -d \
  --name myvault-api \
  --env-file "$REMOTE_BACKEND/.env" \
  -p 8479:8479 \
  --restart unless-stopped \
  myvault-api

echo "==> Verify app DATABASE_URL host"
sudo docker exec myvault-api python -c "from app.database import DATABASE_URL; import re; print(re.sub(r'://[^@]+@', '://***:***@', DATABASE_URL))"

echo "==> Run migrations"
sudo docker run --rm \
  -v "$REMOTE_BACKEND":/app -w /app \
  --env-file "$REMOTE_BACKEND/.env" \
  python:3.12-slim \
  bash -c "pip install -q -r requirements.txt && alembic upgrade head"

echo "==> Smoke test /register"
code=$(curl -s -o /tmp/reg.json -w "%{http_code}" -X POST http://127.0.0.1:8479/register \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"deploy-smoke-$(date +%s)@example.com\",\"password\":\"testpass123\"}")
echo "HTTP $code"
cat /tmp/reg.json
echo
REMOTE

echo "==> Deploy finished"
