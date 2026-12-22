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
    LD_LIBRARY_PATH=/usr/local/cuda/lib64:/opt/conda/lib:${LD_LIBRARY_PATH} \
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

RUN python -c "import glob; dirs = sorted(set(glob.glob('/opt/conda/lib/python*/site-packages/nvidia/*/lib') + glob.glob('/usr/local/lib/python*/dist-packages/nvidia/*/lib'))); print('NVIDIA_LIB_DIRS', dirs); open('/etc/ld.so.conf.d/nvidia-pip.conf', 'w').write('\n'.join(dirs) + '\n')" \
    && ldconfig \
    && python -c "import os, subprocess, onnxruntime as ort; print('ORT', ort.__version__, ort.get_available_providers()); so = os.path.join(os.path.dirname(ort.__file__), 'capi', 'libonnxruntime_providers_cuda.so'); out = subprocess.check_output(['ldd', so], text=True); bad = [l for l in out.splitlines() if 'not found' in l and any(x in l for x in ('libcublas', 'libcudnn', 'libcufft', 'libcurand', 'libcudart'))]; print('ORT_LDD_MISSING', bad); assert not bad, bad; from sam3.model.sam3_image_processor import Sam3Processor; from sam3.model_builder import build_sam3_image_model, download_ckpt_from_hf; print('SAM3 import OK')"

COPY shared /app/shared
COPY segsvc/server.py /app/server.py

EXPOSE 8080
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8080"]
