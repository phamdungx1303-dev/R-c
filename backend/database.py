"""SQLite persistence, statistics aggregation, and CSV export for WasteVision AI."""

from __future__ import annotations

import csv
import io
import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DB_PATH = Path(__file__).resolve().parent / "waste_vision.db"

SOURCE_LABELS_VI = {
    "image": "Tải ảnh",
    "webcam": "Webcam",
    "video": "Video",
}


def _get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Create SQLite tables if they do not exist."""
    with _get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS detection_history (
                id TEXT PRIMARY KEY,
                timestamp TEXT NOT NULL,
                source TEXT NOT NULL,
                filename TEXT NOT NULL,
                image_width INTEGER NOT NULL,
                image_height INTEGER NOT NULL,
                inference_ms REAL NOT NULL,
                total_objects INTEGER NOT NULL,
                detections_json TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_history_timestamp
            ON detection_history (timestamp DESC)
            """
        )
        conn.commit()


def _row_to_record(row: sqlite3.Row) -> dict[str, Any]:
    detections = json.loads(row["detections_json"] or "[]")
    return {
        "id": row["id"],
        "timestamp": row["timestamp"],
        "source": row["source"],
        "filename": row["filename"],
        "image_width": row["image_width"],
        "image_height": row["image_height"],
        "inference_ms": row["inference_ms"],
        "detections": detections,
    }


def save_record(record: dict[str, Any]) -> dict[str, Any]:
    """Insert a detection record into SQLite and return the normalized payload."""
    detections = record.get("detections") or []
    rec_id = record.get("id") or f"rec_{uuid.uuid4().hex[:12]}"
    timestamp = record.get("timestamp") or datetime.now(timezone.utc).isoformat()
    normalized = {
        "id": str(rec_id),
        "timestamp": str(timestamp),
        "source": str(record.get("source") or "image"),
        "filename": str(record.get("filename") or "khong_ten"),
        "image_width": int(record.get("image_width") or 0),
        "image_height": int(record.get("image_height") or 0),
        "inference_ms": round(float(record.get("inference_ms") or 0), 2),
        "detections": detections,
    }

    with _get_connection() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO detection_history (
                id, timestamp, source, filename,
                image_width, image_height, inference_ms,
                total_objects, detections_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                normalized["id"],
                normalized["timestamp"],
                normalized["source"],
                normalized["filename"],
                normalized["image_width"],
                normalized["image_height"],
                normalized["inference_ms"],
                len(detections),
                json.dumps(detections, ensure_ascii=False),
            ),
        )
        conn.commit()

    return normalized


def get_history(
    limit: int = 200,
    source: str | None = None,
    group: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    """Return detection history newest-first, with optional filters."""
    query = "SELECT * FROM detection_history"
    params: list[Any] = []
    if source and source != "all":
        query += " WHERE source = ?"
        params.append(source)
    query += " ORDER BY timestamp DESC LIMIT ?"
    params.append(max(1, min(int(limit), 1000)))

    with _get_connection() as conn:
        rows = conn.execute(query, params).fetchall()

    records = [_row_to_record(r) for r in rows]

    if group and group != "all":
        records = [
            r
            for r in records
            if any(d.get("group") == group for d in r.get("detections", []))
        ]

    if search and search.strip():
        q = search.strip().lower()
        records = [
            r
            for r in records
            if q in (r.get("filename") or "").lower()
            or any(
                q in (d.get("label_vi") or "").lower()
                or q in (d.get("group_vi") or "").lower()
                or q in (d.get("class_name") or "").lower()
                for d in r.get("detections", [])
            )
        ]

    return records


def delete_record(record_id: str) -> bool:
    """Delete a single history record by ID."""
    with _get_connection() as conn:
        cur = conn.execute(
            "DELETE FROM detection_history WHERE id = ?", (record_id,)
        )
        conn.commit()
        return cur.rowcount > 0


def clear_history() -> int:
    """Delete all history records and return count removed."""
    with _get_connection() as conn:
        cur = conn.execute("DELETE FROM detection_history")
        conn.commit()
        return cur.rowcount


def get_stats(
    waste_groups: list[dict[str, Any]],
    waste_classes: list[dict[str, Any]],
) -> dict[str, Any]:
    """Aggregate totals and breakdowns for 4 waste groups and 8 waste classes."""
    records = get_history(limit=1000)
    group_counts = {g["id"]: 0 for g in waste_groups}
    class_counts = {c["name"]: 0 for c in waste_classes}

    total_detections = 0
    conf_sum = 0.0

    for rec in records:
        for det in rec.get("detections", []):
            total_detections += 1
            conf_sum += float(det.get("confidence", 0.0))
            grp = det.get("group", "residual")
            cls_name = det.get("class_name", "other_residual")
            group_counts[grp] = group_counts.get(grp, 0) + 1
            class_counts[cls_name] = class_counts.get(cls_name, 0) + 1

    groups_out = []
    for g in waste_groups:
        cnt = group_counts.get(g["id"], 0)
        pct = (cnt / total_detections * 100.0) if total_detections > 0 else 0.0
        groups_out.append({**g, "count": cnt, "percentage": round(pct, 2)})

    classes_out = []
    for c in waste_classes:
        cnt = class_counts.get(c["name"], 0)
        pct = (cnt / total_detections * 100.0) if total_detections > 0 else 0.0
        classes_out.append({**c, "count": cnt, "percentage": round(pct, 2)})
    classes_out.sort(key=lambda item: (-item["count"], item["id"]))

    top_group = max(groups_out, key=lambda x: x["count"]) if total_detections > 0 else None
    avg_conf = (conf_sum / total_detections * 100.0) if total_detections > 0 else 0.0

    return {
        "totalRecords": len(records),
        "totalDetections": total_detections,
        "avgConfidence": round(avg_conf, 2),
        "topGroup": top_group,
        "groups": groups_out,
        "classes": classes_out,
    }


def export_history_csv() -> str:
    """Export all detection history to a UTF-8 BOM CSV string in Vietnamese."""
    records = get_history(limit=1000)
    buf = io.StringIO()
    buf.write("\ufeff")
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "Thời gian",
            "Nguồn",
            "Tên tệp",
            "Số vật thể",
            "Chi tiết loại rác",
            "Nhóm rác",
            "Độ tin cậy TB (%)",
            "Thời gian xử lý (ms)",
        ]
    )

    for rec in records:
        dets = rec.get("detections", [])
        avg_conf = (
            sum(float(d.get("confidence", 0.0)) for d in dets) / len(dets) * 100.0
            if dets
            else 0.0
        )
        class_list = "; ".join(
            f"{d.get('label_vi', d.get('class_name'))} ({round(float(d.get('confidence', 0.0)) * 100)}%)"
            for d in dets
        )
        group_list = "; ".join(
            dict.fromkeys(d.get("group_vi", d.get("group", "")) for d in dets)
        )

        try:
            dt = datetime.fromisoformat(rec["timestamp"].replace("Z", "+00:00"))
            time_str = dt.astimezone().strftime("%H:%M:%S %d/%m/%Y")
        except Exception:
            time_str = rec.get("timestamp", "")

        writer.writerow(
            [
                rec["id"],
                time_str,
                SOURCE_LABELS_VI.get(rec["source"], rec["source"]),
                rec["filename"],
                len(dets),
                class_list or "Không phát hiện",
                group_list or "-",
                f"{avg_conf:.1f}",
                round(float(rec.get("inference_ms", 0))),
            ]
        )

    return buf.getvalue()
