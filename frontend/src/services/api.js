/**
 * Dịch vụ giao tiếp REST API & WebSocket cho WasteVision AI.
 * Hỗ trợ đầy đủ chế độ Live (kết nối FastAPI backend) và chế độ Demo (giả lập dữ liệu để xem trước UI).
 *
 * Lưu ý khi nối với model YOLO26s (best.pt):
 * Cập nhật lại khóa `class_name` trong `WASTE_CLASSES` bên dưới cho khớp tên class trong `data.yaml`.
 */

const DEFAULT_PROD_API = 'https://dung13032006-phamdungx1303.hf.space';
const isLocalHost =
  typeof window !== 'undefined' &&
  /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);

const rawApiBase =
  import.meta.env.VITE_API_BASE_URL ||
  (isLocalHost ? 'http://localhost:8000' : DEFAULT_PROD_API);
export const API_BASE_URL = rawApiBase.replace(/\/+$/, '');

const derivedWsBase = API_BASE_URL.replace(/^https:\/\//i, 'wss://').replace(
  /^http:\/\//i,
  'ws://'
);
export const WS_BASE_URL = (
  import.meta.env.VITE_WS_BASE_URL || derivedWsBase
).replace(/\/+$/, '');

const DEMO_STORAGE_KEY = 'waste_vision_demo_history_v2';

/**
 * 4 nhóm phân loại rác thải chính
 */
export const WASTE_GROUPS = [
  {
    id: 'recyclable',
    label: 'Rác tái chế',
    color: '#0EA5E9',
    softBg: '#E0F2FE',
    textColor: '#0369A1',
  },
  {
    id: 'organic',
    label: 'Rác hữu cơ',
    color: '#10B981',
    softBg: '#D1FAE5',
    textColor: '#047857',
  },
  {
    id: 'hazardous',
    label: 'Rác nguy hại',
    color: '#EF4444',
    softBg: '#FEE2E2',
    textColor: '#B91C1C',
  },
  {
    id: 'residual',
    label: 'Rác còn lại',
    color: '#64748B',
    softBg: '#F1F5F9',
    textColor: '#334155',
  },
];

/**
 * 8 loại rác thải (khớp chính xác 8 class của mô hình YOLO26s trong best.pt)
 */
export const WASTE_CLASSES = [
  {
    id: 0,
    name: 'pet_bottle',
    label: 'Chai nhựa PET',
    group: 'recyclable',
    color: '#0284C7',
  },
  {
    id: 1,
    name: 'plastic_cup_bag',
    label: 'Ly / Túi nhựa',
    group: 'recyclable',
    color: '#0EA5E9',
  },
  {
    id: 2,
    name: 'aluminum_can',
    label: 'Lon nhôm / Kim loại',
    group: 'recyclable',
    color: '#6366F1',
  },
  {
    id: 3,
    name: 'paper_cardboard',
    label: 'Giấy / Bìa carton',
    group: 'recyclable',
    color: '#38BDF8',
  },
  {
    id: 4,
    name: 'glass',
    label: 'Thủy tinh',
    group: 'recyclable',
    color: '#14B8A6',
  },
  {
    id: 5,
    name: 'battery_ewaste',
    label: 'Pin / Rác điện tử',
    group: 'hazardous',
    color: '#EF4444',
  },
  {
    id: 6,
    name: 'food_organic',
    label: 'Thực phẩm / Hữu cơ',
    group: 'organic',
    color: '#10B981',
  },
  {
    id: 7,
    name: 'other_residual',
    label: 'Rác còn lại',
    group: 'residual',
    color: '#64748B',
  },
];

const GROUP_MAP = Object.fromEntries(WASTE_GROUPS.map((g) => [g.id, g]));
const CLASS_MAP = Object.fromEntries(
  WASTE_CLASSES.map((c) => [c.name.toLowerCase(), c])
);

export function getGroupMeta(groupId) {
  return GROUP_MAP[groupId] || GROUP_MAP.residual;
}

