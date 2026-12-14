# OCR service (PaddleOCR + FastAPI) for the Node server's second reader.
# Targets linux/amd64, the platform of the company server. It does NOT build on Apple Silicon: under
# amd64 emulation the paddlepaddle wheel stops with "Illegal instruction" (exit 132) at model load, the
# emulator lacks the CPU instructions (AVX) it uses. Not yet verified on a real amd64 host; the service
# itself is verified in a local Python venv (see README).
FROM --platform=linux/amd64 python:3.12-slim

# OpenCV (pulled in by PaddleOCR) needs these shared libraries even without a display.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Models are downloaded at build time and baked into the image: the container starts without
# network access and the first request does not wait for a download.
ENV PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True
COPY app.py .
RUN python -c "import app; app.create_engine()"

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8001/health', timeout=4)"
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001"]
