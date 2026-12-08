'use client';
import React, { useState } from 'react';
import { PieChart, BarChart2, CheckCircle2 } from 'lucide-react';

export interface CommodityBreakdown {
  commodity: string;
  actualMeter: number;
  targetMeter: number;
  actualPoints: number;
  targetPoints: number;
  sharePct: number;
  progressPct: number;
  color: string;
}

export interface ProjectBreakdown {
  code: string;
  name: string;
  commodity: string;
  actualMeter: number;
  targetMeter: number;
  actualPoints: number;
  targetPoints: number;
  progressPct: number;
  sharePct: number;
  color: string;
}

export interface ResumeBreakdown {
  byCommodity: CommodityBreakdown[];
  byProject: ProjectBreakdown[];
}

const fmt = (n: number, d = 0) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

interface ResumeBreakdownChartsProps {
  breakdown: ResumeBreakdown | null;
  selectedProject: string;
  onSelectProject?: (code: string) => void;
}

function komMeta(name: string) {
  const k = String(name || '').toLowerCase();
  if (k.includes('nikel')) return { key: 'nikel', grad: 'url(#nikelGrad)', bar: 'bg-sky-500', text: 'text-sky-700', dot: 'bg-sky-500 shadow-sky-500/30', hover: 'border-sky-300 bg-sky-50/70 shadow-xs' };
  if (k.includes('bauk')) return { key: 'bauksit', grad: 'url(#bauksitGrad)', bar: 'bg-orange-500', text: 'text-orange-700', dot: 'bg-orange-500 shadow-orange-500/30', hover: 'border-orange-300 bg-orange-50/70 shadow-xs' };
  if (k.includes('emas') || k.includes('gold')) return { key: 'emas', grad: 'url(#emasGrad)', bar: 'bg-yellow-500', text: 'text-yellow-700', dot: 'bg-yellow-500 shadow-yellow-500/30', hover: 'border-yellow-300 bg-yellow-50/70 shadow-xs' };
  return { key: 'other', grad: 'url(#otherGrad)', bar: 'bg-slate-500', text: 'text-slate-700', dot: 'bg-slate-500', hover: 'border-slate-300 bg-slate-50/70 shadow-xs' };
}