export function getClassMeta(className) {
  if (!className) return WASTE_CLASSES[7];
  const key = String(className).toLowerCase().trim();
  if (CLASS_MAP[key]) return CLASS_MAP[key];

  // Tìm khớp gần đúng phòng trường hợp tên class có hậu tố/biến thể
  const fuzzy = WASTE_CLASSES.find(
    (item) => key.includes(item.name) || item.label.toLowerCase().includes(key)
  );
  return fuzzy || WASTE_CLASSES[7];
}

/**
 * Chuẩn hóa từng đối tượng phát hiện từ API về định dạng thống nhất của Frontend
 */
export function normalizeDetection(det) {
  const meta = getClassMeta(det.class_name || det.label);
  const groupMeta = getGroupMeta(det.group || meta.group);
  return {
    class_id: det.class_id ?? meta.id,
    class_name: meta.name,
    label_vi: det.label_vi || meta.label,
    group: groupMeta.id,
    group_vi: det.group_vi || groupMeta.label,
    confidence: Number(det.confidence ?? 0),
    bbox: Array.isArray(det.bbox) ? det.bbox.map(Number) : [0, 0, 0, 0],
    color: meta.color,
  };
}

export function normalizeRecord(raw) {
  const detections = Array.isArray(raw.detections)
    ? raw.detections.map(normalizeDetection)
    : [];
  return {
    id: raw.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: raw.timestamp || new Date().toISOString(),
    source: raw.source || 'image',
    filename: raw.filename || 'khong_ten',
    image_width: Number(raw.image_width || 960),
    image_height: Number(raw.image_height || 640),
    inference_ms: Number(raw.inference_ms || 0),
    detections,
  };
}

/**
 * Tính toán thống kê cho 4 nhóm rác, 8 loại rác và các chỉ số KPI
 */
export function computeStats(records = []) {
  const groupCounts = Object.fromEntries(WASTE_GROUPS.map((g) => [g.id, 0]));
  const classCounts = Object.fromEntries(WASTE_CLASSES.map((c) => [c.name, 0]));

  let totalDetections = 0;
  let confidenceSum = 0;

  for (const record of records) {
    const dets = record?.detections || [];
    for (const det of dets) {
      const norm = normalizeDetection(det);
      totalDetections += 1;
      confidenceSum += norm.confidence;
      groupCounts[norm.group] = (groupCounts[norm.group] || 0) + 1;
      classCounts[norm.class_name] = (classCounts[norm.class_name] || 0) + 1;
    }
  }

  const groups = WASTE_GROUPS.map((g) => {
    const count = groupCounts[g.id] || 0;
    return {
      ...g,
      count,
      percentage: totalDetections > 0 ? (count / totalDetections) * 100 : 0,
    };
  });

  const classes = WASTE_CLASSES.map((c) => {
    const count = classCounts[c.name] || 0;
    const groupMeta = getGroupMeta(c.group);
    return {
      ...c,
      groupLabel: groupMeta.label,
      groupSoftBg: groupMeta.softBg,
      groupTextColor: groupMeta.textColor,
      count,
      percentage: totalDetections > 0 ? (count / totalDetections) * 100 : 0,
    };
  }).sort((a, b) => b.count - a.count || a.id - b.id);

  const topGroup = [...groups].sort((a, b) => b.count - a.count)[0];
  const avgConfidence =
    totalDetections > 0 ? (confidenceSum / totalDetections) * 100 : 0;

  return {
    totalRecords: records.length,
    totalDetections,
    avgConfidence,
    topGroup: totalDetections > 0 ? topGroup : null,
    groups,
    classes,
  };
}

/**
 * Tạo ảnh mẫu tổng hợp trên Canvas để người dùng thử nhận diện ngay mà không cần tìm ảnh ngoài
 */
