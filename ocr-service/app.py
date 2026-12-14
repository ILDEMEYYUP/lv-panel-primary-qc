"""OCR service: PaddleOCR behind one HTTP endpoint for the Node server.

The service only reads text. It returns every text line it finds with its confidence and box;
matching lines to fields (ID No, 3WA number, ...) stays in Node (server/src/extraction/match.js),
next to the field patterns it uses.

PaddleOCR detects text regions itself and corrects page and text line orientation, so the
whole photo is sent: no label cropping and no rotation sweep on the Node side.
"""

import os
import threading
import time
from contextlib import asynccontextmanager

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from paddleocr import PaddleOCR

MAX_UPLOAD_BYTES = int(os.environ.get("OCR_MAX_UPLOAD_MB", "15")) * 1024 * 1024

# The predictor is not thread safe; FastAPI runs sync endpoints in a thread pool, so reads queue here.
_lock = threading.Lock()
_engine = None


def create_engine():
    return PaddleOCR(
        lang="en",
        use_doc_orientation_classify=True,  # photos may be taken sideways or upside down
        use_doc_unwarping=False,  # labels are flat; unwarping costs time and bends straight text
        # Loaded but off by default (see /ocr): the per-line 0/180° classifier (use_angle_cls in PaddleOCR 2.x)
        # flips short lines such as the plate's "ID-No.", yet it is what reads a label that sits upside down.
        use_textline_orientation=True,
    )


# Models load once at startup (about 30 s on first download, then a second or two), not on the first request.
@asynccontextmanager
async def lifespan(_app):
    global _engine
    _engine = create_engine()
    yield


app = FastAPI(title="lv-panel-ocr", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok" if _engine is not None else "loading"}


@app.post("/ocr")
def ocr(image: UploadFile = File(...), textline_orientation: bool = False):
    # textline_orientation=true turns the per-line classifier on for this read; the Node server asks for it
    # only when the first read found no field value (server/src/extraction/ocrService.js).
    data = image.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="FILE_TOO_LARGE")
    # IMREAD_COLOR applies the EXIF orientation.
    pixels = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
    if pixels is None:
        raise HTTPException(status_code=415, detail="IMAGE_DECODE_FAILED")

    started = time.perf_counter()
    with _lock:
        result = _engine.predict(pixels, use_textline_orientation=textline_orientation)[0]
    lines = [
        {"text": text, "confidence": round(float(score), 4), "box": [int(v) for v in box]}
        for text, score, box in zip(result["rec_texts"], result["rec_scores"], result["rec_boxes"])
        if text.strip()
    ]
    return {"lines": lines, "elapsedMs": round((time.perf_counter() - started) * 1000)}
