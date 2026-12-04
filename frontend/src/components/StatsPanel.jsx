import { useMemo, useState } from 'react';
import { BarChartIcon, LayersIcon } from './Icons';
import { computeStats } from '../services/api';

const RADIUS = 54;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export default function StatsPanel({ history = [] }) {
  const [activeGroupId, setActiveGroupId] = useState(null);

  const stats = useMemo(() => computeStats(history), [history]);

  const donutSegments = useMemo(() => {
    if (stats.totalDetections === 0) return [];
    let accumulatedRatio = 0;
    return stats.groups
      .filter((g) => g.count > 0)
      .map((g) => {
        const ratio = g.count / stats.totalDetections;
        const dashLength = ratio * CIRCUMFERENCE;
        const dashOffset = -accumulatedRatio * CIRCUMFERENCE;
        accumulatedRatio += ratio;
        return {
          ...g,
          dashLength,
          dashOffset,
        };
      });
  }, [stats]);

  const activeGroup = useMemo(() => {
    if (!activeGroupId) return null;
    return stats.groups.find((g) => g.id === activeGroupId) || null;
  }, [activeGroupId, stats.groups]);

  if (stats.totalDetections === 0) {
    return (
      <section className="panel-card">
        <div className="panel-body">
          <div className="empty-hint">Chưa có dữ liệu thống kê</div>
        </div>
      </section>
    );
  }

  return (
    <section className="charts-grid" aria-label="Biểu đồ phân loại">
      {/* Left: 4 Waste Groups Donut */}
      <div className="panel-card">
        <div className="panel-head">
          <h2 className="panel-title">
            <BarChartIcon size={15} />
            4 Nhóm rác
          </h2>
          <span className="panel-meta">{stats.totalDetections} vật thể</span>
        </div>

        <div className="panel-body">
          <div className="donut-layout">
            <div className="donut-wrapper">
              <svg
                width="152"
                height="152"
                viewBox="0 0 140 140"
                role="img"
                aria-label={`Biểu đồ 4 nhóm rác: ${stats.totalDetections} vật thể`}
              >
                <circle
                  cx="70"
                  cy="70"
                  r={RADIUS}
                  fill="none"
                  stroke="var(--chart-track)"
                  strokeWidth="16"
                />
                <g transform="rotate(-90 70 70)">
                  {donutSegments.map((seg) => {
                    const isHovered = activeGroupId === seg.id;
                    return (
                      <circle
                        key={seg.id}
                        cx="70"
                        cy="70"
                        r={RADIUS}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth={isHovered ? 20 : 16}
                        strokeDasharray={`${seg.dashLength} ${CIRCUMFERENCE}`}
                        strokeDashoffset={seg.dashOffset}
                        style={{
                          cursor: 'pointer',
                          transition: 'stroke-width 0.14s ease, opacity 0.14s ease',
                          opacity: activeGroupId && !isHovered ? 0.35 : 1,
                        }}
                        onMouseEnter={() => setActiveGroupId(seg.id)}
                        onMouseLeave={() => setActiveGroupId(null)}
                      />
                    );
                  })}
                </g>
              </svg>

              <div className="donut-center">
                <span className="donut-center-value">
                  {activeGroup
                    ? `${activeGroup.percentage.toFixed(0)}%`
                    : stats.totalDetections}
                </span>
                <span className="donut-center-label">
                  {activeGroup ? activeGroup.label : 'Tổng'}
                </span>
              </div>
            </div>

            <div className="group-legend">
              {stats.groups.map((g) => {
                const isActive = activeGroupId === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={isActive}
                    className={`legend-item ${isActive ? 'active' : ''}`}
                    onMouseEnter={() => setActiveGroupId(g.id)}
                    onMouseLeave={() => setActiveGroupId(null)}
                    onFocus={() => setActiveGroupId(g.id)}
                    onBlur={() => setActiveGroupId(null)}
                    onClick={() =>
                      setActiveGroupId((prev) => (prev === g.id ? null : g.id))
                    }
                  >
                    <span className="legend-left">
                      <span
                        className="legend-dot"
                        style={{ backgroundColor: g.color }}
                        aria-hidden="true"
                      />
                      <span>{g.label}</span>
                    </span>
                    <span className="legend-right">
                      {g.count} ({g.percentage.toFixed(1)}%)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Right: 8 Classes Distribution */}
      <div className="panel-card">
        <div className="panel-head">
          <h2 className="panel-title">
            <LayersIcon size={15} />
            8 Loại rác
          </h2>
        </div>

        <div className="panel-body">
          <div className="class-bars-grid">
            {stats.classes.map((item) => (
              <div key={item.name} className="class-bar-row">
                <div className="class-bar-meta">
                  <span className="class-bar-name">
                    <span
                      className="legend-dot"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  <span className="class-bar-count">
                    {item.count} ({item.percentage.toFixed(0)}%)
                  </span>
                </div>

                <div className="bar-track" aria-hidden="true">
                  <div
                    className="bar-fill"
                    style={{
                      width: `${Math.max(
                        item.count > 0 ? 4 : 0,
                        item.percentage
                      )}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