export function createDemoSampleImageDataUrl() {
  const width = 960;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Nền bàn phân loại rác
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#e8efe9');
  grad.addColorStop(1, '#d3e0d7');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Lưới nền nhẹ
  ctx.strokeStyle = 'rgba(17, 34, 27, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 40; x < width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 40; y < height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 1. Chai nhựa (plastic) ở [95, 130, 265, 430]
  ctx.fillStyle = '#bae6fd';
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(145, 135, 70, 35, 6);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(105, 175, 150, 245, 22);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(105, 260, 150, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CHAI NHỰA', 180, 292);

  // 2. Thùng giấy carton (paper) ở [310, 110, 555, 340]
  ctx.fillStyle = '#e7c697';
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(320, 120, 225, 210, 10);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(320, 190);
  ctx.lineTo(545, 190);
  ctx.stroke();
  ctx.fillStyle = '#78350f';
  ctx.fillText('GIẤY CARTON', 432, 255);

  // 3. Lon kim loại (metal) ở [615, 155, 765, 365]
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(625, 165, 130, 190, 16);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#6366f1';
  ctx.fillRect(625, 225, 130, 55);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('LON NHÔM', 690, 258);

  // 4. Rác hữu cơ (organic) ở [335, 385, 585, 565]
  ctx.fillStyle = '#bbf7d0';
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(460, 475, 115, 78, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#065f46';
  ctx.fillText('RÁC HỮU CƠ', 460, 480);

  // 5. Pin cũ (battery) ở [640, 415, 845, 555]
  ctx.fillStyle = '#fecaca';
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(650, 425, 185, 120, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(650, 425, 62, 120);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PIN', 681, 492);
  ctx.fillStyle = '#991b1b';
  ctx.fillText('9V / ĐIỆN TỬ', 775, 492);

  return canvas.toDataURL('image/png');
}

function buildSeedDemoRecords() {
  const now = Date.now();
  const rawRecords = [
    {
      id: 'demo_1',
      timestamp: new Date(now - 1000 * 60 * 18).toISOString(),
      source: 'image',
      filename: 'ban_phan_loai_mau_01.jpg',
      image_width: 960,
      image_height: 640,
      inference_ms: 21,
      detections: [
        { class_name: 'pet_bottle', confidence: 0.94, bbox: [95, 130, 265, 430] },
        { class_name: 'paper_cardboard', confidence: 0.91, bbox: [310, 110, 555, 340] },
        { class_name: 'aluminum_can', confidence: 0.89, bbox: [615, 155, 765, 365] },
        { class_name: 'food_organic', confidence: 0.86, bbox: [335, 385, 585, 565] },
        { class_name: 'battery_ewaste', confidence: 0.92, bbox: [640, 415, 845, 555] },
      ],
    },
    {
      id: 'demo_2',
      timestamp: new Date(now - 1000 * 60 * 42).toISOString(),
      source: 'webcam',
      filename: 'webcam_truc_tiep_01.jpg',
      image_width: 1280,
      image_height: 720,
      inference_ms: 17,
      detections: [
        { class_name: 'glass', confidence: 0.9, bbox: [240, 160, 480, 540] },
        { class_name: 'pet_bottle', confidence: 0.88, bbox: [620, 210, 860, 560] },
      ],
    },
    {
      id: 'demo_3',
      timestamp: new Date(now - 1000 * 60 * 95).toISOString(),
      source: 'video',
      filename: 'bang_chuyen_rac_khu_A.mp4',
      image_width: 1280,
      image_height: 720,
      inference_ms: 26,
      detections: [
        { class_name: 'food_organic', confidence: 0.91, bbox: [150, 220, 410, 500] },
        { class_name: 'food_organic', confidence: 0.84, bbox: [460, 240, 690, 520] },
        { class_name: 'other_residual', confidence: 0.78, bbox: [770, 200, 1020, 490] },
        { class_name: 'plastic_cup_bag', confidence: 0.93, bbox: [980, 320, 1180, 610] },
      ],
    },
    {
      id: 'demo_4',
      timestamp: new Date(now - 1000 * 60 * 180).toISOString(),
      source: 'image',
      filename: 'rac_dien_tu_va_ly_nhua.png',
      image_width: 800,
      image_height: 600,
      inference_ms: 19,
      detections: [
        { class_name: 'plastic_cup_bag', confidence: 0.95, bbox: [120, 140, 390, 430] },
        { class_name: 'battery_ewaste', confidence: 0.87, bbox: [460, 210, 680, 440] },
      ],
    },
    {
      id: 'demo_5',
      timestamp: new Date(now - 1000 * 60 * 320).toISOString(),
      source: 'image',
      filename: 'hop_giay_va_lon_nuoc.jpg',
      image_width: 960,
      image_height: 640,
      inference_ms: 18,
      detections: [
        { class_name: 'paper_cardboard', confidence: 0.92, bbox: [110, 140, 450, 480] },
        { class_name: 'aluminum_can', confidence: 0.88, bbox: [520, 190, 740, 470] },
        { class_name: 'other_residual', confidence: 0.74, bbox: [760, 320, 900, 520] },
      ],
    },
  ];
  return rawRecords.map(normalizeRecord);
}

function readDemoHistory() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) {
      const seeded = buildSeedDemoRecords();
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeRecord) : [];
  } catch {
    return buildSeedDemoRecords();
  }
}