export default function ResumeBreakdownCharts({
  breakdown,
  selectedProject,
  onSelectProject
}: ResumeBreakdownChartsProps) {
  const [hoveredCommodity, setHoveredCommodity] = useState<string | null>(null);

  if (!breakdown) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-xs text-slate-400">
        Memuat breakdown analitik...
      </div>
    );
  }

  const { byCommodity = [], byProject = [] } = breakdown;
  const size = 150;
  const strokeWidth = 22;
  const center = size / 2;
  const radius = center - strokeWidth / 2 - 4;
  const circumference = 2 * Math.PI * radius;

  let accumulatedAngle = 0;
  const slices = byCommodity.map((item) => {
    const strokeDasharray = `${(item.sharePct / 100) * circumference} ${circumference}`;
    const strokeDashoffset = -accumulatedAngle;
    accumulatedAngle += (item.sharePct / 100) * circumference;
    return { ...item, strokeDasharray, strokeDashoffset };
  });

  const totalAllActualMeter = byCommodity.reduce((sum, c) => sum + c.actualMeter, 0);
  const subtitle = byCommodity.map((c) => c.commodity).join(' vs ') || 'Belum ada data';
  const jenisLabel = `${byCommodity.length} Jenis`;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-lg bg-sky-50 text-sky-600 border border-sky-100">
              <PieChart size={14} />
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Proporsi Komoditas
              </h4>
              <p className="text-[10px] text-slate-400">Realisasi {subtitle}</p>
            </div>
          </div>
          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
            Total: {fmt(totalAllActualMeter, 1)} m
          </span>
        </div>

        <div className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
          <div className="sm:col-span-5 flex justify-center relative">
            <svg width={size} height={size} className="overflow-visible transform -rotate-90">
              <defs>
                <linearGradient id="nikelGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#0284c7" />
                </linearGradient>
                <linearGradient id="bauksitGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fb923c" />
                  <stop offset="100%" stopColor="#ea580c" />
                </linearGradient>
                <linearGradient id="emasGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fde047" />
                  <stop offset="100%" stopColor="#ca8a04" />
                </linearGradient>
                <linearGradient id="otherGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#64748b" />
                </linearGradient>
              </defs>
              <circle cx={center} cy={center} r={radius} fill="none" stroke="#f1f5f9" strokeWidth={strokeWidth} />
              {slices.map((slice) => {
                const meta = komMeta(slice.commodity);
                const isHovered = hoveredCommodity === slice.commodity;
                return (
                  <circle
                    key={slice.commodity}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={meta.grad}
                    strokeWidth={isHovered ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={slice.strokeDasharray}
                    strokeDashoffset={slice.strokeDashoffset}
                    strokeLinecap="round"
                    className="transition-all duration-700 ease-out cursor-pointer hover:opacity-90"
                    onMouseEnter={() => setHoveredCommodity(slice.commodity)}
                    onMouseLeave={() => setHoveredCommodity(null)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                {hoveredCommodity || 'Komoditas'}
              </span>
              <span className="text-sm font-black text-slate-800">
                {hoveredCommodity
                  ? `${fmt(slices.find((s) => s.commodity === hoveredCommodity)?.sharePct || 0, 1)}%`
                  : jenisLabel}
              </span>
            </div>
          </div>

          <div className="sm:col-span-7 space-y-2">
            {byCommodity.map((c) => {
              const meta = komMeta(c.commodity);
              const isHovered = hoveredCommodity === c.commodity;
              return (
                <div
                  key={c.commodity}
                  onMouseEnter={() => setHoveredCommodity(c.commodity)}
                  onMouseLeave={() => setHoveredCommodity(null)}
                  className={`rounded-xl border p-2.5 transition-all ${
                    isHovered ? meta.hover : 'border-slate-100 bg-slate-50/60 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className={`size-2.5 rounded-full ${meta.dot}`} />
                      <span className="text-xs font-bold text-slate-800">{c.commodity}</span>
                    </div>
                    <span className={`text-xs font-black ${meta.text}`}>{fmt(c.sharePct, 1)}%</span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between text-[11px] text-slate-500">
                    <span>
                      Realisasi: <strong className="text-slate-800 font-bold">{fmt(c.actualMeter, 1)} m</strong>
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {c.targetMeter > 0
                        ? <>Target: {fmt(c.targetMeter, 0)} m ({fmt(c.progressPct, 1)}%)</>
                        : <>Target: belum diset</>}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${meta.bar}`}
                      style={{ width: `${Math.min(100, c.targetMeter > 0 ? c.progressPct : c.sharePct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {/* 2. Horizontal Bar Chart (Meter Bor per Proyek: KNT, PML, BEI, MLT) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100">
              <BarChart2 size={14} />
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Realisasi Meter per Proyek
              </h4>
              <p className="text-[10px] text-slate-400">Perbandingan 4 Wilayah Kerja Aktif</p>
            </div>
          </div>
          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
            {byProject.length} Proyek
          </span>
        </div>

        {/* List of Bars (Grid 2 kolom agar memanfaatkan ruang horisontal) */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {byProject.map((proj) => {
            const isSelected = selectedProject === proj.code;
            const isNickel = String(proj.commodity || '').toLowerCase().includes('nikel');
            const maxVal = Math.max(...byProject.map((p) => p.actualMeter), 1);
            const barWidthPct = Math.min(100, Math.max(8, (proj.actualMeter / maxVal) * 100));

            return (
              <div
                key={proj.code}
                onClick={() => onSelectProject && onSelectProject(proj.code)}
                className={`group rounded-xl border p-2.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/50 shadow-xs ring-1 ring-emerald-500'
                    : 'border-slate-100 bg-slate-50/60 hover:border-slate-200 hover:bg-slate-50'
                }`}
              >
                {/* Header row: Project badge, Name, and Actual Meter */}
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.2 font-mono text-[10px] font-bold ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : isNickel
                          ? 'bg-sky-100 text-sky-800'
                          : 'bg-orange-100 text-orange-800'
                      }`}
                    >
                      {proj.code}
                    </span>
                    <span className="font-bold text-slate-800 group-hover:text-emerald-700 transition">
                      {proj.name}
                    </span>
                    {isSelected && (
                      <span className="flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800">
                        <CheckCircle2 size={10} /> Aktif
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="font-black text-slate-900">{fmt(proj.actualMeter, 1)} m</span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      / {fmt(proj.targetMeter, 0)} m
                    </span>
                  </div>
                </div>

                {/* Progress Track and Bar */}
                <div className="mt-2 relative h-3 w-full overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${
                      isSelected
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-500'
                        : isNickel
                        ? 'bg-gradient-to-r from-sky-500 to-blue-600'
                        : 'bg-gradient-to-r from-amber-500 to-orange-600'
                    }`}
                    style={{ width: `${barWidthPct}%` }}
                  />
                </div>

                {/* Footer metrics: Progress % and Hole count */}
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                  <span>
                    Pencapaian Target: <strong className="text-slate-800 font-bold">{fmt(proj.progressPct, 1)}%</strong>
                  </span>
                  <span>
                    Lubang Bor: <strong className="text-slate-700 font-bold">{fmt(proj.actualPoints)}</strong> / {fmt(proj.targetPoints)} titik
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

