'use client';
import React from 'react';
import { Target, TrendingUp, Compass, Flag } from 'lucide-react';

export interface ResumeData {
  Tahun: number;
  Total_Realisasi_Meter: number;
  Total_Realisasi_Titik: number;
  Target_Meter_Bor: number;
  Target_Jumlah_Titik: number;
  Progress_Meter_Pct: number;
  Progress_Titik_Pct: number;
  projectName?: string;
}

const fmt = (n: number, d = 0) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

export default function GaugeChart({
  data,
  selectedProjectName
}: {
  data: ResumeData | null;
  selectedProjectName?: string;
}) {
  const actualMeter = Number(data?.Total_Realisasi_Meter) || 0;
  const targetMeter = Number(data?.Target_Meter_Bor) || 12500;
  const progressPct = targetMeter > 0 ? (actualMeter / targetMeter) * 100 : 0;

  const actualPoints = Number(data?.Total_Realisasi_Titik) || 0;
  const targetPoints = Number(data?.Target_Jumlah_Titik) || 150;
  const progressPointsPct = targetPoints > 0 ? (actualPoints / targetPoints) * 100 : 0;

  const displayProjectName = data?.projectName || selectedProjectName || 'Total RKAB Nasional 2026';

  // SVG Gauge calculations (semi-circle 180 degrees)
  const radius = 80;
  const strokeWidth = 16;
  const circumference = Math.PI * radius; // Half-circle
  const clampedPct = Math.min(100, Math.max(0, progressPct));
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  // Needle angle from -90 to +90 degrees
  const needleAngle = -90 + (clampedPct / 100) * 180;

  return (
    <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm h-full">
      {/* Title & Dynamic Target Badge */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-slate-100 pb-3">
        <div className="flex min-w-0 items-start gap-2">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-100">
            <Compass size={16} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Gauge Progress Pemboran (Plan vs Actual)
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              Target Kuota: <strong className="text-slate-800">{displayProjectName}</strong>
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-700 border border-emerald-200">
          Target: {fmt(targetMeter)} m
        </span>
      </div>

      {/* Radial Gauge Visual */}
      <div className="relative mt-3 mb-1 flex flex-col items-center justify-center">
        <svg viewBox="0 0 200 120" className="w-52 h-[132px] overflow-visible">
          <defs>
            <linearGradient id="gaugeGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#10b981" />
              <stop offset="100%" stopColor="#059669" />
            </linearGradient>
            <filter id="gaugeShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#059669" floodOpacity="0.25" />
            </filter>
          </defs>

          {/* Background Track Arc */}
          <path
            d="M 20 100 A 80 80 0 0 1 180 100"
            fill="none"
            stroke="#e2e8f0"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />

          {/* Progress Filled Arc */}
          <path
            d="M 20 100 A 80 80 0 0 1 180 100"
            fill="none"
            stroke="url(#gaugeGradient)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            filter="url(#gaugeShadow)"
            className="transition-all duration-1000 ease-out"
          />

          {/* Needle Center Pivot */}
          <circle cx="100" cy="100" r="7" fill="#1e293b" />
          <circle cx="100" cy="100" r="3" fill="#ffffff" />

          {/* Needle Indicator */}
          <line
            x1="100"
            y1="100"
            x2="100"
            y2="30"
            stroke="#1e293b"
            strokeWidth="3.5"
            strokeLinecap="round"
            transform={`rotate(${needleAngle} 100 100)`}
            className="transition-transform duration-1000 ease-out"
          />
        </svg>

        {/* Dynamic percentage & actual metric */}
        <div className="mt-2 w-full text-center px-2">
          <div className="flex items-baseline justify-center gap-1">
            <span className="text-3xl font-black tracking-tight text-slate-900">
              {fmt(progressPct, 2)}%
            </span>
            <span className="text-xs font-semibold text-slate-500">Tercapai</span>
          </div>
          <p className="text-[11px] font-medium text-slate-500 mt-0.5">
            Realisasi Aktual: <strong className="text-emerald-700 font-bold">{fmt(actualMeter, 2)} m</strong> dari target{' '}
            <strong className="text-slate-800 font-bold">{fmt(targetMeter, 0)} m</strong>
          </p>
        </div>
      </div>

      {/* Bottom KPI metrics breakdown */}
      <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
        <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200/80">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Meter Pemboran</span>
            <Target size={13} className="text-emerald-600" />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base font-black text-slate-900">{fmt(actualMeter, 1)} m</span>
            <span className="text-[10px] text-slate-500 font-bold">/ {fmt(targetMeter, 0)} m</span>
          </div>
          {/* Progress bar */}
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-700"
              style={{ width: `${Math.min(100, progressPct)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200/80">
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>Titik Lubang Bor</span>
            <Flag size={13} className="text-sky-600" />
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base font-black text-slate-900">{fmt(actualPoints)}</span>
            <span className="text-[10px] text-slate-500 font-bold">/ {fmt(targetPoints)} Titik</span>
          </div>
          {/* Progress bar */}
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-sky-600 transition-all duration-700"
              style={{ width: `${Math.min(100, progressPointsPct)}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