function writeDemoHistory(records) {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

/**
 * Kiểm tra trạng thái kết nối FastAPI Backend
 */
export async function checkBackendHealth() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${API_BASE_URL}/api/health`, {
      signal: controller.signal,
    });
    if (!res.ok) return { online: false };
    const data = await res.json().catch(() => ({}));
    return {
      online: true,
      model: data.model || 'YOLO26s (best.pt)',
    };
  } catch {
    return { online: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sinh kết quả nhận diện giả lập phù hợp kích thước ảnh/video và ngưỡng tin cậy
 */
function generateMockDetections(width, height, conf = 0.45, filename = '') {
  const w = width || 960;
  const h = height || 640;

  // Nếu là ảnh mẫu tổng hợp từ app -> trả về tọa độ khớp chính xác các vật thể đã vẽ
  if (filename === 'anh_mau_phan_loai.png') {
    const preset = [
      { class_name: 'pet_bottle', confidence: 0.94, bbox: [95, 130, 265, 430] },
      { class_name: 'paper_cardboard', confidence: 0.91, bbox: [310, 110, 555, 340] },
      { class_name: 'aluminum_can', confidence: 0.89, bbox: [615, 155, 765, 365] },
      { class_name: 'food_organic', confidence: 0.86, bbox: [335, 385, 585, 565] },
      { class_name: 'battery_ewaste', confidence: 0.92, bbox: [640, 415, 845, 555] },
    ];
    return preset
      .filter((d) => d.confidence >= conf)
      .map(normalizeDetection);
  }

  const templates = [
    { class_name: 'pet_bottle', confidence: 0.93, rel: [0.1, 0.18, 0.34, 0.72] },
    { class_name: 'paper_cardboard', confidence: 0.88, rel: [0.38, 0.14, 0.64, 0.56] },
    { class_name: 'food_organic', confidence: 0.84, rel: [0.42, 0.58, 0.7, 0.9] },
    { class_name: 'aluminum_can', confidence: 0.9, rel: [0.68, 0.2, 0.88, 0.62] },
    { class_name: 'battery_ewaste', confidence: 0.81, rel: [0.16, 0.65, 0.36, 0.91] },
    { class_name: 'glass', confidence: 0.76, rel: [0.72, 0.6, 0.92, 0.9] },
    { class_name: 'plastic_cup_bag', confidence: 0.68, rel: [0.25, 0.25, 0.5, 0.55] },
    { class_name: 'other_residual', confidence: 0.62, rel: [0.55, 0.3, 0.78, 0.64] },
  ];

  // Chọn 3-5 đối tượng dựa theo tên file để kết quả tự nhiên
  const seed = filename.length % 3;
  const selected = templates.slice(seed, seed + 4);

  return selected
    .filter((item) => item.confidence >= conf)
    .map((item) =>
      normalizeDetection({
        class_name: item.class_name,
        confidence: item.confidence,
        bbox: [
          Math.round(item.rel[0] * w),
          Math.round(item.rel[1] * h),
          Math.round(item.rel[2] * w),
          Math.round(item.rel[3] * h),
        ],
      })
    );
}

/**
 * Nhận diện ảnh tĩnh
 */
export async function detectImage(
  file,
  { conf = 0.45, iou = 0.5, demoMode = false, width = 960, height = 640 } = {}
) {
  if (demoMode) {
    await new Promise((r) => setTimeout(r, 450));
    const detections = generateMockDetections(
      width,
      height,
      conf,
      file?.name || 'image.jpg'
    );
    const record = normalizeRecord({
      source: 'image',
      filename: file?.name || 'anh_tai_len.jpg',
      image_width: width,
      image_height: height,
      inference_ms: 19,
      detections,
    });
    const history = [record, ...readDemoHistory()];
    writeDemoHistory(history);
    return record;
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('conf', String(conf));
  formData.append('iou', String(iou));

  const res = await fetch(`${API_BASE_URL}/api/detect/image`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      errText || `Lỗi máy chủ (${res.status}) khi nhận diện ảnh.`
    );
  }

  const data = await res.json();
  return normalizeRecord({
    ...data,
    source: 'image',
    filename: data.filename || file?.name || 'anh_tai_len.jpg',
  });
}

/**
 * So sánh song song YOLO26s vs YOLOv8s trên cùng một ảnh
 */
export async function compareImageModels(
  file,
  { conf = 0.45, iou = 0.5, demoMode = false, width = 960, height = 640 } = {}
) {
  if (demoMode) {
    await new Promise((r) => setTimeout(r, 450));
    const det26 = generateMockDetections(width, height, conf, file?.name || 'image.jpg');
    const det8 = det26.map((d, i) => ({
      ...d,
      confidence: Math.max(0.1, Number((d.confidence - (i % 2 === 0 ? 0.03 : -0.01)).toFixed(3))),
    }));
    const avg = (list) =>
      list.length
        ? Number(((list.reduce((s, d) => s + d.confidence, 0) / list.length) * 100).toFixed(2))
        : 0;
    return {
      filename: file?.name || 'anh_so_sanh.jpg',
      image_width: width,
      image_height: height,
      yolo26s: {
        id: 'yolo26s',
        label: 'YOLO26s',
        size_mb: 19.36,
        inference_ms: 21,
        avg_confidence: avg(det26),
        detections: det26,
      },
      yolov8s: {
        id: 'yolov8s',
        label: 'YOLOv8s',
        size_mb: 21.47,
        inference_ms: 28,
        avg_confidence: avg(det8),
        detections: det8,
      },
    };
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('conf', String(conf));
  formData.append('iou', String(iou));

  const res = await fetch(`${API_BASE_URL}/api/compare/image`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Lỗi máy chủ (${res.status}) khi so sánh 2 mô hình.`);
  }

  const data = await res.json();
  return {
    filename: data.filename || file?.name || 'compare_image.jpg',
    image_width: Number(data.image_width || width),
    image_height: Number(data.image_height || height),
    yolo26s: {
      ...data.yolo26s,
      detections: (data.yolo26s?.detections || []).map(normalizeDetection),
    },
    yolov8s: {
      ...data.yolov8s,
      detections: (data.yolov8s?.detections || []).map(normalizeDetection),
    },
  };
}

