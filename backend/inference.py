"""YOLO26s model loader and inference helpers for WasteVision AI."""

from __future__ import annotations

import base64
import io
import os
import threading
import time
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image, ImageOps
from ultralytics import YOLO

WEIGHTS_DIR = Path(__file__).resolve().parent / "weights"
WEIGHTS_PATH = WEIGHTS_DIR / "best.pt"
YOLOV8S_WEIGHTS_PATH = WEIGHTS_DIR / "best_yolov8s.pt"

MODEL_SPECS: dict[str, dict[str, Any]] = {
    "yolo26s": {
        "id": "yolo26s",
        "label": "YOLO26s",
        "weights_path": WEIGHTS_PATH,
    },
    "yolov8s": {
        "id": "yolov8s",
        "label": "YOLOv8s",
        "weights_path": YOLOV8S_WEIGHTS_PATH,
    },
}

WASTE_GROUPS = [
    {
        "id": "recyclable",
        "label": "Rác tái chế",
        "color": "#0EA5E9",
        "softBg": "#E0F2FE",
        "textColor": "#0369A1",
    },
    {
        "id": "organic",
        "label": "Rác hữu cơ",
        "color": "#10B981",
        "softBg": "#D1FAE5",
        "textColor": "#047857",
    },
    {
        "id": "hazardous",
        "label": "Rác nguy hại",
        "color": "#EF4444",
        "softBg": "#FEE2E2",
        "textColor": "#B91C1C",
    },
    {
        "id": "residual",
        "label": "Rác còn lại",
        "color": "#64748B",
        "softBg": "#F1F5F9",
        "textColor": "#334155",
    },
]

WASTE_CLASSES = [
    {
        "id": 0,
        "name": "pet_bottle",
        "label": "Chai nhựa PET",
        "group": "recyclable",
        "color": "#0284C7",
    },
    {
        "id": 1,
        "name": "plastic_cup_bag",
        "label": "Ly / Túi nhựa",
        "group": "recyclable",
        "color": "#0EA5E9",
    },
    {
        "id": 2,
        "name": "aluminum_can",
        "label": "Lon nhôm / Kim loại",
        "group": "recyclable",
        "color": "#6366F1",
    },
    {
        "id": 3,
        "name": "paper_cardboard",
        "label": "Giấy / Bìa carton",
        "group": "recyclable",
        "color": "#38BDF8",
    },
    {
        "id": 4,
        "name": "glass",
        "label": "Thủy tinh",
        "group": "recyclable",
        "color": "#14B8A6",
    },
    {
        "id": 5,
        "name": "battery_ewaste",
        "label": "Pin / Rác điện tử",
        "group": "hazardous",
        "color": "#EF4444",
    },
    {
        "id": 6,
        "name": "food_organic",
        "label": "Thực phẩm / Hữu cơ",
        "group": "organic",
        "color": "#10B981",
    },
    {
        "id": 7,
        "name": "other_residual",
        "label": "Rác còn lại",
        "group": "residual",
        "color": "#64748B",
    },
]

_GROUP_BY_ID = {g["id"]: g for g in WASTE_GROUPS}
_CLASS_BY_NAME = {c["name"].lower(): c for c in WASTE_CLASSES}
_CLASS_BY_ID = {c["id"]: c for c in WASTE_CLASSES}


def get_class_metadata(class_name: str, class_id: int) -> dict[str, Any]:
    """Map a YOLO model class name/id to Vietnamese label, 4-group category, and color."""
    key = str(class_name or "").strip().lower()
    cls_meta = _CLASS_BY_NAME.get(key) or _CLASS_BY_ID.get(int(class_id)) or WASTE_CLASSES[7]
    grp_meta = _GROUP_BY_ID.get(cls_meta["group"], _GROUP_BY_ID["residual"])
    return {
        "class_id": int(class_id),
        "class_name": cls_meta["name"],
        "label_vi": cls_meta["label"],
        "group": grp_meta["id"],
        "group_vi": grp_meta["label"],
        "color": cls_meta["color"],
    }


def _decode_image_bytes(raw_bytes: bytes) -> np.ndarray:
    """Decode uploaded image bytes into a BGR numpy array with EXIF orientation applied."""
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            rgb = np.array(img)
            return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    except Exception:
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise ValueError("Không thể giải mã tệp hình ảnh.")
        return bgr


