"""FastAPI entrypoint (REST API + WebSocket) for WasteVision AI."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import (
    FastAPI,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from database import (
    clear_history,
    delete_record,
    export_history_csv,
    get_history,
    get_stats,
    init_db,
    save_record,
)
from inference import (
    MODEL_SPECS,
    WASTE_CLASSES,
    WASTE_GROUPS,
    WasteDetector,
)

BENCHMARK_METRICS_PATH = Path(__file__).resolve().parent / "benchmark_metrics.json"

detectors: dict[str, WasteDetector] = {}
detector: WasteDetector | None = None
_detector_lock = threading.Lock()


def _get_detector(model_id: str = "yolo26s") -> WasteDetector:
    global detector
    key = (model_id or "yolo26s").strip().lower()
    spec = MODEL_SPECS.get(key)
    if spec is None:
        raise ValueError(f"Mô hình không hợp lệ: {model_id}")
    if key not in detectors:
        with _detector_lock:
            if key not in detectors:
                init_db()
                detectors[key] = WasteDetector(weights_path=spec["weights_path"])
                if key == "yolo26s":
                    detector = detectors[key]
    return detectors[key]


def _ensure_ready() -> WasteDetector:
    return _get_detector("yolo26s")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _ensure_ready()
    yield
    global detector
    detectors.clear()
    detector = None


app = FastAPI(
    title="WasteVision AI API",
    description="Backend FastAPI nhận diện & phân loại rác thải bằng YOLO26s",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class SnapshotPayload(BaseModel):
    id: str | None = None
    timestamp: str | None = None
    source: str = "webcam"
    filename: str = "webcam_snapshot.jpg"
    image_width: int = 0
    image_height: int = 0
    inference_ms: float = 0.0
    detections: list[dict[str, Any]] = Field(default_factory=list)


def _require_detector(model_id: str = "yolo26s") -> WasteDetector:
    try:
        return _get_detector(model_id)
    except Exception as exc:
        raise HTTPException(
            status_code=503, detail=f"Mô hình {model_id} chưa sẵn sàng: {exc}"
        ) from exc


def _model_size_mb(path: Path) -> float:
    return round(path.stat().st_size / (1024 * 1024), 2) if path.exists() else 0.0


def _avg_confidence(detections: list[dict[str, Any]]) -> float:
    if not detections:
        return 0.0
    return round(
        sum(float(d.get("confidence", 0.0)) for d in detections)
        / len(detections)
        * 100.0,
        2,
    )


@app.get("/")
async def root_status():
    return {
        "service": "WasteVision AI API",
        "status": "ok",
        "health": "/api/health",
        "docs": "/docs",
    }


@app.get("/api/health")
async def health_check():
    det = _require_detector("yolo26s")
    available_models = [
        {
            "id": spec["id"],
            "label": spec["label"],
            "available": spec["weights_path"].exists(),
            "size_mb": _model_size_mb(spec["weights_path"]),
        }
        for spec in MODEL_SPECS.values()
    ]
    return {
        "status": "ok",
        "model": f"YOLO26s ({det.weights_path.name})",
        "device": det.device,
        "classes": det.model_names,
        "models": available_models,
    }


@app.get("/api/compare/metrics")
async def compare_metrics_endpoint():
    if not BENCHMARK_METRICS_PATH.exists():
        raise HTTPException(status_code=404, detail="Chưa có dữ liệu benchmark.")
    raw = json.loads(BENCHMARK_METRICS_PATH.read_text(encoding="utf-8"))
    for key, spec in MODEL_SPECS.items():
        if key in raw:
            raw[key]["label"] = spec["label"]
            raw[key]["size_mb"] = _model_size_mb(spec["weights_path"])
            raw[key]["available"] = spec["weights_path"].exists()
    return raw


@app.post("/api/compare/image")
async def compare_image_endpoint(
    file: UploadFile = File(...),
    conf: float = Form(0.45),
    iou: float = Form(0.50),
):
    det_26 = _require_detector("yolo26s")
    det_8 = _require_detector("yolov8s")

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp ảnh trống.")

    try:
        res_26 = await asyncio.to_thread(
            det_26.predict_image_bytes, raw_bytes, conf, iou
        )
        res_8 = await asyncio.to_thread(
            det_8.predict_image_bytes, raw_bytes, conf, iou
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "filename": file.filename or "compare_image.jpg",
        "image_width": res_26["image_width"],
        "image_height": res_26["image_height"],
        "yolo26s": {
            "id": "yolo26s",
            "label": "YOLO26s",
            "size_mb": _model_size_mb(MODEL_SPECS["yolo26s"]["weights_path"]),
            "device": det_26.device,
            "inference_ms": res_26["inference_ms"],
            "avg_confidence": _avg_confidence(res_26["detections"]),
            "detections": res_26["detections"],
        },
        "yolov8s": {
            "id": "yolov8s",
            "label": "YOLOv8s",
            "size_mb": _model_size_mb(MODEL_SPECS["yolov8s"]["weights_path"]),
            "device": det_8.device,
            "inference_ms": res_8["inference_ms"],
            "avg_confidence": _avg_confidence(res_8["detections"]),
            "detections": res_8["detections"],
        },
    }


@app.post("/api/detect/image")
async def detect_image_endpoint(
    file: UploadFile = File(...),
    conf: float = Form(0.45),
    iou: float = Form(0.50),
):
    det = _require_detector()
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Tệp ảnh trống.")

    try:
        result = await asyncio.to_thread(
            det.predict_image_bytes, raw_bytes, conf, iou
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    saved = save_record(
        {
            "source": "image",
            "filename": file.filename or "anh_tai_len.jpg",
            **result,
        }
    )
    return saved


@app.post("/api/detect/video")
async def detect_video_endpoint(
    file: UploadFile = File(...),
    conf: float = Form(0.45),
    iou: float = Form(0.50),
):
    det = _require_detector()
    suffix = Path(file.filename or "video.mp4").suffix or ".mp4"
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp_path = tmp.name
            while chunk := await file.read(1024 * 1024):
                tmp.write(chunk)

        result = await asyncio.to_thread(
            det.predict_video_file, tmp_path, conf, iou
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)

    saved = save_record(
        {
            "source": "video",
            "filename": file.filename or "video_tai_len.mp4",
            **result,
        }
    )
    return saved


@app.get("/api/stats")
async def stats_endpoint():
    return get_stats(WASTE_GROUPS, WASTE_CLASSES)


@app.get("/api/history")
async def history_list_endpoint(
    limit: int = Query(200, ge=1, le=1000),
    source: str | None = Query(None),
    group: str | None = Query(None),
    search: str | None = Query(None),
):
    return get_history(limit=limit, source=source, group=group, search=search)


@app.post("/api/history")
async def history_save_endpoint(payload: SnapshotPayload):
    return save_record(payload.model_dump())


@app.delete("/api/history/{record_id}")
async def history_delete_endpoint(record_id: str):
    deleted = delete_record(record_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Không tìm thấy bản ghi.")
    return {"deleted": True, "id": record_id}


@app.delete("/api/history")
async def history_clear_endpoint():
    count = clear_history()
    return {"cleared": True, "count": count}


@app.get("/api/history/export")
async def history_export_csv_endpoint():
    csv_text = export_history_csv()
    return Response(
        content=csv_text.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="lich_su_nhan_dien_rac.csv"'
        },
    )


@app.websocket("/ws/detect")
async def websocket_detect_endpoint(
    websocket: WebSocket,
    conf: float = Query(0.45),
    iou: float = Query(0.50),
):
    await websocket.accept()
    det = _ensure_ready()
    current_conf = float(conf)
    current_iou = float(iou)

    try:
        while True:
            payload = await websocket.receive_json()
            if payload.get("type") == "config":
                current_conf = float(payload.get("conf", current_conf))
                current_iou = float(payload.get("iou", current_iou))
                continue

            img_b64 = payload.get("image")
            if not img_b64 or det is None:
                continue

            frame_conf = float(payload.get("conf", current_conf))
            frame_iou = float(payload.get("iou", current_iou))

            try:
                res = await asyncio.to_thread(
                    det.predict_base64_frame, img_b64, frame_conf, frame_iou
                )
                await websocket.send_json(res)
            except Exception as exc:
                await websocket.send_json(
                    {
                        "detections": [],
                        "inference_ms": 0,
                        "error": str(exc),
                    }
                )
    except WebSocketDisconnect:
        pass