/**
 * Phân tích video tải lên
 */
export async function detectVideo(
  file,
  {
    conf = 0.45,
    iou = 0.5,
    demoMode = false,
    width = 1280,
    height = 720,
    onProgress,
  } = {}
) {
  if (demoMode) {
    for (const p of [25, 55, 85, 100]) {
      if (typeof onProgress === 'function') onProgress(p);
      await new Promise((r) => setTimeout(r, 260));
    }
    const detections = generateMockDetections(
      width,
      height,
      conf,
      file?.name || 'video.mp4'
    );
    const record = normalizeRecord({
      source: 'video',
      filename: file?.name || 'video_phan_tich.mp4',
      image_width: width,
      image_height: height,
      inference_ms: 24,
      detections,
    });
    const history = [record, ...readDemoHistory()];
    writeDemoHistory(history);
    return record;
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('conf', String(conf));
  formData.append('iou', String(iou));

  const res = await fetch(`${API_BASE_URL}/api/detect/video`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      errText || `Lỗi máy chủ (${res.status}) khi xử lý video.`
    );
  }

  const data = await res.json();
  return normalizeRecord({
    ...data,
    source: 'video',
    filename: data.filename || file?.name || 'video_tai_len.mp4',
  });
}

/**
 * Lưu một khung hình chụp từ Webcam hoặc Video vào lịch sử
 */
