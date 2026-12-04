"""Hugging Face Spaces (Gradio SDK) entrypoint exposing the WasteVision AI FastAPI + WebSocket backend."""

from __future__ import annotations

import os
import sys
from pathlib import Path

os.environ.setdefault("YOLO_CONFIG_DIR", "/tmp/Ultralytics")
os.environ.setdefault("MPLCONFIGDIR", "/tmp/matplotlib")

BACKEND_DIR = Path(__file__).resolve().parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import gradio as gr  # noqa: E402
import uvicorn  # noqa: E402
from main import _ensure_ready, app as fastapi_app  # noqa: E402

# Warm up SQLite DB and YOLO26s weights on startup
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
        - **API Docs (Swagger):** [`/docs`](/docs)
        - **Image Detection:** `POST /api/detect/image`
        - **Video Detection:** `POST /api/detect/video`
        - **Real-time WebSocket:** `WS /ws/detect`
        """
    )

app = gr.mount_gradio_app(fastapi_app, demo, path="/")

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "7860"))
    uvicorn.run(app, host="0.0.0.0", port=port)
