import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import benchmarkData from '../data/benchmarkMetrics.json';
import {
  compareImageModels,
  createDemoSampleImageDataUrl,
} from '../services/api';
import {
  AlertTriangleIcon,
  CompareIcon,
  ImageIcon,
  RefreshIcon,
  ScanFrameIcon,
  SparklesIcon,
  UploadIcon,
} from './Icons';

const CURVE_METRICS = [
  { id: 'map50', label: 'mAP@50 (%)', unit: '%', lowerBetter: false },
  { id: 'map50_95', label: 'mAP@50-95 (%)', unit: '%', lowerBetter: false },
  { id: 'precision', label: 'Precision (%)', unit: '%', lowerBetter: false },
  { id: 'recall', label: 'Recall (%)', unit: '%', lowerBetter: false },
  { id: 'box_loss', label: 'Val Box Loss', unit: '', lowerBetter: true },
];

function hexToRgba(hex, alpha) {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

function f1Score(p, r) {
  if (!p || !r) return 0;
  return Number(((2 * p * r) / (p + r)).toFixed(2));
}

function CompareViewport({
  title,
  accentColor,
  sizeMb,
  imageUrl,
  sourceSize,
  result,
  isLoading,
}) {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const [highlightedIdx, setHighlightedIdx] = useState(null);

  const detections = result?.detections || [];

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const rect = stage.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.round(rect.width * dpr));
    const targetH = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const srcW = sourceSize.width || 960;
    const srcH = sourceSize.height || 640;
    if (!srcW || !srcH || detections.length === 0) return;

    const scale = Math.min(rect.width / srcW, rect.height / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    const offsetX = (rect.width - drawW) / 2;
    const offsetY = (rect.height - drawH) / 2;

    detections.forEach((det, idx) => {
      const [bx1, by1, bx2, by2] = det.bbox || [0, 0, 0, 0];
      const x = offsetX + bx1 * scale;
      const y = offsetY + by1 * scale;
      const w = Math.max(2, (bx2 - bx1) * scale);
      const h = Math.max(2, (by2 - by1) * scale);

      const isHi = highlightedIdx === idx;
      const dim = highlightedIdx !== null && !isHi;
      const color = det.color || accentColor;

      ctx.save();
      ctx.globalAlpha = dim ? 0.28 : 1;

      ctx.fillStyle = hexToRgba(color, isHi ? 0.24 : 0.12);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = isHi ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 5);
      ctx.stroke();

      const labelText = `${det.label_vi} ${Math.round((det.confidence || 0) * 100)}%`;
      ctx.font = '600 11px "Be Vietnam Pro", sans-serif';
      const tw = ctx.measureText(labelText).width;
      const badgeW = tw + 14;
      const badgeH = 20;
      const badgeX = Math.max(4, Math.min(x, rect.width - badgeW - 4));
      const badgeY =
        y - badgeH - 4 >= 4
          ? y - badgeH - 4
          : Math.min(y + 4, rect.height - badgeH - 4);

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 4);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, badgeX + 7, badgeY + badgeH / 2 + 0.5);
      ctx.restore();
    });
  }, [detections, sourceSize, highlightedIdx, accentColor]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(stage);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => {
    setHighlightedIdx(null);
  }, [result]);

  return (
    <div className="panel-card compare-col">
      <div className="panel-head">
        <div className="compare-model-title">
          <span
            className="legend-dot"
            style={{ backgroundColor: accentColor }}
            aria-hidden="true"
          />
          <span className="panel-title">{title}</span>
          <span className="model-tag">{sizeMb} MB</span>
        </div>

        <div className="compare-pill-stats">
          {result ? (
            <>
              <span className="compare-stat-pill mono">
                {detections.length} vật thể
              </span>
              <span className="compare-stat-pill mono">
                {result.avg_confidence.toFixed(1)}%
              </span>
              <span className="compare-stat-pill mono">
                {Math.round(result.inference_ms)} ms
              </span>
            </>
          ) : (
            <span className="panel-meta">Chưa chạy</span>
          )}
        </div>
      </div>

      <div className="compare-canvas-wrap">
        <div ref={stageRef} className="compare-canvas-stage">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={`Kết quả ${title}`}
              className="viewport-media"
            />
          ) : (
            <div className="compare-empty-slot">
              <ImageIcon size={22} />
              <span>{title}</span>
            </div>
          )}
          <canvas ref={canvasRef} className="viewport-canvas" />
          {isLoading && (
            <div className="loading-overlay">
              <div className="spinner" aria-hidden="true" />
            </div>
          )}
        </div>

        {detections.length > 0 && (
          <div className="compare-chips">
            {detections.map((det, idx) => (
              <button
                key={`${title}_${det.class_name}_${idx}`}
                type="button"
                className={`mini-class-badge compare-chip-btn ${
                  highlightedIdx === idx ? 'active' : ''
                }`}
                style={{
                  borderColor: highlightedIdx === idx ? det.color : undefined,
                }}
                onMouseEnter={() => setHighlightedIdx(idx)}
                onMouseLeave={() => setHighlightedIdx(null)}
                onClick={() =>
                  setHighlightedIdx((p) => (p === idx ? null : idx))
                }
              >
                <span
                  className="chip-color-dot"
                  style={{ backgroundColor: det.color }}
                  aria-hidden="true"
                />
                <span>{det.label_vi}</span>
                <span className="mono">{Math.round(det.confidence * 100)}%</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TrainingCurveChart({ metricKey }) {
  const meta =
    CURVE_METRICS.find((m) => m.id === metricKey) || CURVE_METRICS[0];
  const s26 = benchmarkData.yolo26s.history || [];
  const s8 = benchmarkData.yolov8s.history || [];

  const { pts26, pts8, minY, maxY, maxEpoch } = useMemo(() => {
    const allVals = [...s26, ...s8].map((r) => Number(r[metricKey] ?? 0));
    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = (rawMax - rawMin) * 0.12 || 1;
    const lo = Math.max(0, Math.floor((rawMin - pad) * 10) / 10);
    const hi = meta.unit === '%'
      ? Math.min(100, Math.ceil((rawMax + pad) * 10) / 10)
      : Math.ceil((rawMax + pad) * 100) / 100;
    const maxEp = Math.max(
      s26[s26.length - 1]?.epoch || 1,
      s8[s8.length - 1]?.epoch || 1
    );

    const W = 540;
    const H = 190;
    const padL = 44;
    const padR = 14;
    const padT = 14;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const toPoints = (rows) =>
      rows
        .map((r) => {
          const x = padL + ((r.epoch - 1) / Math.max(1, maxEp - 1)) * plotW;
          const v = Number(r[metricKey] ?? 0);
          const y = padT + (1 - (v - lo) / Math.max(0.0001, hi - lo)) * plotH;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    return {
      pts26: toPoints(s26),
      pts8: toPoints(s8),
      minY: lo,
      maxY: hi,
      maxEpoch: maxEp,
    };
  }, [metricKey, s26, s8, meta.unit]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg
      viewBox="0 0 540 190"
      className="curve-svg"
      role="img"
      aria-label={`Biểu đồ ${meta.label} giữa YOLO26s và YOLOv8s`}
    >
      {yTicks.map((t) => {
        const y = 14 + t * (190 - 40);
        const val = maxY - t * (maxY - minY);
        return (
          <g key={t}>
            <line
              x1="44"
              y1={y}
              x2="526"
              y2={y}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x="38"
              y={y + 3}
              textAnchor="end"
              fontSize="10"
              fill="var(--text-muted)"
              fontFamily="var(--font-mono)"
            >
              {meta.unit === '%' ? `${val.toFixed(0)}%` : val.toFixed(2)}
            </text>
          </g>
        );
      })}

      {/* X axis epoch labels */}
      {[1, Math.round(maxEpoch / 2), maxEpoch].map((ep) => {
        const x = 44 + ((ep - 1) / Math.max(1, maxEpoch - 1)) * (540 - 58);
        return (
          <text
            key={ep}
            x={x}
            y="182"
            textAnchor="middle"
            fontSize="10"
            fill="var(--text-muted)"
            fontFamily="var(--font-mono)"
          >
            Ep {ep}
          </text>
        );
      })}

      <polyline
        fill="none"
        stroke="#38BDF8"
        strokeWidth="2.2"
        strokeLinejoin="round"
        points={pts8}
      />
      <polyline
        fill="none"
        stroke="#10B981"
        strokeWidth="2.5"
        strokeLinejoin="round"
        points={pts26}
      />
    </svg>
  );
}

export default function ModelCompare({ demoMode, onNotify }) {
  const [conf, setConf] = useState(0.45);
  const [iou, setIou] = useState(0.5);
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [sourceSize, setSourceSize] = useState({ width: 960, height: 640 });
  const [compareResult, setCompareResult] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [curveMetric, setCurveMetric] = useState('map50');

  const fileInputRef = useRef(null);

  useEffect(() => {
    return () => {
      if (imageUrl && imageUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imageUrl);
      }
    };
  }, [imageUrl]);

  const handleSelectFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Chọn tệp ảnh hợp lệ (.jpg, .png, .webp).');
      return;
    }
    setErrorMsg('');
    setCompareResult(null);
    setImageFile(file);
    const url = URL.createObjectURL(file);
    setImageUrl(url);

    const img = new Image();
    img.onload = () => {
      setSourceSize({
        width: img.naturalWidth || 960,
        height: img.naturalHeight || 640,
      });
    };
    img.src = url;
  };

  const handleSampleImage = () => {
    const dataUrl = createDemoSampleImageDataUrl();
    setErrorMsg('');
    setCompareResult(null);
    setImageUrl(dataUrl);
    setSourceSize({ width: 960, height: 640 });
    fetch(dataUrl)
      .then((res) => res.blob())
      .then((blob) => {
        setImageFile(
          new File([blob], 'anh_mau_phan_loai.png', { type: 'image/png' })
        );
      });
  };

  const handleRunCompare = async () => {
    if (!imageFile) {
      setErrorMsg('Hãy chọn ảnh hoặc dùng Ảnh mẫu trước.');
      return;
    }
    setErrorMsg('');
    setIsLoading(true);
    try {
      const res = await compareImageModels(imageFile, {
        conf,
        iou,
        demoMode,
        width: sourceSize.width,
        height: sourceSize.height,
      });
      setSourceSize({
        width: res.image_width || sourceSize.width,
        height: res.image_height || sourceSize.height,
      });
      setCompareResult(res);
      onNotify?.('Đã hoàn tất so sánh YOLO26s vs YOLOv8s.', 'success');
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi khi so sánh 2 mô hình.');
      onNotify?.(err.message || 'Lỗi so sánh mô hình.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleClear = () => {
    setImageFile(null);
    setImageUrl('');
    setCompareResult(null);
    setErrorMsg('');
  };

  const b26 = benchmarkData.yolo26s.best;
  const b8 = benchmarkData.yolov8s.best;
  const f1_26 = f1Score(b26.precision, b26.recall);
  const f1_8 = f1Score(b8.precision, b8.recall);

  const summaryRows = [
    {
      label: 'Precision (Best)',
      v26: `${b26.precision.toFixed(2)}%`,
      v8: `${b8.precision.toFixed(2)}%`,
      diff: b26.precision - b8.precision,
      unit: '%',
      higherBetter: true,
    },
    {
      label: 'Recall (Best)',
      v26: `${b26.recall.toFixed(2)}%`,
      v8: `${b8.recall.toFixed(2)}%`,
      diff: b26.recall - b8.recall,
      unit: '%',
      higherBetter: true,
    },
    {
      label: 'F1-Score',
      v26: `${f1_26.toFixed(2)}%`,
      v8: `${f1_8.toFixed(2)}%`,
      diff: f1_26 - f1_8,
      unit: '%',
      higherBetter: true,
    },
    {
      label: 'mAP@50',
      v26: `${b26.map50.toFixed(2)}%`,
      v8: `${b8.map50.toFixed(2)}%`,
      diff: b26.map50 - b8.map50,
      unit: '%',
      higherBetter: true,
    },
    {
      label: 'mAP@50-95',
      v26: `${b26.map50_95.toFixed(2)}%`,
      v8: `${b8.map50_95.toFixed(2)}%`,
      diff: b26.map50_95 - b8.map50_95,
      unit: '%',
      higherBetter: true,
    },
    {
      label: 'Trọng số (.pt)',
      v26: '19.36 MB',
      v8: '21.47 MB',
      diff: 19.36 - 21.47,
      unit: ' MB',
      higherBetter: false,
    },
    {
      label: 'Số epoch hội tụ',
      v26: `${b26.epoch} / ${benchmarkData.yolo26s.epochs}`,
      v8: `${b8.epoch} / ${benchmarkData.yolov8s.epochs}`,
      diff: b26.epoch - b8.epoch,
      unit: ' ep',
      higherBetter: false,
    },
  ];

  return (
    <div
      className="compare-view"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) handleSelectFile(file);
      }}
    >
      {/* Compact Top Control Bar */}
      <section className={`panel-card ${isDragOver ? 'drag-highlight' : ''}`}>
        <div className="stage-bar">
          <div className="stage-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={14} />
              Chọn ảnh
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSampleImage}
            >
              <SparklesIcon size={14} />
              Ảnh mẫu
            </button>

            <label className="inline-slider">
              <span>Conf</span>
              <input
                type="range"
                min="0.1"
                max="0.95"
                step="0.05"
                value={conf}
                onChange={(e) => setConf(parseFloat(e.target.value))}
              />
              <span className="mono">{Math.round(conf * 100)}%</span>
            </label>

            <label className="inline-slider">
              <span>IoU</span>
              <input
                type="range"
                min="0.1"
                max="0.9"
                step="0.05"
                value={iou}
                onChange={(e) => setIou(parseFloat(e.target.value))}
              />
              <span className="mono">{Math.round(iou * 100)}%</span>
            </label>
          </div>

          <div className="stage-actions">
            {imageUrl && (
              <button
                type="button"
                className="btn btn-icon"
                onClick={handleClear}
                aria-label="Xóa ảnh"
                title="Làm mới"
              >
                <RefreshIcon size={15} />
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!imageFile || isLoading}
              onClick={handleRunCompare}
            >
              <ScanFrameIcon size={14} />
              {isLoading ? 'Đang so sánh...' : 'Chạy so sánh'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div style={{ padding: '10px 14px 0' }}>
            <div className="inline-alert" role="alert">
              <span className="inline-alert-text">
                <AlertTriangleIcon size={15} />
                <span>{errorMsg}</span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-secondary"
                onClick={() => setErrorMsg('')}
              >
                Đóng
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Side-by-Side Live Detection Stage */}
      <section
        className="compare-stage-grid"
        aria-label="So sánh nhận diện trực tiếp YOLO26s và YOLOv8s"
      >
        <CompareViewport
          title="YOLO26s"
          accentColor="#10B981"
          sizeMb={compareResult?.yolo26s?.size_mb || 19.36}
          imageUrl={imageUrl}
          sourceSize={sourceSize}
          result={compareResult?.yolo26s || null}
          isLoading={isLoading}
        />
        <CompareViewport
          title="YOLOv8s"
          accentColor="#38BDF8"
          sizeMb={compareResult?.yolov8s?.size_mb || 21.47}
          imageUrl={imageUrl}
          sourceSize={sourceSize}
          result={compareResult?.yolov8s || null}
          isLoading={isLoading}
        />
      </section>

      {/* Real Benchmark Comparison (results.csv) */}
      <section className="compare-metrics-grid" aria-label="So sánh chỉ số huấn luyện">
        {/* Table */}
        <div className="panel-card">
          <div className="panel-head">
            <h2 className="panel-title">
              <CompareIcon size={15} />
              Chỉ số thực nghiệm (8 lớp)
            </h2>
          </div>
          <div className="table-scroll">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Chỉ số</th>
                  <th>YOLO26s</th>
                  <th>YOLOv8s</th>
                  <th>Chênh lệch</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map((row) => {
                  const isGood = row.higherBetter
                    ? row.diff >= 0
                    : row.diff <= 0;
                  const sign = row.diff > 0 ? '+' : '';
                  const diffText = Number.isInteger(row.diff)
                    ? `${sign}${row.diff}${row.unit}`
                    : `${sign}${row.diff.toFixed(2)}${row.unit}`;
                  return (
                    <tr key={row.label}>
                      <td style={{ fontWeight: 600 }}>{row.label}</td>
                      <td className="mono" style={{ color: '#10B981', fontWeight: 700 }}>
                        {row.v26}
                      </td>
                      <td className="mono" style={{ color: '#38BDF8', fontWeight: 600 }}>
                        {row.v8}
                      </td>
                      <td>
                        <span
                          className={`delta-pill mono ${isGood ? 'pos' : 'neg'}`}
                        >
                          {diffText}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Epoch Curves */}
        <div className="panel-card">
          <div className="panel-head" style={{ flexWrap: 'wrap' }}>
            <div className="curve-legend">
              <span className="curve-legend-item">
                <span className="legend-dot" style={{ backgroundColor: '#10B981' }} />
                YOLO26s ({benchmarkData.yolo26s.epochs} ep)
              </span>
              <span className="curve-legend-item">
                <span className="legend-dot" style={{ backgroundColor: '#38BDF8' }} />
                YOLOv8s ({benchmarkData.yolov8s.epochs} ep)
              </span>
            </div>

            <div className="mode-pills" role="group" aria-label="Chọn chỉ số biểu đồ">
              {CURVE_METRICS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={curveMetric === m.id}
                  className={`mode-pill ${curveMetric === m.id ? 'active' : ''}`}
                  onClick={() => setCurveMetric(m.id)}
                >
                  {m.label.replace(' (%)', '')}
                </button>
              ))}
            </div>
          </div>

          <div className="panel-body">
            <TrainingCurveChart metricKey={curveMetric} />
          </div>
        </div>
      </section>
    </div>
  );
}
