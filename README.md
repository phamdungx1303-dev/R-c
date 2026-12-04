---
title: WasteVision AI
emoji: ♻️
colorFrom: green
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
---

# WasteVision AI

Hệ thống nhận diện và phân loại rác thải theo thời gian thực sử dụng **YOLO26s** (`backend/weights/best.pt`), **FastAPI** (REST + WebSocket) và **React + Vite**.

## Cấu trúc dự án

- `Dockerfile` — Cấu hình Docker cho **Hugging Face Spaces** (Python 3.11, PyTorch CPU-only, port `7860`, user `uid=1000`).
- `backend/` — FastAPI server (`main.py`, `inference.py`, `database.py`, `weights/best.pt`).
- `frontend/` — Giao diện web React + Vite (triển khai trên **Vercel**).

## Triển khai Backend trên Hugging Face Spaces (Docker Free 16GB RAM)

1. Tạo Space mới tại https://huggingface.co/new-space:
   - **SDK:** `Docker` → chọn template `Blank`
   - **Hardware:** `CPU basic (2 vCPU · 16 GB RAM)` (Free)
2. Đẩy repository này lên Hugging Face Space (nhớ cài `git-lfs`):
   ```bash
   git remote add hf https://huggingface.co/spaces/<HF_USERNAME>/<SPACE_NAME>
   git push hf main
   ```
3. Sau khi Space build xong (`Running`), kiểm tra API tại:
   - `https://<HF_USERNAME>-<SPACE_NAME>.hf.space/api/health`

## Triển khai Frontend trên Vercel (Free)

1. Vào https://vercel.com/new và import repo GitHub này.
2. Cấu hình:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Environment Variables:**
     - `VITE_API_BASE_URL` = `https://<HF_USERNAME>-<SPACE_NAME>.hf.space`
     - `VITE_WS_BASE_URL` = `wss://<HF_USERNAME>-<SPACE_NAME>.hf.space` *(tùy chọn — tự suy từ `VITE_API_BASE_URL` nếu để trống)*
3. Nhấn **Deploy**.
