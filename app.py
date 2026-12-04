"""Hugging Face Spaces (Gradio + ZeroGPU) entrypoint exposing WasteVision AI FastAPI + WebSocket backend."""

from __future__ import annotations

import os
import sys
from pathlib import Path

# Must be imported BEFORE torch / ultralytics on Hugging Face ZeroGPU Spaces
try:
    import spaces
except ImportError:
    spaces = None

os.environ.setdefault("YOLO_CONFIG_DIR", "/tmp/Ultralytics")
os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")

BACKEND_DIR = Path(__file__).resolve().parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import io  # noqa: E402

import gradio as gr  # noqa: E402
import uvicorn  # noqa: E402
from main import _ensure_ready, app as fastapi_app  # noqa: E402


def _gpu_decorator(fn):
    if spaces is not None and hasattr(spaces, "GPU"):
        return spaces.GPU(duration=30)(fn)
    return fn


@_gpu_decorator
def detect_image_gradio(image, conf: float = 0.45, iou: float = 0.50):
    """Run YOLO26s inference for Gradio UI and satisfy ZeroGPU startup check."""
    if image is None:
        return {"detections": [], "message": "Vui lòng chọn ảnh."}
    det = _ensure_ready()
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=92)
    return det.predict_image_bytes(buf.getvalue(), conf=float(conf), iou=float(iou))


# Warm up SQLite DB and YOLO26s weights on CPU (safe on ZeroGPU main process)
_ensure_ready()

# Remove root "/" JSON route so Gradio can serve the landing status UI at "/"
fastapi_app.router.routes = [
    route
    for route in fastapi_app.router.routes
    if getattr(route, "path", None) != "/"
]

with gr.Blocks(title="WasteVision AI API") as demo:
    gr.Markdown(
        """
        # WasteVision AI — Backend API (YOLO26s)

        FastAPI + WebSocket backend đang hoạt động.
        - **Health check:** [`/api/health`](/api/health)
        - **Swagger Docs:** [`/docs`](/docs)
        - **Endpoints:** `POST /api/detect/image`, `POST /api/detect/video`, `WS /ws/detect`
        """
    )
    with gr.Row():
        img_in = gr.Image(type="pil", label="Kiểm thử nhanh ảnh rác thải")
        json_out = gr.JSON(label="Kết quả nhận diện")
    with gr.Row():
        conf_in = gr.Slider(0.1, 0.95, value=0.45, step=0.05, label="Confidence")
        iou_in = gr.Slider(0.1, 0.9, value=0.50, step=0.05, label="IoU")
    run_btn = gr.Button("Nhận diện thử", variant="primary")
    run_btn.click(
        fn=detect_image_gradio,
        inputs=[img_in, conf_in, iou_in],
        outputs=json_out,
    )

app = gr.mount_gradio_app(fastapi_app, demo, path="/")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "7860"))
    uvicorn.run(app, host="0.0.0.0", port=port)
