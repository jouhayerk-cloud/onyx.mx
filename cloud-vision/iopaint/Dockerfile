# Cloud Run L4 GPU image for onyx-iopaint-gpu (LaMa inpainting behind Supabase auth proxy)
FROM pytorch/pytorch:2.6.0-cuda12.4-cudnn9-runtime

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PYTHONPATH=/app \
    PORT=8080 \
    IOPAINT_MODEL_DIR=/models/iopaint \
    TORCH_HOME=/models/torch \
    AUTH_REQUIRED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY iopaint/requirements.txt /app/iopaint/requirements.txt
RUN pip install --no-cache-dir -r /app/iopaint/requirements.txt

COPY shared /app/shared
COPY iopaint/proxy.py /app/proxy.py
COPY iopaint/start.sh /app/start.sh
RUN sed -i 's/\r$//' /app/start.sh && chmod +x /app/start.sh

EXPOSE 8080
CMD ["/app/start.sh"]
