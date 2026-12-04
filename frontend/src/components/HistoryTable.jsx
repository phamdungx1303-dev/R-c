import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  DownloadIcon,
  ImageIcon,
  SearchIcon,
  TrashIcon,
  VideoFilmIcon,
  WebcamIcon,
} from './Icons';
import { WASTE_GROUPS } from '../services/api';

const SOURCE_META = {
  image: { label: 'Ảnh', Icon: ImageIcon },
  webcam: { label: 'Webcam', Icon: WebcamIcon },
  video: { label: 'Video', Icon: VideoFilmIcon },
};

const PAGE_SIZE = 8;

function formatDateTime(isoString) {
  if (!isoString) return '-';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
  });
}

export default function HistoryTable({
  records = [],
  onDeleteRecord,
  onClearAll,
  onExportCsv,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (sourceFilter !== 'all' && rec.source !== sourceFilter) return false;
      const dets = rec.detections || [];
      if (
        groupFilter !== 'all' &&
        !dets.some((d) => d.group === groupFilter)
      ) {
        return false;
      }
      if (!q) return true;
      const filenameMatch = (rec.filename || '').toLowerCase().includes(q);
      const classMatch = dets.some(
        (d) =>
          (d.label_vi || '').toLowerCase().includes(q) ||
          (d.group_vi || '').toLowerCase().includes(q)
      );
      return filenameMatch || classMatch;
    });
  }, [records, searchQuery, sourceFilter, groupFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRecords.slice(start, start + PAGE_SIZE);
  }, [filteredRecords, safePage]);

  return (
    <section className="panel-card" aria-label="Lịch sử nhận diện">
      <div className="history-head">
        <div className="history-filters">
          <h2 className="panel-title" style={{ marginRight: 6 }}>
            Lịch sử <span className="panel-meta">({filteredRecords.length})</span>
          </h2>

          <div className="search-field">
            <span className="search-field-icon">
              <SearchIcon size={14} />
            </span>
            <input
              type="search"
              className="search-input"
              aria-label="Tìm kiếm lịch sử"
              placeholder="Tìm tên tệp, loại rác..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <select
            className="select-input"
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc nguồn"
          >
            <option value="all">Mọi nguồn</option>
            <option value="image">Ảnh</option>
            <option value="webcam">Webcam</option>
            <option value="video">Video</option>
          </select>

          <select
            className="select-input"
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc nhóm rác"
          >
            <option value="all">Mọi nhóm</option>
            {WASTE_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
        </div>

        <div className="action-group">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={records.length === 0}
            onClick={() => onExportCsv?.(filteredRecords)}
          >
            <DownloadIcon size={14} />
            Xuất CSV
          </button>

          {records.length > 0 &&
            (!confirmClear ? (
              <button
                type="button"
                className="btn btn-ghost-danger btn-sm"
                onClick={() => setConfirmClear(true)}
              >
                <TrashIcon size={14} />
                Xóa hết
              </button>
            ) : (
              <div className="action-group">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    setConfirmClear(false);
                    onClearAll?.();
                  }}
                >
                  Xác nhận
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setConfirmClear(false)}
                >
                  Hủy
                </button>
              </div>
            ))}
        </div>
      </div>

      {filteredRecords.length === 0 ? (
        <div className="panel-body">
          <div className="empty-hint">Không có bản ghi nào</div>
        </div>
      ) : (
        <>
          <div className="table-scroll">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Thời gian</th>
                  <th>Nguồn</th>
                  <th>Số lượng</th>
                  <th>Phân loại</th>
                  <th>Tin cậy / ms</th>
                  <th style={{ textAlign: 'right' }}>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {paginatedRows.map((rec) => {
                  const dets = rec.detections || [];
                  const avgConf =
                    dets.length > 0
                      ? Math.round(
                          (dets.reduce((s, d) => s + d.confidence, 0) /
                            dets.length) *
                            100
                        )
                      : 0;

                  const classSummary = Object.values(
                    dets.reduce((acc, d) => {
                      if (!acc[d.class_name]) {
                        acc[d.class_name] = {
                          label: d.label_vi,
                          color: d.color,
                          count: 0,
                        };
                      }
                      acc[d.class_name].count += 1;
                      return acc;
                    }, {})
                  );

                  const isExpanded = expandedId === rec.id;
                  const srcInfo = SOURCE_META[rec.source] || {
                    label: rec.source,
                    Icon: ImageIcon,
                  };
                  const SourceIcon = srcInfo.Icon;

                  return (
                    <Fragment key={rec.id}>
                      <tr>
                        <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: '0.75rem' }}>
                          {formatDateTime(rec.timestamp)}
                        </td>
                        <td>
                          <div className="source-cell">
                            <span className="source-badge">
                              <SourceIcon size={12} />
                              {srcInfo.label}
                            </span>
                            <span className="filename-text" title={rec.filename}>
                              {rec.filename}
                            </span>
                          </div>
                        </td>
                        <td className="mono">
                          <strong>{dets.length}</strong>
                        </td>
                        <td>
                          {classSummary.length === 0 ? (
                            <span style={{ color: 'var(--text-muted)' }}>—</span>
                          ) : (
                            <div className="mini-badges-wrap">
                              {classSummary.map((item) => (
                                <span
                                  key={item.label}
                                  className="mini-class-badge"
                                >
                                  <span
                                    className="chip-color-dot"
                                    style={{ backgroundColor: item.color }}
                                    aria-hidden="true"
                                  />
                                  {item.label} ×{item.count}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="mono" style={{ whiteSpace: 'nowrap', fontSize: '0.76rem' }}>
                          <strong>{avgConf}%</strong> · {rec.inference_ms || 0}ms
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div
                            className="action-group"
                            style={{ justifyContent: 'flex-end' }}
                          >
                            <button
                              type="button"
                              className="btn btn-sm btn-secondary"
                              aria-expanded={isExpanded}
                              aria-label={isExpanded ? 'Thu gọn' : 'Chi tiết'}
                              onClick={() =>
                                setExpandedId(isExpanded ? null : rec.id)
                              }
                            >
                              {isExpanded ? (
                                <ChevronUpIcon size={14} />
                              ) : (
                                <ChevronDownIcon size={14} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost-danger"
                              aria-label={`Xóa ${rec.filename}`}
                              onClick={() => onDeleteRecord?.(rec.id)}
                            >
                              <TrashIcon size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={6} className="expanded-detail-cell">
                            {dets.length === 0 ? (
                              <span style={{ color: 'var(--text-muted)' }}>
                                Không có đối tượng
                              </span>
                            ) : (
                              <div className="detail-objects-grid">
                                {dets.map((d, idx) => (
                                  <div
                                    key={`${rec.id}_det_${idx}`}
                                    className="detail-object-card"
                                  >
                                    <div className="detail-object-head">
                                      <span className="detail-object-label">
                                        <span
                                          className="chip-color-dot"
                                          style={{ backgroundColor: d.color }}
                                          aria-hidden="true"
                                        />
                                        <span>{d.label_vi}</span>
                                      </span>
                                      <span className="mono">
                                        {Math.round(d.confidence * 100)}%
                                      </span>
                                    </div>
                                    <div className="bbox-code">
                                      [{d.bbox.join(', ')}]
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="pagination-bar">
              <span className="mono">
                {safePage} / {totalPages}
              </span>
              <div className="action-group">
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={safePage <= 1}
                  aria-label="Trang trước"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeftIcon size={14} />
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={safePage >= totalPages}
                  aria-label="Trang sau"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <ChevronRightIcon size={14} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
