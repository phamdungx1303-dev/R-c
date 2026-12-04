---
title: WasteVision AI
emoji: ♻️
colorFrom: green
colorTo: blue
sdk: gradio
sdk_version: 6.33.0
python_version: '3.12'
app_file: app.py
pinned: false
---

# WasteVision AI

Hệ thống nhận diện và phân loại rác thải thông minh sử dụng **YOLO26s** (`backend/weights/best.pt`), **FastAPI** (REST + WebSocket) và **React + Vite**.

## Endpoints Backend

- `GET /api/health` — Kiểm tra trạng thái model YOLO26s
- `POST /api/detect/image` — Nhận diện ảnh tĩnh
- `POST /api/detect/video` — Phân tích video
- `WS /ws/detect` — Nhận diện Webcam / Video thời gian thực
- `GET /api/history`, `GET /api/stats`, `GET /api/history/export` — Lịch sử, thống kê & xuất CSV
- `GET /docs` — Tài liệu Swagger UI

## Triển khai Frontend trên Vercel

- **Root Directory:** `frontend`
- **Environment Variable:** `VITE_API_BASE_URL=https://dung13032006-phamdungx1303.hf.space`
