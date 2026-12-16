# Cloud Run L4 GPU image for onyx-seg-gpu (BiRefNet + SAM 3 / SAM 2.1 + OpenCV veins)
FROM pytorch/pytorch:2.6.0-cuda12.4-cudnn9-runtime

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app \
    PORT=8080 \
    U2NET_HOME=/models/u2net \
    HF_HOME=/models/hf \
    TORCH_HOME=/models/torch \
    SEGSVC_SAM=sam3 \
    AUTH_REQUIRED=1 \
    IDLE_UNLOAD_S=0

RUN apt-get update && apt-get install -y --no-install-recommends \
    git libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY segsvc/requirements.txt /app/segsvc/requirements.txt
RUN pip install --no-cache-dir -r /app/segsvc/requirements.txt \
    && pip install --no-cache-dir "git+https://github.com/facebookresearch/sam3.git" \
    && (pip install --no-cache-dir --no-deps "git+https://github.com/facebookresearch/sam2.git" || true)

COPY shared /app/shared
COPY segsvc/server.py /app/server.py

EXPOSE 8080
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8080"]