export async function saveDetectionSnapshot(record, { demoMode = false } = {}) {
  const normalized = normalizeRecord(record);
  if (demoMode) {
    const history = [normalized, ...readDemoHistory()];
    writeDemoHistory(history);
    return normalized;
  }

  const res = await fetch(`${API_BASE_URL}/api/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(normalized),
  });

  if (!res.ok) {
    throw new Error('Không thể lưu kết quả vào lịch sử máy chủ.');
  }

  const data = await res.json().catch(() => normalized);
  return normalizeRecord(data);
}

/**
 * Lấy danh sách lịch sử nhận diện
 */
export async function fetchHistory({ demoMode = false } = {}) {
  if (demoMode) {
    return readDemoHistory();
  }

  const res = await fetch(`${API_BASE_URL}/api/history`);
  if (!res.ok) {
    throw new Error(`Không thể tải lịch sử (${res.status}).`);
  }
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.items || [];
  return list.map(normalizeRecord);
}

/**
 * Xóa một bản ghi lịch sử
 */
export async function deleteHistoryItem(id, { demoMode = false } = {}) {
  if (demoMode) {
    const next = readDemoHistory().filter((item) => item.id !== id);
    writeDemoHistory(next);
    return next;
  }

  const res = await fetch(`${API_BASE_URL}/api/history/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Không thể xóa bản ghi lịch sử.');
  }
  return fetchHistory({ demoMode: false });
}

/**
 * Xóa toàn bộ lịch sử
 */
export async function clearHistory({ demoMode = false } = {}) {
  if (demoMode) {
    writeDemoHistory([]);
    return [];
  }

  const res = await fetch(`${API_BASE_URL}/api/history`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error('Không thể xóa toàn bộ lịch sử.');
  }
  return [];
}

/**
 * Xuất lịch sử ra file CSV (hỗ trợ UTF-8 BOM để mở tiếng Việt chuẩn trên Excel)
 */
export async function exportHistoryCsv({ demoMode = false, records = [] } = {}) {
  if (!demoMode) {
    const url = `${API_BASE_URL}/api/history/export`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error('Không thể tải tệp CSV từ máy chủ.');
    }
    const blob = await res.blob();
    triggerFileDownload(
      blob,
      `lich_su_nhan_dien_rac_${formatFileDate(new Date())}.csv`
    );
    return;
  }

  const headers = [
    'ID',
    'Thời gian',
    'Nguồn',
    'Tên tệp',
    'Số vật thể',
    'Chi tiết loại rác',
    'Nhóm rác',
    'Độ tin cậy TB (%)',
    'Thời gian xử lý (ms)',
  ];

  const sourceLabels = {
    image: 'Tải ảnh',
    webcam: 'Webcam',
    video: 'Video',
  };

  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = records.map((rec) => {
    const dets = rec.detections || [];
    const avgConf =
      dets.length > 0
        ? (
            (dets.reduce((sum, d) => sum + d.confidence, 0) / dets.length) *
            100
          ).toFixed(1)
        : '0.0';
    const classList = dets
      .map((d) => `${d.label_vi} (${Math.round(d.confidence * 100)}%)`)
      .join('; ');
    const groupList = [...new Set(dets.map((d) => d.group_vi))].join('; ');

    return [
      rec.id,
      new Date(rec.timestamp).toLocaleString('vi-VN'),
      sourceLabels[rec.source] || rec.source,
      rec.filename,
      dets.length,
      classList || 'Không phát hiện',
      groupList || '-',
      avgConf,
      rec.inference_ms || 0,
    ]
      .map(escapeCsv)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerFileDownload(
    blob,
    `lich_su_nhan_dien_rac_${formatFileDate(new Date())}.csv`
  );
}

function triggerFileDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatFileDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
}

/**
 * Quản lý kết nối WebSocket nhận diện Real-time (Webcam / Video stream)
 */
