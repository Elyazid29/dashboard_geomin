'use client';
import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { useAuth } from '@/components/AuthContext';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import GaugeChart, { type ResumeData } from '@/components/GaugeChart';
import ResumeBreakdownCharts, { type ResumeBreakdown } from '@/components/ResumeBreakdownCharts';
import QCMatrixTable, { type QCRecord } from '@/components/QCMatrixTable';
import type { MapHole } from '@/components/MapViewer';
import PowerBIEmbed from '@/components/PowerBIEmbed';

const MapViewer = dynamic(() => import('@/components/MapViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[660px] items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
      Memuat peta spasial…
    </div>
  ),
});
import {
  LayoutDashboard,
  Layers,
  RefreshCw,
  MapPin,
  Compass,
  FileSpreadsheet,
  ShieldAlert,
  Database,
  BarChart3,
  Sparkles,
  CheckCircle2,
  Building2,
  SlidersHorizontal,
  MountainSnow,
  RotateCcw,
  CalendarDays
} from 'lucide-react';

interface ProjectInfo {
  code: string;
  name: string;
  location: string;
  description: string;
  commodity: string;
  totalHoles: number;
  totalDepth: number;
  avgDepth: number;
}

const fmt = (n: number, d = 0) =>
  new Intl.NumberFormat('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Retry hanya untuk network error (backend belum siap saat page mount).
// HTTP 4xx/5xx langsung dilempar agar error aslinya tidak ditutupi.
async function apiGet(path: string, config?: any) {
  let lastError: any;
  for (let attempt = 0; attempt <= 3; attempt++) {
    try {
      return await axios.get(`${API_BASE}${path}`, config);
    } catch (err: any) {
      lastError = err;
      if (err?.response || attempt === 3) break;
      await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError;
}

export default function DashboardPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();
  const authHeaders = React.useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : undefined),
    [token]
  );

  // Mode Switcher: Native Enterprise Suite vs Power BI iFrame
  const [viewMode, setViewMode] = useState<'suite' | 'powerbi'>('suite');
  const [powerbiEnabled, setPowerbiEnabled] = useState<boolean>(false);

  // Filter 1: Project Filter ('ALL' | 'PML' | 'KNT' | 'MLT' | 'BEI')
  const [selectedProject, setSelectedProject] = useState<string>('ALL');
  const [projectList, setProjectList] = useState<ProjectInfo[]>([]);

  // Filter 2 (REVISI 1): Cut-off Grade Min-Max
  const [minGrade, setMinGrade] = useState<string>('');
  const [maxGrade, setMaxGrade] = useState<string>('');

  // Filter 3: Geology Mineral/Lithology Zone
  const [oreZone, setOreZone] = useState<string>('ALL');

  // Filter 4: Periode tanggal pemboran
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [dateRange, setDateRange] = useState<{ minDate: string | null; maxDate: string | null; totalWithDate: number } | null>(null);

  // Map Coloring Mode ('commodity' vs 'geology')
  const [mapColorMode, setMapColorMode] = useState<'commodity' | 'geology'>('commodity');

  // Data States
  const [resumeData, setResumeData] = useState<ResumeData | null>(null);
  const [resumeBreakdown, setResumeBreakdown] = useState<ResumeBreakdown | null>(null);
  const [qcData, setQcData] = useState<QCRecord[]>([]);
  const [mapData, setMapData] = useState<MapHole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Fetch Projects List Once
  const fetchProjects = async () => {
    if (!authHeaders) return;
    try {
      const res = await apiGet('/api/projects', { headers: authHeaders });
      if (res.data.success && res.data.projects) {
        setProjectList(res.data.projects);
      }
    } catch (e) {
      console.warn('Gagal memuat daftar proyek:', e);
    }
  };

  // Fetch rentang tanggal yang tersedia
  const fetchDateRange = async () => {
    if (!authHeaders) return;
    try {
      const res = await apiGet('/api/date-range', { headers: authHeaders });
      if (res.data.success) setDateRange(res.data);
    } catch (e) {
      console.warn('Gagal memuat rentang tanggal:', e);
    }
  };

  // Fetch Dashboard Data synchronized across SQL Server geomin & views
  const fetchData = useCallback(async () => {
    if (!authHeaders) return;
    setLoading(true);
    setError('');
    try {
      const params: any = {
        project: selectedProject
      };
      if (minGrade !== '') params.minGrade = minGrade;
      if (maxGrade !== '') params.maxGrade = maxGrade;
      if (oreZone !== 'ALL') params.oreZone = oreZone;
      if (dateFrom) params.from = dateFrom;
      if (dateTo) params.to = dateTo;

      const [resResume, resQc, resMap] = await Promise.all([
        apiGet('/api/resume-dashboard', { params, headers: authHeaders }),
        apiGet('/api/qc-matrix', { params, headers: authHeaders }),
        apiGet('/api/map-data', { params, headers: authHeaders })
      ]);

      if (resResume.data.success) {
        setResumeData(resResume.data.data);
        if (resResume.data.breakdown) {
          setResumeBreakdown(resResume.data.breakdown);
        }
      }
      if (resQc.data.success) setQcData(resQc.data.data);
      if (resMap.data.success) setMapData(resMap.data.data);
    } catch (e: any) {
      console.error('Fetch dashboard error:', e);
      setError(e.response?.data?.message || e.message || 'Gagal mengambil data dari backend.');
    } finally {
      setLoading(false);
    }
  }, [selectedProject, minGrade, maxGrade, oreZone, dateFrom, dateTo, authHeaders]);

  useEffect(() => {
    if (authLoading || user) return;
    // Jangan tendang ke /login saat token masih ada; kadang state user
    // belum sempat terpasang tepat setelah login.
    const hasToken = Boolean(token || (typeof window !== 'undefined' && localStorage.getItem('geomin_token')));
    if (!hasToken) router.replace('/login');
  }, [authLoading, user, token, router]);

  useEffect(() => {
    if (!authHeaders) return;
    fetchProjects();
    fetchDateRange();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authHeaders]);

  useEffect(() => {
    if (!authHeaders) return;
    axios
      .get(`${API_BASE}/api/config`, { headers: authHeaders })
      .then((res) => {
        const enabled = Boolean(res.data?.powerbiEnabled);
        setPowerbiEnabled(enabled);
        if (!enabled) setViewMode('suite');
      })
      .catch(() => setPowerbiEnabled(false));
  }, [authHeaders]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Current active project details
  const activeProj = projectList.find((p) => p.code === selectedProject);

  const isFiltered =
    selectedProject !== 'ALL' ||
    minGrade !== '' ||
    maxGrade !== '' ||
    oreZone !== 'ALL' ||
    dateFrom !== '' ||
    dateTo !== '';

  return (
    <main className="min-h-screen w-full bg-slate-100 p-3 lg:p-5 text-slate-800 antialiased">
      <div className="w-full space-y-4">
        {/* Top Control Bar (Full Screen Width) */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
              <LayoutDashboard size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-black tracking-tight text-slate-900">
                  Dashboard Pemboran &amp; Embedded Reporting
                </h1>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                  RKAB 2026
                </span>
                {isFiltered && (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 border border-amber-200">
                    Filter Aktif ({mapData.length} Titik)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Integrasi real-time database <code className="text-emerald-700 font-mono font-semibold">geomin</code>, Power BI Analytics, dan Pemetaan Spasial Batas IUP Antam.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Toggle: Enterprise Suite vs Power BI */}
            <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                onClick={() => setViewMode('suite')}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  viewMode === 'suite'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles size={13} />
                <span>Enterprise BI Suite</span>
              </button>

              {powerbiEnabled && (
                <button
                  onClick={() => setViewMode('powerbi')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                    viewMode === 'powerbi'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 size={13} />
                  <span>Power BI Embed (iFrame)</span>
                </button>
              )}
            </div>

            {/* Refresh Button */}
            <button
              onClick={fetchData}
              title="Perbarui Data dari Database"
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 hover:text-emerald-700"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-emerald-600' : ''} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Error Alert if Any */}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
            <ShieldAlert size={16} className="shrink-0 text-amber-600" />
            <span>{error}. Pastikan backend aktif di port 5000 dan SQL Server terhubung.</span>
          </div>
        )}

        {/* View 1: Enterprise BI Suite */}
        {viewMode === 'suite' && (
          <div className="space-y-4">
            {/* Project Filter Selector Bar (Full Screen Width) */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 size={16} className="text-emerald-600" />
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Filter Wilayah Kerja / Proyek Pemboran:
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Pilih lokasi proyek tambang untuk menyaring visualisasi Gauge, Peta Spasial, dan Matriks QC secara otomatis.
                  </p>
                </div>

                {/* Project Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* Option: Semua Proyek */}
                  <button
                    onClick={() => setSelectedProject('ALL')}
                    className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition shadow-xs ${
                      selectedProject === 'ALL'
                        ? 'bg-emerald-600 text-white shadow-emerald-600/20'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>🌟 Semua Proyek</span>
                    <span
                      className={`ml-1 rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                        selectedProject === 'ALL'
                          ? 'bg-emerald-700/60 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {resumeData ? `${fmt(resumeData.Total_Realisasi_Titik)} Titik` : 'Semua'}
                    </span>
                  </button>

                  {/* Individual Projects from Database */}
                  {projectList.map((p) => {
                    const isSelected = selectedProject === p.code;
                    const isNickel = String(p.commodity || '').toLowerCase() === 'nikel';
                    return (
                      <button
                        key={p.code}
                        onClick={() => setSelectedProject(p.code)}
                        className={`flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition shadow-xs ${
                          isSelected
                            ? isNickel
                              ? 'bg-sky-600 text-white shadow-sky-600/20'
                              : 'bg-orange-600 text-white shadow-orange-600/20'
                            : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span
                          className={`size-2 rounded-full ${
                            isNickel ? 'bg-sky-400' : 'bg-orange-400'
                          }`}
                        />
                        <span>{p.name}</span>
                        <span
                          className={`ml-1 rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                            isSelected
                              ? 'bg-black/20 text-white'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {fmt(p.totalHoles)} Titik
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Period / Date Range Filter */}
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2">
                  <CalendarDays size={16} className="text-emerald-600" />
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Periode Pemboran:
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={dateFrom}
                    min={dateRange?.minDate ?? undefined}
                    max={dateRange?.maxDate ?? undefined}
                    onChange={(e) => {
                      const v = e.target.value;
                      setDateFrom(v);
                      if (v && dateTo && v > dateTo) setDateTo('');
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white"
                    aria-label="Tanggal mulai periode"
                  />
                  <span className="text-xs text-slate-400">s.d.</span>
                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom || dateRange?.minDate || undefined}
                    max={dateRange?.maxDate ?? undefined}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 outline-none focus:border-emerald-500 focus:bg-white"
                    aria-label="Tanggal akhir periode"
                  />
                  {(dateFrom || dateTo) && (
                    <button
                      onClick={() => {
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 hover:text-rose-600"
                    >
                      <RotateCcw size={12} />
                      Hapus Periode
                    </button>
                  )}
                </div>
                {dateRange?.minDate && dateRange?.maxDate && (
                  <span className="text-[11px] text-slate-500">
                    Tersedia {dateRange.minDate} s.d. {dateRange.maxDate} • {fmt(dateRange.totalWithDate)} titik
                  </span>
                )}
              </div>

              {/* Active Project Summary Strip */}
              {selectedProject !== 'ALL' && activeProj && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-2 text-xs text-sky-900">
                  <div className="flex items-center gap-2">
                    <MapPin size={15} className="text-sky-600 shrink-0" />
                    <div>
                      <strong className="text-slate-900 font-bold">{activeProj.name}</strong> •{' '}
                      <span className="text-slate-600">{activeProj.location}</span> ({activeProj.description})
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-medium">
                    <div>
                      Titik Bor: <strong className="font-bold text-slate-900">{fmt(activeProj.totalHoles)}</strong>
                    </div>
                    <div>
                      Total Meter: <strong className="font-bold text-emerald-700">{fmt(activeProj.totalDepth, 2)} m</strong>
                    </div>
                    <div>
                      Rata-Rata Kedalaman: <strong className="font-bold text-slate-900">{fmt(activeProj.avgDepth, 2)} m</strong>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Row 1: Section Resume & Analytics (Left Area) + Map Viewer (Right Area) */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left Column (lg:col-span-4): Resume Section with Gauge Chart & Breakdown Analytics */}
              <div className="lg:col-span-4 flex flex-col space-y-4">
                {/* 1. Gauge Chart: Dynamic Plan vs Actual Target */}
                <GaugeChart data={resumeData} />

                {/* 2. Visualisasi Breakdown Resume (Donut Komoditas & Bar Proyek) */}
                <ResumeBreakdownCharts
                  breakdown={resumeBreakdown}
                  selectedProject={selectedProject}
                  onSelectProject={(code) => setSelectedProject(code)}
                />
              </div>

              {/* Right Column (lg:col-span-8): Map Viewer with Power BI Exact Tooltip & Geology Coloring */}
              <div className="lg:col-span-8 flex flex-col">
                <MapViewer
                  holes={mapData}
                  loading={loading}
                  selectedProject={selectedProject}
                  colorMode={mapColorMode}
                  onColorModeChange={setMapColorMode}
                />
              </div>
            </div>

            {/* Row 2: Feature 2 - Matriks QA/QC Kelengkapan Data dengan Cut-off Grade & Geology Zone Filter */}
            <div className="w-full">
              <QCMatrixTable
                data={qcData}
                loading={loading}
                minGradeProp={minGrade}
                maxGradeProp={maxGrade}
                oreZoneProp={oreZone}
                onGradeFilterChange={(min, max) => {
                  setMinGrade(min);
                  setMaxGrade(max);
                }}
                onZoneFilterChange={(z) => setOreZone(z)}
              />
            </div>
          </div>
        )}

        {/* View 2: Power BI Embedded Container */}
        {viewMode === 'powerbi' && powerbiEnabled && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 flex items-center justify-between">
              <div>
                <strong>Info Power BI Embedded:</strong> Menampilkan visualisasi dashboard Power BI yang tertanam langsung melalui antarmuka web Antigravity (Gauge Chart, Matriks QC, dan Map Viewer).
              </div>
              <span className="text-[11px] font-mono bg-white px-2 py-0.5 rounded border border-amber-300">
                app.powerbi.com
              </span>
            </div>
            <PowerBIEmbed />
          </div>
        )}
      </div>
    </main>
  );
}