class WasteDetector:
    """Thread-safe wrapper around YOLO26s best.pt weights."""

    def __init__(self, weights_path: Path = WEIGHTS_PATH) -> None:
        if not weights_path.exists():
            raise FileNotFoundError(f"Không tìm thấy file trọng số tại: {weights_path}")

        self.weights_path = weights_path
        forced_device = os.environ.get("WASTE_VISION_DEVICE", "").strip()
        if forced_device:
            self.device = forced_device
        elif os.environ.get("SPACES_ZERO_GPU") or os.environ.get("SPACE_ID"):
            self.device = "cpu"
        else:
            self.device = "cuda:0" if torch.cuda.is_available() else "cpu"
        self.model = YOLO(str(weights_path))
        self.lock = threading.Lock()
        raw_names = getattr(self.model, "names", {}) or {}
        if isinstance(raw_names, list):
            self.model_names = {i: name for i, name in enumerate(raw_names)}
        else:
            self.model_names = {int(k): str(v) for k, v in raw_names.items()}

    def predict_image_bgr(
        self,
        image_bgr: np.ndarray,
        conf: float = 0.45,
        iou: float = 0.50,
    ) -> dict[str, Any]:
        """Run YOLO inference on a BGR image and return standardized JSON."""
        height, width = image_bgr.shape[:2]
        start_t = time.perf_counter()
        with self.lock:
            results = self.model.predict(
                source=image_bgr,
                conf=float(conf),
                iou=float(iou),
                device=self.device,
                verbose=False,
            )
        elapsed_ms = round((time.perf_counter() - start_t) * 1000.0, 2)

        detections: list[dict[str, Any]] = []
        if results:
            boxes = results[0].boxes
            if boxes is not None and len(boxes) > 0:
                xyxy_list = boxes.xyxy.cpu().tolist()
                conf_list = boxes.conf.cpu().tolist()
                cls_list = boxes.cls.cpu().tolist()

                for xyxy, score, cls_idx in zip(xyxy_list, conf_list, cls_list):
                    cid = int(cls_idx)
                    cname = self.model_names.get(cid, str(cid))
                    meta = get_class_metadata(cname, cid)
                    detections.append(
                        {
                            "class_id": meta["class_id"],
                            "class_name": meta["class_name"],
                            "label_vi": meta["label_vi"],
                            "group": meta["group"],
                            "group_vi": meta["group_vi"],
                            "confidence": round(float(score), 4),
                            "bbox": [round(float(v), 1) for v in xyxy],
                            "color": meta["color"],
                        }
                    )

        detections.sort(key=lambda d: d["confidence"], reverse=True)
        return {
            "image_width": int(width),
            "image_height": int(height),
            "inference_ms": elapsed_ms,
            "detections": detections,
        }

    def predict_image_bytes(
        self,
        raw_bytes: bytes,
        conf: float = 0.45,
        iou: float = 0.50,
    ) -> dict[str, Any]:
        image_bgr = _decode_image_bytes(raw_bytes)
        return self.predict_image_bgr(image_bgr, conf=conf, iou=iou)

    def predict_base64_frame(
        self,
        data_url: str,
        conf: float = 0.45,
        iou: float = 0.50,
    ) -> dict[str, Any]:
        payload = data_url.split(",", 1)[1] if "," in data_url else data_url
        raw_bytes = base64.b64decode(payload)
        return self.predict_image_bytes(raw_bytes, conf=conf, iou=iou)

    def predict_video_file(
        self,
        video_path: str | Path,
        conf: float = 0.45,
        iou: float = 0.50,
        max_frames: int = 30,
    ) -> dict[str, Any]:
        """Sample evenly spaced frames from a video and return representative detections."""
        cap = cv2.VideoCapture(str(video_path))
        if not cap.isOpened():
            raise ValueError("Không thể mở tệp video để phân tích.")

        try:
            total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)

            if total_frames > 0:
                sample_count = min(max_frames, total_frames)
                indices = sorted(
                    {
                        int(i * (total_frames - 1) / max(1, sample_count - 1))
                        for i in range(sample_count)
                    }
                )
            else:
                indices = list(range(max_frames))

            best_result: dict[str, Any] | None = None
            best_score = (-1, -1.0)
            total_ms = 0.0
            analyzed = 0

            for idx in indices:
                if total_frames > 0:
                    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
                ok, frame = cap.read()
                if not ok or frame is None:
                    if total_frames <= 0:
                        break
                    continue

                res = self.predict_image_bgr(frame, conf=conf, iou=iou)
                analyzed += 1
                total_ms += res["inference_ms"]
                dets = res["detections"]
                avg_c = (
                    sum(d["confidence"] for d in dets) / len(dets) if dets else 0.0
                )
                score = (len(dets), avg_c)
                if score > best_score:
                    best_score = score
                    best_result = res

            if best_result is None:
                return {
                    "image_width": width,
                    "image_height": height,
                    "inference_ms": 0.0,
                    "frames_analyzed": analyzed,
                    "detections": [],
                }

            return {
                "image_width": best_result["image_width"],
                "image_height": best_result["image_height"],
                "inference_ms": round(total_ms / max(1, analyzed), 2),
                "frames_analyzed": analyzed,
                "detections": best_result["detections"],
            }
        finally:
            cap.release()
