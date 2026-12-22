#!/usr/bin/env bash
set -euo pipefail

MODEL_DIR="${IOPAINT_MODEL_DIR:-/models/iopaint}"
mkdir -p "${MODEL_DIR}"

iopaint start \
  --model lama \
  --device cuda \
  --host 127.0.0.1 \
  --port 8081 \
  --model-dir "${MODEL_DIR}" &

exec uvicorn proxy:app --host 0.0.0.0 --port "${PORT:-8080}"
