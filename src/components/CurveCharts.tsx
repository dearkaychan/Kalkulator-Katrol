import React, { useState } from 'react';
import { CalculatedStudentRow, CurveConfig, CurveAuditSummary } from '../lib/threeTierEngine';

interface TierMappingChartProps {
  rows: CalculatedStudentRow[];
  config: CurveConfig;
  summary: CurveAuditSummary;
}

export function TierMappingChart({ rows, config, summary }: TierMappingChartProps) {
  const [hovered, setHovered] = useState<CalculatedStudentRow | null>(null);

  const width = 560;
  const height = 300;
  const padLeft = 46;
  const padRight = 22;
  const padTop = 20;
  const padBottom = 38;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const toX = (val: number) => padLeft + (Math.max(0, Math.min(100, val)) / 100) * innerW;
  const toY = (val: number) => padTop + ((100 - Math.max(0, Math.min(100, val))) / 100) * innerH;

  const kkmX = toX(config.kkm);
  const yKkm = toY(config.kkm);
  const yRemMax = toY(config.plafonRemedial);
  const yL2Floor = toY(summary.lantaiL2);
  const yL2Ceil = toY(summary.atapL2);
  const yRapor = toY(summary.effectivePlafonRapor);

  const ticks = [0, 25, 50, 75, 100];

  const getDotColor = (tier: 1 | 2 | 3) => {
    if (tier === 1) return '#4338CA';
    if (tier === 2) return '#059669';
    return '#D97706';
  };

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-display text-sm font-semibold text-slate-900">
            Kurva Pemetaan 3 Lapisan (Nilai Awal vs Akhir)
          </h4>
          <p className="text-xs text-slate-500">
            Garis putus-putus menunjukkan batas y = x (nilai awal). Titik di atas garis berarti peningkatan skor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
            Lapisan 3 (Remedial)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" />
            Lapisan 2 (Lulus Murni)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-indigo-700 inline-block" />
            Lapisan 1 (Puncak)
          </span>
        </div>
      </div>

      <div className="relative bg-slate-50/60 border border-slate-200 rounded-lg p-2 sm:p-3">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto overflow-visible" role="img" aria-label="Grafik Pemetaan 3 Lapisan">
          {/* Shaded Tier Zones */}
          {/* Lapisan 3 Remedial band */}
          <rect
            x={padLeft}
            y={yRemMax}
            width={kkmX - padLeft}
            height={Math.max(2, yKkm - yRemMax)}
            fill="#FEF3C7"
            fillOpacity={0.75}
          />
          {/* Lapisan 2 Lulus Murni band */}
          <rect
            x={kkmX}
            y={yL2Ceil}
            width={toX(99) - kkmX}
            height={Math.max(2, yL2Floor - yL2Ceil)}
            fill="#D1FAE5"
            fillOpacity={0.65}
          />
          {/* Lapisan 1 Puncak marker line */}
          <line
            x1={padLeft}
            y1={yRapor}
            x2={toX(100)}
            y2={yRapor}
            stroke="#4338CA"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.55}
          />

          {/* Grid lines & axis ticks */}
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={padLeft}
                y1={toY(t)}
                x2={width - padRight}
                y2={toY(t)}
                stroke="#E2E8F0"
                strokeWidth={1}
              />
              <line
                x1={toX(t)}
                y1={padTop}
                x2={toX(t)}
                y2={height - padBottom}
                stroke="#E2E8F0"
                strokeWidth={1}
              />
              <text
                x={padLeft - 8}
                y={toY(t) + 3.5}
                textAnchor="end"
                className="fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {t}
              </text>
              <text
                x={toX(t)}
                y={height - padBottom + 15}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono tabular-nums"
              >
                {t}
              </text>
            </g>
          ))}

          {/* KKM vertical threshold */}
          <line
            x1={kkmX}
            y1={padTop}
            x2={kkmX}
            y2={height - padBottom}
            stroke="#64748B"
            strokeWidth={1.2}
            strokeDasharray="4 3"
          />
          <text
            x={kkmX + 4}
            y={padTop + 11}
            className="fill-slate-600 text-[10px] font-mono font-semibold"
          >
            KKM {config.kkm}
          </text>

          {/* Identity diagonal y = x */}
          <line
            x1={toX(0)}
            y1={toY(0)}
            x2={toX(100)}
            y2={toY(100)}
            stroke="#94A3B8"
            strokeWidth={1.2}
            strokeDasharray="4 4"
          />

          {/* Axis labels */}
          <text
            x={padLeft + innerW / 2}
            y={height - 4}
            textAnchor="middle"
            className="fill-slate-600 text-[10.5px] font-medium"
          >
            Nilai Awal Siswa
          </text>
          <text
            x={13}
            y={padTop + innerH / 2}
            textAnchor="middle"
            transform={`rotate(-90, 13, ${padTop + innerH / 2})`}
            className="fill-slate-600 text-[10.5px] font-medium"
          >
            Nilai Akhir
          </text>

          {/* Data Points */}
          {rows.map((row) => {
            const cx = toX(row.initialScore);
            const cy = toY(row.finalScore);
            const isHovered = hovered?.id === row.id;
            return (
              <circle
                key={row.id}
                cx={cx}
                cy={cy}
                r={isHovered ? 6 : 4.5}
                fill={getDotColor(row.tier)}
                stroke="#FFFFFF"
                strokeWidth={1.5}
                className="cursor-pointer transition-transform duration-150"
                onMouseEnter={() => setHovered(row)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => setHovered(row)}
              />
            );
          })}
        </svg>

        {hovered && (
          <div className="mt-2 px-3 py-2 bg-white border border-slate-200 rounded-md text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium text-slate-900">
              {hovered.studentName} <span className="text-slate-400">·</span>{' '}
              <span className="text-slate-600">{hovered.tierLabel}</span>
            </div>
            <div className="font-mono tabular-nums text-slate-800">
              Awal {hovered.initialScore} → Akhir <strong>{hovered.finalScore}</strong>{' '}
              <span className={hovered.diff >= 0 ? 'text-emerald-700' : 'text-indigo-700'}>
                ({hovered.diff > 0 ? `+${hovered.diff}` : hovered.diff})
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

interface ScoreDistributionChartProps {
  rows: CalculatedStudentRow[];
  kkm: number;
}

export function ScoreDistributionChart({ rows, kkm }: ScoreDistributionChartProps) {
  const buckets = [
    { label: `< ${kkm}`, test: (v: number) => v < kkm },
    { label: `${kkm}–79`, test: (v: number) => v >= kkm && v <= 79 },
    { label: '80–89', test: (v: number) => v >= 80 && v <= 89 },
    { label: '90–97', test: (v: number) => v >= 90 && v <= 97 },
    { label: '98–100', test: (v: number) => v >= 98 },
  ];

  const data = buckets.map((b) => ({
    label: b.label,
    initialCount: rows.filter((r) => b.test(r.initialScore)).length,
    finalCount: rows.filter((r) => b.test(r.finalScore)).length,
  }));

  const maxCount = Math.max(1, ...data.flatMap((d) => [d.initialCount, d.finalCount]));

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="font-display text-sm font-semibold text-slate-900">
            Distribusi Rentang Nilai (Sebelum vs Sesudah Katrol)
          </h4>
          <p className="text-xs text-slate-500">
            Menunjukkan pergeseran jumlah siswa ke zona tuntas tanpa menumpuk di plafon rapor.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" />
            Nilai Awal
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-blue-700 inline-block" />
            Nilai Akhir
          </span>
        </div>
      </div>

      <div className="bg-slate-50/60 border border-slate-200 rounded-lg p-4">
        <div className="grid grid-cols-5 gap-3 items-end h-44 pt-4">
          {data.map((bucket) => {
            const initH = Math.round((bucket.initialCount / maxCount) * 100);
            const finalH = Math.round((bucket.finalCount / maxCount) * 100);
            return (
              <div key={bucket.label} className="flex flex-col items-center h-full justify-end">
                <div className="flex items-end justify-center gap-1.5 w-full h-32">
                  <div className="flex flex-col items-center justify-end h-full w-5 sm:w-6">
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 mb-1">
                      {bucket.initialCount}
                    </span>
                    <div
                      className="w-full bg-slate-300 rounded-t-xs transition-all duration-200"
                      style={{ height: `${Math.max(bucket.initialCount > 0 ? 8 : 2, initH)}%` }}
                    />
                  </div>
                  <div className="flex flex-col items-center justify-end h-full w-5 sm:w-6">
                    <span className="text-[10px] font-mono tabular-nums font-semibold text-blue-800 mb-1">
                      {bucket.finalCount}
                    </span>
                    <div
                      className="w-full bg-blue-700 rounded-t-xs transition-all duration-200"
                      style={{ height: `${Math.max(bucket.finalCount > 0 ? 8 : 2, finalH)}%` }}
                    />
                  </div>
                </div>
                <span className="mt-2 text-[11px] font-mono tabular-nums text-slate-700 text-center">
                  {bucket.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
