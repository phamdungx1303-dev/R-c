import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangleIcon,
  CameraSnapIcon,
  ImageIcon,
  LayersIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  ScanFrameIcon,
  SlidersIcon,
  SparklesIcon,
  StopCircleIcon,
  TagIcon,
  TrashIcon,
  UploadIcon,
  VideoFilmIcon,
  WebcamIcon,
} from './Icons';
import {
  RealtimeDetectionSocket,
  WASTE_GROUPS,
  createDemoSampleImageDataUrl,
  detectImage,
  detectVideo,
  saveDetectionSnapshot,
} from '../services/api';

const MODES = [
  { id: 'image', label: 'Ảnh', Icon: ImageIcon },
  { id: 'webcam', label: 'Webcam', Icon: WebcamIcon },
  { id: 'video', label: 'Video', Icon: VideoFilmIcon },
];

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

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
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function DetectionCanvas({
  demoMode,
  onDetectionComplete,
  onNotify,
}) {
  const [mode, setMode] = useState('image');
  const [conf, setConf] = useState(0.45);
  const [iou, setIou] = useState(0.5);
  const [showLabels, setShowLabels] = useState(true);
  const [fillBoxes, setFillBoxes] = useState(true);

  const [detections, setDetections] = useState([]);
  const [sourceSize, setSourceSize] = useState({ width: 960, height: 640 });
  const [inferenceMs, setInferenceMs] = useState(null);
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [pinnedIdx, setPinnedIdx] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);

  const highlightedIdx = hoveredIdx !== null ? hoveredIdx : pinnedIdx;

  // Image mode state
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [isImageLoading, setIsImageLoading] = useState(false);
  const imageInputRef = useRef(null);
  const imageElemRef = useRef(null);

  // Webcam mode state
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [webcamActive, setWebcamActive] = useState(false);
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [fps, setFps] = useState(0);
  const webcamVideoRef = useRef(null);
  const webcamStreamRef = useRef(null);

  // Video mode state
  const [videoFile, setVideoFile] = useState(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoRealtimeEnabled, setVideoRealtimeEnabled] = useState(true);
  const [isVideoAnalyzing, setIsVideoAnalyzing] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const videoInputRef = useRef(null);
  const videoElemRef = useRef(null);

  // Canvas & WebSocket refs
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const captureCanvasRef = useRef(null);
  const socketRef = useRef(null);
  const rafRef = useRef(null);
  const lastFrameSentAtRef = useRef(0);
  const fpsCounterRef = useRef({ frames: 0, lastReset: performance.now() });

  useEffect(() => {
    return () => {
      if (imageUrl && imageUrl.startsWith('blob:')) {
        URL.revokeObjectURL(imageUrl);
      }
    };
  }, [imageUrl]);

  useEffect(() => {
    return () => {
      if (videoUrl && videoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(videoUrl);
      }
    };
  }, [videoUrl]);

  const stopRealtimePipeline = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (socketRef.current) {
      socketRef.current.close();
      socketRef.current = null;
    }
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((track) => track.stop());
      webcamStreamRef.current = null;
    }
    if (webcamVideoRef.current) {
      webcamVideoRef.current.srcObject = null;
    }
    setWebcamActive(false);
    setWsStatus('disconnected');
    setFps(0);
  }, []);

  useEffect(() => {
    return () => {
      stopRealtimePipeline();
    };
  }, [stopRealtimePipeline]);

  useEffect(() => {
    if (socketRef.current) {
      socketRef.current.updateThresholds({ conf, iou });
    }
  }, [conf, iou]);

  const drawDetections = useCallback(() => {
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

      const isHighlighted = highlightedIdx === idx;
      const dimOthers = highlightedIdx !== null && !isHighlighted;
      const color = det.color || '#10B981';

      ctx.save();
      ctx.globalAlpha = dimOthers ? 0.28 : 1;

      if (fillBoxes || isHighlighted) {
        ctx.fillStyle = hexToRgba(color, isHighlighted ? 0.24 : 0.12);
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 6);
        ctx.fill();
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = isHighlighted ? 3 : 2;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 6);
      ctx.stroke();

      if (showLabels) {
        const confText = `${Math.round((det.confidence || 0) * 100)}%`;
        const labelText = `${det.label_vi} ${confText}`;
        ctx.font = '600 12px "Be Vietnam Pro", sans-serif';
        const textMetrics = ctx.measureText(labelText);
        const padX = 8;
        const badgeW = textMetrics.width + padX * 2;
        const badgeH = 22;

        const badgeX = Math.max(6, Math.min(x, rect.width - badgeW - 6));
        const badgeY =
          y - badgeH - 4 >= 6
            ? y - badgeH - 4
            : Math.min(y + 4, rect.height - badgeH - 6);

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, badgeX + padX, badgeY + badgeH / 2 + 0.5);
      }

      ctx.restore();
    });
  }, [detections, sourceSize, showLabels, fillBoxes, highlightedIdx]);

  useEffect(() => {
    drawDetections();
  }, [drawDetections]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => {
      drawDetections();
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [drawDetections]);

  const handleModeSwitch = (nextMode) => {
    if (nextMode === mode) return;
    stopRealtimePipeline();
    if (videoElemRef.current) {
      videoElemRef.current.pause();
    }
    setIsVideoPlaying(false);
    setDetections([]);
    setInferenceMs(null);
    setHoveredIdx(null);
    setPinnedIdx(null);
    setErrorMsg('');
    setMode(nextMode);
  };

  // === IMAGE ===
  const handleSelectImageFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Chọn tệp ảnh hợp lệ (.jpg, .png, .webp).');
      return;
    }
    setErrorMsg('');
    setDetections([]);
    setInferenceMs(null);
    setHoveredIdx(null);
    setPinnedIdx(null);
    setImageFile(file);
    setImageUrl(URL.createObjectURL(file));
  };

  const handleLoadSampleImage = () => {
    const dataUrl = createDemoSampleImageDataUrl();
    setErrorMsg('');
    setDetections([]);
    setInferenceMs(null);
    setHoveredIdx(null);
    setPinnedIdx(null);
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

  const handleRunImageDetection = async () => {
    if (!imageFile) {
      setErrorMsg('Hãy chọn ảnh trước khi nhận diện.');
      return;
    }
    setErrorMsg('');
    setIsImageLoading(true);
    try {
      const natW = imageElemRef.current?.naturalWidth || sourceSize.width || 960;
      const natH = imageElemRef.current?.naturalHeight || sourceSize.height || 640;
      setSourceSize({ width: natW, height: natH });

      const result = await detectImage(imageFile, {
        conf,
        iou,
        demoMode,
        width: natW,
        height: natH,
      });

      setSourceSize({
        width: result.image_width || natW,
        height: result.image_height || natH,
      });
      setDetections(result.detections);
      setInferenceMs(result.inference_ms);
      setPinnedIdx(null);
      onDetectionComplete?.(result, true);
      onNotify?.(`Phát hiện ${result.detections.length} vật thể.`, 'success');
    } catch (err) {
      setErrorMsg(err.message || 'Không thể nhận diện ảnh.');
      onNotify?.(err.message || 'Lỗi nhận diện ảnh.', 'error');
    } finally {
      setIsImageLoading(false);
    }
  };

  const handleClearImage = () => {
    setImageFile(null);
    setImageUrl('');
    setDetections([]);
    setInferenceMs(null);
    setHoveredIdx(null);
    setPinnedIdx(null);
    setErrorMsg('');
  };

  // === WEBCAM ===
  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore permission errors
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    if (mode === 'webcam') {
      refreshCameraList();
    }
  }, [mode, refreshCameraList]);

  const startSocketAndStreamLoop = useCallback(
    (videoEl, isWebcamSource) => {
      if (socketRef.current) {
        socketRef.current.close();
      }
      const socket = new RealtimeDetectionSocket({
        demoMode,
        conf,
        iou,
        onStatusChange: (status) => setWsStatus(status),
        onError: (msg) => setErrorMsg(msg),
        onResult: (res) => {
          setDetections(res.detections || []);
          setInferenceMs(res.inference_ms ?? null);
          if (res.image_width && res.image_height) {
            setSourceSize({ width: res.image_width, height: res.image_height });
          }

          fpsCounterRef.current.frames += 1;
          const now = performance.now();
          const elapsed = now - fpsCounterRef.current.lastReset;
          if (elapsed >= 1000) {
            setFps(Math.round((fpsCounterRef.current.frames * 1000) / elapsed));
            fpsCounterRef.current = { frames: 0, lastReset: now };
          }
        },
      });
      socket.connect();
      socketRef.current = socket;

      if (!captureCanvasRef.current) {
        captureCanvasRef.current = document.createElement('canvas');
      }

      const loop = (timestamp) => {
        if (!socketRef.current) return;
        const activeReady = isWebcamSource
          ? Boolean(webcamStreamRef.current)
          : videoEl && !videoEl.paused && !videoEl.ended;

        if (
          activeReady &&
          videoEl &&
          videoEl.readyState >= 2 &&
          timestamp - lastFrameSentAtRef.current >= 120
        ) {
          const vw = videoEl.videoWidth || 640;
          const vh = videoEl.videoHeight || 480;
          setSourceSize({ width: vw, height: vh });

          const cap = captureCanvasRef.current;
          if (cap.width !== vw || cap.height !== vh) {
            cap.width = vw;
            cap.height = vh;
          }
          const cctx = cap.getContext('2d');
          cctx.drawImage(videoEl, 0, 0, vw, vh);
          const dataUrl = demoMode ? '' : cap.toDataURL('image/jpeg', 0.72);
          const sent = socket.sendFrame(dataUrl, vw, vh);
          if (sent) {
            lastFrameSentAtRef.current = timestamp;
          }
        }
        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    },
    [conf, iou, demoMode]
  );

  const handleStartWebcam = async () => {
    setErrorMsg('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Trình duyệt không hỗ trợ Webcam.');
      return;
    }

    try {
      const constraints = {
        video: selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      webcamStreamRef.current = stream;
      if (webcamVideoRef.current) {
        webcamVideoRef.current.srcObject = stream;
        await webcamVideoRef.current.play();
        setSourceSize({
          width: webcamVideoRef.current.videoWidth || 1280,
          height: webcamVideoRef.current.videoHeight || 720,
        });
      }
      setWebcamActive(true);
      await refreshCameraList();
      startSocketAndStreamLoop(webcamVideoRef.current, true);
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setErrorMsg('Chưa cấp quyền Camera.');
      } else if (err?.name === 'NotFoundError') {
        setErrorMsg('Không tìm thấy Camera.');
      } else {
        setErrorMsg(err?.message || 'Không thể mở Webcam.');
      }
      stopRealtimePipeline();
    }
  };

  const handleSaveWebcamSnapshot = async () => {
    if (!webcamActive) return;
    try {
      const record = await saveDetectionSnapshot(
        {
          source: 'webcam',
          filename: `webcam_${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.jpg`,
          image_width: sourceSize.width,
          image_height: sourceSize.height,
          inference_ms: inferenceMs || 18,
          detections,
        },
        { demoMode }
      );
      onDetectionComplete?.(record, true);
      onNotify?.('Đã lưu ảnh chụp Webcam.', 'success');
    } catch (err) {
      onNotify?.(err.message || 'Không thể lưu ảnh.', 'error');
    }
  };

  // === VIDEO ===
  const handleSelectVideoFile = (file) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setErrorMsg('Chọn tệp video hợp lệ (.mp4, .webm, .mov).');
      return;
    }
    stopRealtimePipeline();
    setErrorMsg('');
    setDetections([]);
    setInferenceMs(null);
    setPinnedIdx(null);
    setIsVideoPlaying(false);
    setVideoCurrentTime(0);
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
  };

  const handleToggleVideoPlay = async () => {
    const vid = videoElemRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) {
      try {
        await vid.play();
        setIsVideoPlaying(true);
        if (videoRealtimeEnabled) {
          startSocketAndStreamLoop(vid, false);
        }
      } catch {
        setErrorMsg('Không thể phát video.');
      }
    } else {
      vid.pause();
      setIsVideoPlaying(false);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    }
  };

  const handleAnalyzeFullVideo = async () => {
    if (!videoFile) return;
    setErrorMsg('');
    setIsVideoAnalyzing(true);
    setVideoProgress(10);
    try {
      const vw = videoElemRef.current?.videoWidth || sourceSize.width || 1280;
      const vh = videoElemRef.current?.videoHeight || sourceSize.height || 720;
      const result = await detectVideo(videoFile, {
        conf,
        iou,
        demoMode,
        width: vw,
        height: vh,
        onProgress: (p) => setVideoProgress(p),
      });
      setSourceSize({
        width: result.image_width || vw,
        height: result.image_height || vh,
      });
      setDetections(result.detections);
      setInferenceMs(result.inference_ms);
      setPinnedIdx(null);
      onDetectionComplete?.(result, true);
      onNotify?.(`Đã phân tích (${result.detections.length} vật thể).`, 'success');
    } catch (err) {
      setErrorMsg(err.message || 'Lỗi phân tích video.');
      onNotify?.(err.message || 'Lỗi phân tích video.', 'error');
    } finally {
      setIsVideoAnalyzing(false);
      setVideoProgress(0);
    }
  };

  const handleClearVideo = () => {
    stopRealtimePipeline();
    if (videoElemRef.current) {
      videoElemRef.current.pause();
    }
    setVideoFile(null);
    setVideoUrl('');
    setDetections([]);
    setInferenceMs(null);
    setPinnedIdx(null);
    setIsVideoPlaying(false);
    setVideoCurrentTime(0);
    setVideoDuration(0);
    setErrorMsg('');
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    if (mode === 'image') handleSelectImageFile(file);
    if (mode === 'video') handleSelectVideoFile(file);
  };

  const groupCounts = useMemo(() => {
    const map = {};
    for (const d of detections) {
      map[d.group] = (map[d.group] || 0) + 1;
    }
    return WASTE_GROUPS.filter((g) => map[g.id] > 0).map((g) => ({
      ...g,
      count: map[g.id],
    }));
  }, [detections]);

  const hasActiveMedia =
    (mode === 'image' && Boolean(imageUrl)) ||
    (mode === 'webcam' && webcamActive) ||
    (mode === 'video' && Boolean(videoUrl));

  return (
    <div className="studio-grid">
      {/* LEFT: Main Vision Stage */}
      <section className="studio-stage-panel" aria-label="Khung nhận diện">
        {/* Single Unified Toolbar */}
        <div className="stage-bar">
          <div className="mode-pills" role="tablist" aria-label="Nguồn đầu vào">
            {MODES.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                className={`mode-pill ${mode === id ? 'active' : ''}`}
                onClick={() => handleModeSwitch(id)}
              >
                <Icon size={14} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="stage-actions">
            {mode === 'image' && (
              <>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => handleSelectImageFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => imageInputRef.current?.click()}
                >
                  <UploadIcon size={14} />
                  Chọn ảnh
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleLoadSampleImage}
                >
                  <SparklesIcon size={14} />
                  Ảnh mẫu
                </button>
                {imageUrl && (
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={handleClearImage}
                    aria-label="Làm mới ảnh"
                    title="Làm mới"
                  >
                    <RefreshIcon size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!imageFile || isImageLoading}
                  onClick={handleRunImageDetection}
                >
                  <ScanFrameIcon size={14} />
                  {isImageLoading ? 'Đang chạy...' : 'Nhận diện'}
                </button>
              </>
            )}

            {mode === 'webcam' && (
              <>
                <select
                  className="select-input"
                  value={selectedDeviceId}
                  disabled={webcamActive}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  aria-label="Chọn camera"
                >
                  {devices.length === 0 ? (
                    <option value="">Camera mặc định</option>
                  ) : (
                    devices.map((cam, index) => (
                      <option key={cam.deviceId || index} value={cam.deviceId}>
                        {cam.label || `Camera ${index + 1}`}
                      </option>
                    ))
                  )}
                </select>
                {!webcamActive ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleStartWebcam}
                  >
                    <WebcamIcon size={14} />
                    Bắt đầu
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleSaveWebcamSnapshot}
                    >
                      <CameraSnapIcon size={14} />
                      Lưu ảnh
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={stopRealtimePipeline}
                    >
                      <StopCircleIcon size={14} />
                      Dừng
                    </button>
                  </>
                )}
              </>
            )}

            {mode === 'video' && (
              <>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  hidden
                  onChange={(e) => handleSelectVideoFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => videoInputRef.current?.click()}
                >
                  <UploadIcon size={14} />
                  Chọn video
                </button>
                {videoUrl && (
                  <button
                    type="button"
                    className="btn btn-icon"
                    onClick={handleClearVideo}
                    aria-label="Xóa video"
                    title="Xóa video"
                  >
                    <TrashIcon size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!videoFile || isVideoAnalyzing}
                  onClick={handleAnalyzeFullVideo}
                >
                  <ScanFrameIcon size={14} />
                  {isVideoAnalyzing ? `${videoProgress}%` : 'Phân tích'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Viewport Body */}
        <div className="viewport-wrap">
          {errorMsg && (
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
          )}

          <div
            ref={stageRef}
            className={`viewport-stage ${isDragOver ? 'drag-over' : ''}`}
            onDragOver={(e) => {
              if (mode === 'image' || mode === 'video') {
                e.preventDefault();
                setIsDragOver(true);
              }
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
          >
            {mode === 'image' && imageUrl && (
              <img
                ref={imageElemRef}
                src={imageUrl}
                alt="Ảnh nhận diện rác thải"
                className="viewport-media"
                onLoad={(e) => {
                  setSourceSize({
                    width: e.currentTarget.naturalWidth || 960,
                    height: e.currentTarget.naturalHeight || 640,
                  });
                }}
              />
            )}

            {mode === 'webcam' && (
              <video
                ref={webcamVideoRef}
                muted
                playsInline
                className="viewport-media"
                style={{ display: webcamActive ? 'block' : 'none' }}
              />
            )}

            {mode === 'video' && videoUrl && (
              <video
                ref={videoElemRef}
                src={videoUrl}
                playsInline
                className="viewport-media"
                onLoadedMetadata={(e) => {
                  setVideoDuration(e.currentTarget.duration || 0);
                  setSourceSize({
                    width: e.currentTarget.videoWidth || 1280,
                    height: e.currentTarget.videoHeight || 720,
                  });
                }}
                onTimeUpdate={(e) => {
                  setVideoCurrentTime(e.currentTarget.currentTime || 0);
                }}
                onEnded={() => {
                  setIsVideoPlaying(false);
                  if (rafRef.current) {
                    cancelAnimationFrame(rafRef.current);
                    rafRef.current = null;
                  }
                }}
              />
            )}

            <canvas ref={canvasRef} className="viewport-canvas" />

            {hasActiveMedia && (
              <div className="viewport-hud">
                {webcamActive || (mode === 'video' && isVideoPlaying) ? (
                  <div className="hud-pill">
                    <span className="hud-dot-live" aria-hidden="true" />
                    <span>
                      LIVE{wsStatus === 'connecting' ? ' ...' : ''} · {fps} FPS
                    </span>
                  </div>
                ) : (
                  <div className="hud-pill">
                    {sourceSize.width}×{sourceSize.height}
                  </div>
                )}

                <div className="hud-pill">
                  <span>{detections.length} vật thể</span>
                  {inferenceMs !== null && <span>· {inferenceMs} ms</span>}
                </div>
              </div>
            )}

            {/* Minimal Empty States — Zero Paragraphs */}
            {mode === 'image' && !imageUrl && (
              <div className="viewport-empty">
                <div className="viewport-empty-icon">
                  <ImageIcon size={24} />
                </div>
                <p className="viewport-empty-title">Kéo thả ảnh vào đây</p>
                <div className="action-group">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => imageInputRef.current?.click()}
                  >
                    <UploadIcon size={14} />
                    Chọn ảnh
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleLoadSampleImage}
                  >
                    <SparklesIcon size={14} />
                    Ảnh mẫu
                  </button>
                </div>
              </div>
            )}

            {mode === 'webcam' && !webcamActive && (
              <div className="viewport-empty">
                <div className="viewport-empty-icon">
                  <WebcamIcon size={24} />
                </div>
                <p className="viewport-empty-title">Webcam thời gian thực</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleStartWebcam}
                >
                  <WebcamIcon size={14} />
                  Bắt đầu
                </button>
              </div>
            )}

            {mode === 'video' && !videoUrl && (
              <div className="viewport-empty">
                <div className="viewport-empty-icon">
                  <VideoFilmIcon size={24} />
                </div>
                <p className="viewport-empty-title">Kéo thả video vào đây</p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => videoInputRef.current?.click()}
                >
                  <UploadIcon size={14} />
                  Chọn video
                </button>
              </div>
            )}

            {(isImageLoading || isVideoAnalyzing) && (
              <div className="loading-overlay" role="status" aria-live="polite">
                <div className="spinner" aria-hidden="true" />
                <span>
                  {isVideoAnalyzing
                    ? `Đang phân tích ${videoProgress}%`
                    : 'Đang nhận diện...'}
                </span>
              </div>
            )}
          </div>

          {mode === 'video' && videoUrl && (
            <div className="video-controls-bar">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={handleToggleVideoPlay}
              >
                {isVideoPlaying ? <PauseIcon size={13} /> : <PlayIcon size={13} />}
                {isVideoPlaying ? 'Dừng' : 'Phát'}
              </button>
              <input
                type="range"
                className="video-timeline"
                aria-label="Tiến độ video"
                min="0"
                max={videoDuration || 100}
                step="0.1"
                value={videoCurrentTime}
                onChange={(e) => {
                  const next = parseFloat(e.target.value);
                  setVideoCurrentTime(next);
                  if (videoElemRef.current) {
                    videoElemRef.current.currentTime = next;
                  }
                }}
              />
              <span className="video-time">
                {formatDuration(videoCurrentTime)} / {formatDuration(videoDuration)}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* RIGHT: Slim Inspector Sidebar */}
      <aside className="inspector-panel" aria-label="Kết quả và tham số">
        {/* Card 1: Current Frame Detections */}
        <section className="panel-card">
          <div className="panel-head">
            <h2 className="panel-title">
              <ScanFrameIcon size={15} />
              Kết quả
            </h2>
            <span className="panel-meta">
              {detections.length}
              {inferenceMs !== null ? ` · ${inferenceMs}ms` : ''}
            </span>
          </div>

          <div className="panel-body">
            {detections.length === 0 ? (
              <div className="empty-hint">Chưa có vật thể</div>
            ) : (
              <>
                {groupCounts.length > 0 && (
                  <div className="group-pills-row">
                    {groupCounts.map((g) => (
                      <span key={g.id} className="group-count-pill">
                        <span
                          className="chip-color-dot"
                          style={{ backgroundColor: g.color }}
                          aria-hidden="true"
                        />
                        {g.label} <span className="mono">{g.count}</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="detection-list" role="group" aria-label="Danh sách đối tượng">
                  {detections.map((det, idx) => {
                    const isSelected = highlightedIdx === idx;
                    return (
                      <button
                        key={`${det.class_name}_${idx}`}
                        type="button"
                        aria-pressed={pinnedIdx === idx}
                        className={`detection-row ${isSelected ? 'highlighted' : ''}`}
                        style={{
                          borderColor: isSelected ? det.color : undefined,
                        }}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                        onClick={() =>
                          setPinnedIdx((prev) => (prev === idx ? null : idx))
                        }
                      >
                        <span className="detection-row-left">
                          <span
                            className="chip-color-dot"
                            style={{ backgroundColor: det.color }}
                            aria-hidden="true"
                          />
                          <span>
                            <div className="detection-row-name">{det.label_vi}</div>
                            <div className="detection-row-group">{det.group_vi}</div>
                          </span>
                        </span>
                        <span className="detection-row-conf">
                          {Math.round(det.confidence * 100)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>

        {/* Card 2: Compact Inference Parameters */}
        <section className="panel-card">
          <div className="panel-head">
            <h2 className="panel-title">
              <SlidersIcon size={15} />
              Tham số
            </h2>
          </div>

          <div className="panel-body">
            <div className="param-stack">
              <label className="param-item">
                <span className="param-row">
                  <span>Confidence</span>
                  <span className="param-val">{Math.round(conf * 100)}%</span>
                </span>
                <input
                  type="range"
                  min="0.1"
                  max="0.95"
                  step="0.05"
                  value={conf}
                  onChange={(e) => setConf(parseFloat(e.target.value))}
                />
              </label>

              <label className="param-item">
                <span className="param-row">
                  <span>IoU</span>
                  <span className="param-val">{Math.round(iou * 100)}%</span>
                </span>
                <input
                  type="range"
                  min="0.1"
                  max="0.9"
                  step="0.05"
                  value={iou}
                  onChange={(e) => setIou(parseFloat(e.target.value))}
                />
              </label>

              <div className="toggle-grid">
                <button
                  type="button"
                  className="toggle-pill"
                  aria-pressed={showLabels}
                  onClick={() => setShowLabels((v) => !v)}
                >
                  <TagIcon size={13} />
                  Nhãn
                </button>
                <button
                  type="button"
                  className="toggle-pill"
                  aria-pressed={fillBoxes}
                  onClick={() => setFillBoxes((v) => !v)}
                >
                  <LayersIcon size={13} />
                  Vùng chọn
                </button>
                {mode === 'video' && (
                  <button
                    type="button"
                    className="toggle-pill"
                    aria-pressed={videoRealtimeEnabled}
                    onClick={() => setVideoRealtimeEnabled((v) => !v)}
                  >
                    <VideoFilmIcon size={13} />
                    Live video
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </aside>
    </div>
  );
}