export class RealtimeDetectionSocket {
  constructor({
    demoMode = false,
    conf = 0.45,
    iou = 0.5,
    onResult,
    onStatusChange,
    onError,
  } = {}) {
    this.demoMode = demoMode;
    this.conf = conf;
    this.iou = iou;
    this.onResult = onResult;
    this.onStatusChange = onStatusChange;
    this.onError = onError;
    this.ws = null;
    this.inFlight = false;
    this.closed = false;
    this.frameStep = 0;
  }

  updateThresholds({ conf, iou }) {
    if (typeof conf === 'number') this.conf = conf;
    if (typeof iou === 'number') this.iou = iou;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({ type: 'config', conf: this.conf, iou: this.iou })
      );
    }
  }

  connect() {
    this.closed = false;
    if (this.demoMode) {
      this.onStatusChange?.('connected');
      return;
    }

    this.onStatusChange?.('connecting');
    const url = `${WS_BASE_URL}/ws/detect?conf=${this.conf}&iou=${this.iou}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.closed) {
        ws.close();
        return;
      }
      this.inFlight = false;
      this.onStatusChange?.('connected');
    };

    ws.onmessage = (event) => {
      this.inFlight = false;
      try {
        const data = JSON.parse(event.data);
        const detections = Array.isArray(data.detections)
          ? data.detections.map(normalizeDetection)
          : [];
        this.onResult?.({
          detections,
          inference_ms: Number(data.inference_ms || 0),
          image_width: Number(data.image_width || 0),
          image_height: Number(data.image_height || 0),
        });
      } catch {
        // Bỏ qua gói tin không hợp lệ
      }
    };

    ws.onerror = () => {
      this.inFlight = false;
      this.onStatusChange?.('error');
      this.onError?.('Mất kết nối WebSocket tới máy chủ nhận diện.');
    };

    ws.onclose = () => {
      this.inFlight = false;
      if (!this.closed) {
        this.onStatusChange?.('disconnected');
      }
    };
  }

  sendFrame(base64Jpeg, width, height) {
    if (this.closed || this.inFlight) return false;

    if (this.demoMode) {
      this.inFlight = true;
      this.frameStep += 1;
      const t = this.frameStep * 0.14;
      setTimeout(() => {
        this.inFlight = false;
        if (this.closed) return;
        const dx1 = Math.sin(t) * width * 0.04;
        const dy1 = Math.cos(t * 0.8) * height * 0.03;
        const dx2 = Math.cos(t * 1.1) * width * 0.035;

        const candidates = [
          {
            class_name: 'pet_bottle',
            confidence: 0.91 + Math.sin(t) * 0.03,
            bbox: [
              width * 0.16 + dx1,
              height * 0.2 + dy1,
              width * 0.42 + dx1,
              height * 0.78 + dy1,
            ],
          },
          {
            class_name: 'aluminum_can',
            confidence: 0.86 + Math.cos(t) * 0.04,
            bbox: [
              width * 0.54 + dx2,
              height * 0.28 - dy1,
              width * 0.82 + dx2,
              height * 0.74 - dy1,
            ],
          },
          {
            class_name: 'food_organic',
            confidence: 0.74 + Math.sin(t * 0.7) * 0.05,
            bbox: [
              width * 0.34 - dx2 * 0.5,
              height * 0.52 + dy1,
              width * 0.58 - dx2 * 0.5,
              height * 0.88 + dy1,
            ],
          },
        ];

        const detections = candidates
          .filter((d) => d.confidence >= this.conf)
          .map((d) =>
            normalizeDetection({
              ...d,
              confidence: Math.min(0.99, Math.max(0.1, d.confidence)),
              bbox: d.bbox.map((v) => Math.round(v)),
            })
          );

        this.onResult?.({
          detections,
          inference_ms: 16 + Math.round(Math.abs(Math.sin(t)) * 7),
          image_width: width,
          image_height: height,
        });
      }, 95);
      return true;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.inFlight = true;
    this.ws.send(
      JSON.stringify({
        image: base64Jpeg,
        conf: this.conf,
        iou: this.iou,
        width,
        height,
      })
    );
    return true;
  }

  close() {
    this.closed = true;
    this.inFlight = false;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.onStatusChange?.('disconnected');
  }
}
