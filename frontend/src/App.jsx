import { useCallback, useEffect, useMemo, useState } from 'react';
import DetectionCanvas from './components/DetectionCanvas';
import HistoryTable from './components/HistoryTable';
import ModelCompare from './components/ModelCompare';
import {
  ActivityIcon,
  AlertTriangleIcon,
  BarChartIcon,
  CheckCircleIcon,
  CloseIcon,
  CompareIcon,
  CubeIcon,
  MoonIcon,
  RecycleLogoIcon,
  ScanFrameIcon,
  SunIcon,
} from './components/Icons';
import StatsPanel from './components/StatsPanel';
import {
  checkBackendHealth,
  clearHistory,
  computeStats,
  deleteHistoryItem,
  exportHistoryCsv,
  fetchHistory,
} from './services/api';

const THEME_STORAGE_KEY = 'waste_vision_theme';

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
}

export default function App() {
  const [theme, setTheme] = useState(getInitialTheme);
  const [activeTab, setActiveTab] = useState('detect'); // 'detect' | 'analytics'

  const [backendOnline, setBackendOnline] = useState(false);
  const [modelName, setModelName] = useState('YOLO26s');
  const [demoMode, setDemoMode] = useState(true);
  const [checkingHealth, setCheckingHealth] = useState(true);

  const [history, setHistory] = useState([]);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage restriction
    }
  }, [theme]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const addToast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const loadHistory = useCallback(
    async (useDemo) => {
      try {
        const list = await fetchHistory({ demoMode: useDemo });
        setHistory(list);
      } catch (err) {
        addToast(err.message || 'Không thể tải lịch sử.', 'error');
      }
    },
    [addToast]
  );

  const probeBackend = useCallback(async () => {
    setCheckingHealth(true);
    const status = await checkBackendHealth();
    setBackendOnline(status.online);
    if (status.model) {
      setModelName(status.model.replace(/\s*\(.*\)/, ''));
    }
    const nextDemo = !status.online;
    setDemoMode(nextDemo);
    await loadHistory(nextDemo);
    setCheckingHealth(false);
  }, [loadHistory]);

  useEffect(() => {
    probeBackend();
  }, [probeBackend]);

  const handleToggleMode = async () => {
    if (demoMode) {
      setCheckingHealth(true);
      const status = await checkBackendHealth();
      setCheckingHealth(false);
      if (!status.online) {
        addToast('Không tìm thấy Backend ở cổng 8000.', 'error');
        return;
      }
      setBackendOnline(true);
      if (status.model) {
        setModelName(status.model.replace(/\s*\(.*\)/, ''));
      }
      setDemoMode(false);
      await loadHistory(false);
      addToast('Đã kết nối Backend YOLO26s.', 'success');
    } else {
      setDemoMode(true);
      await loadHistory(true);
      addToast('Đã chuyển sang chế độ Demo.', 'success');
    }
  };

  const handleDetectionComplete = useCallback(
    (record, shouldAddToHistory = true) => {
      if (shouldAddToHistory) {
        setHistory((prev) => [record, ...prev]);
      }
    },
    []
  );

  const handleDeleteRecord = async (id) => {
    try {
      const next = await deleteHistoryItem(id, { demoMode });
      setHistory(next);
      addToast('Đã xóa bản ghi.', 'success');
    } catch (err) {
      addToast(err.message || 'Không thể xóa bản ghi.', 'error');
    }
  };

  const handleClearAll = async () => {
    try {
      const next = await clearHistory({ demoMode });
      setHistory(next);
      addToast('Đã xóa toàn bộ lịch sử.', 'success');
    } catch (err) {
      addToast(err.message || 'Không thể xóa lịch sử.', 'error');
    }
  };

  const handleExportCsv = async (filteredRecords) => {
    try {
      await exportHistoryCsv({ demoMode, records: filteredRecords });
      addToast('Đã xuất tệp CSV.', 'success');
    } catch (err) {
      addToast(err.message || 'Lỗi xuất CSV.', 'error');
    }
  };

  const kpi = useMemo(() => computeStats(history), [history]);

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link">
        Chuyển đến nội dung chính
      </a>

      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <RecycleLogoIcon size={18} />
            </div>
            <h1 className="brand-name">WasteVision</h1>
            <span className="model-tag">{modelName}</span>
          </div>

          <nav className="primary-nav" aria-label="Điều hướng chính">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'detect' ? 'active' : ''}`}
              aria-current={activeTab === 'detect' ? 'page' : undefined}
              onClick={() => setActiveTab('detect')}
            >
              <ScanFrameIcon size={15} />
              <span>Nhận diện</span>
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'compare' ? 'active' : ''}`}
              aria-current={activeTab === 'compare' ? 'page' : undefined}
              onClick={() => setActiveTab('compare')}
            >
              <CompareIcon size={15} />
              <span>So sánh</span>
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'analytics' ? 'active' : ''}`}
              aria-current={activeTab === 'analytics' ? 'page' : undefined}
              onClick={() => setActiveTab('analytics')}
            >
              <BarChartIcon size={15} />
              <span>Thống kê & Lịch sử</span>
              <span className="nav-badge">{history.length}</span>
            </button>
          </nav>

          <div className="topbar-right">
            <button
              type="button"
              className={`conn-btn ${demoMode ? 'demo' : 'online'}`}
              onClick={handleToggleMode}
              disabled={checkingHealth}
              title={
                demoMode
                  ? 'Đang ở chế độ Demo — Nhấn để kết nối Backend'
                  : 'Đang nối Backend trực tiếp — Nhấn để chuyển Demo'
              }
            >
              <span className="status-dot" aria-hidden="true" />
              <span>
                {checkingHealth
                  ? 'Kiểm tra...'
                  : demoMode
                    ? backendOnline
                      ? 'Demo'
                      : 'Demo'
                    : 'Live'}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={
                theme === 'dark'
                  ? 'Chuyển sang giao diện sáng'
                  : 'Chuyển sang giao diện tối'
              }
              title={theme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
            >
              {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" className="main-container">
        {activeTab === 'detect' ? (
          <DetectionCanvas
            demoMode={demoMode}
            onDetectionComplete={handleDetectionComplete}
            onNotify={addToast}
          />
        ) : activeTab === 'compare' ? (
          <ModelCompare demoMode={demoMode} onNotify={addToast} />
        ) : (
          <div className="analytics-view">
            {/* Compact 4-Metric Strip */}
            <section className="metrics-strip" aria-label="Tổng quan">
              <div className="metric-box">
                <div>
                  <div className="metric-label">Vật thể</div>
                  <div className="metric-val">{kpi.totalDetections}</div>
                </div>
                <div className="metric-icon">
                  <CubeIcon size={18} />
                </div>
              </div>

              <div className="metric-box">
                <div>
                  <div className="metric-label">Lượt quét</div>
                  <div className="metric-val">{kpi.totalRecords}</div>
                </div>
                <div className="metric-icon">
                  <ScanFrameIcon size={18} />
                </div>
              </div>

              <div className="metric-box">
                <div>
                  <div className="metric-label">Nhóm chính</div>
                  <div className="metric-val text">
                    {kpi.topGroup ? kpi.topGroup.label : '—'}
                  </div>
                </div>
                <div className="metric-icon">
                  <BarChartIcon size={18} />
                </div>
              </div>

              <div className="metric-box">
                <div>
                  <div className="metric-label">Tin cậy TB</div>
                  <div className="metric-val">
                    {kpi.avgConfidence.toFixed(1)}%
                  </div>
                </div>
                <div className="metric-icon">
                  <ActivityIcon size={18} />
                </div>
              </div>
            </section>

            <StatsPanel history={history} />

            <HistoryTable
              records={history}
              onDeleteRecord={handleDeleteRecord}
              onClearAll={handleClearAll}
              onExportCsv={handleExportCsv}
            />
          </div>
        )}
      </main>

      {toasts.length > 0 && (
        <div className="toast-container" aria-live="polite" aria-atomic="false">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast-item ${toast.type}`} role="status">
              <div className="toast-body">
                <span className="toast-icon">
                  {toast.type === 'error' ? (
                    <AlertTriangleIcon size={16} />
                  ) : (
                    <CheckCircleIcon size={16} />
                  )}
                </span>
                <span>{toast.message}</span>
              </div>
              <button
                type="button"
                className="toast-close"
                onClick={() => dismissToast(toast.id)}
                aria-label="Đóng thông báo"
              >
                <CloseIcon size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
