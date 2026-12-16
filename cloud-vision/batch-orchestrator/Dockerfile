# Always-Free CPU Cloud Run image for onyx-batch-cpu
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app \
    PORT=8080 \
    AUTH_REQUIRED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY batch-orchestrator/requirements.txt /app/batch-orchestrator/requirements.txt
RUN python3 -m pip install --no-cache-dir -r /app/batch-orchestrator/requirements.txt

COPY shared /app/shared
COPY batch-orchestrator/server.py /app/server.py

EXPOSE 8080
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8080"]
