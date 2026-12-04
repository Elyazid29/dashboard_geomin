'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { useAuth } from '@/components/AuthContext';
import {
  Activity,
  Database,
  HardDrive,
  ShieldCheck,
  RefreshCw,
  Archive,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Server,
  BarChart3,
  FileWarning,
  ListChecks
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

interface HealthResponse {
  success: boolean;
  status: 'ok' | 'degraded';
  database: { connected: boolean; server: string; name: string; error: string | null };
  powerbiEnabled: boolean;
  uptimeSeconds: number;
  timestamp: string;
}

interface DataHealth {
  totalHoles: number;
  missingCoordinates: number;
  outOfBoundsCoordinates: number;
  missingProject: number;
  missingCommodity: number;
  totalQcRows: number;
  emptyQcRows: number;
  emptyQcPct: number;
  missingDates: number;
  missingAssayBhid: number;
  flagMismatch: number;
  issues: string[];
  isHealthy: boolean;
}

interface AuditRow {
  LogID: number;
  Username: string | null;
  Action: string;
  Detail: string | null;
  IP: string | null;
  CreatedAt: string;
}

const fmtDate = (value: string | null | undefined) => {
  if (!value) return '-';
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toLocaleString('id-ID') : String(value);
};

const fmtUptime = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}j ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
};

const actionColor = (action: string) => {
  if (action.includes('FAILED') || action.includes('DENIED')) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (action.includes('SUCCESS') || action.includes('LOGIN')) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (action.includes('BACKUP')) return 'bg-sky-50 text-sky-700 border-sky-200';
  if (action.includes('USER') || action.includes('PASSWORD')) return 'bg-purple-50 text-purple-700 border-purple-200';
  if (action.includes('ETL') || action.includes('UPLOAD')) return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
};

export default function MonitoringPage() {
  const { user, token, loading: authLoading } = useAuth();
  const router = useRouter();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [dataHealth, setDataHealth] = useState<DataHealth | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [backingUp, setBackingUp] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const isAdmin = user?.role === 'Admin';
  const headers = React.useMemo(
    () => (token ? { Authorization: `Bearer ${token}` } : {}),
    [token]
  );

  const loadAll = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [h, d, a] = await Promise.allSettled([
        axios.get(`${API_BASE}/api/health`, { headers }),
        axios.get(`${API_BASE}/api/data-health`, { headers }),
        axios.get(`${API_BASE}/api/audit-log?limit=100`, { headers })
      ]);
      if (h.status === 'fulfilled' && h.value.data?.success) setHealth(h.value.data);
      if (d.status === 'fulfilled' && d.value.data?.success) setDataHealth(d.value.data.health);
      if (a.status === 'fulfilled' && a.value.data?.success) setAudit(a.value.data.data || []);
      setLastRefresh(new Date());
    } finally {
      setLoading(false);
    }
  }, [token, headers]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
      return;
    }
    if (!authLoading && user && !isAdmin) {
      router.push('/dashboard');
    }
  }, [authLoading, user, isAdmin, router]);

  useEffect(() => {
    if (!isAdmin || !token) return;
    loadAll();
    const timer = window.setInterval(loadAll, 30000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, token, loadAll]);

  const runBackup = async () => {
    setMessage(null);
    setBackingUp(true);
    try {
      const res = await axios.post(`${API_BASE}/api/backup-db`, {}, { headers });
      const file = res.data?.file;
      setMessage({
        type: 'ok',
        text: file
          ? `Backup sukses: ${file.name} (${(file.sizeBytes / (1024 * 1024)).toFixed(2)} MB).`
          : 'Backup database sukses.'
      });
      await loadAll();
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Backup gagal.'
      });
    } finally {
      setBackingUp(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-slate-500">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <div className="size-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <span>Memeriksa hak akses...</span>
        </div>
      </div>
    );
  }

  if (!isAdmin) return null;

  const issues = dataHealth?.issues || [];

  return (
    <main className="min-h-screen w-full bg-slate-100 p-3 lg:p-5 text-slate-800 antialiased">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
              <Activity size={20} />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-slate-900">Monitoring &amp; Audit Log</h1>
              <p className="text-xs text-slate-500">
                Status backend, kesehatan data, audit aktivitas, dan backup database.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1 text-[11px] text-slate-500">
              <Clock size={12} />
              {lastRefresh ? `Diperbarui ${lastRefresh.toLocaleTimeString('id-ID')}` : 'Belum diperbarui'}
            </span>
            <button
              onClick={loadAll}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-emerald-600' : ''} />
              <span>Refresh</span>
            </button>
            <button
              onClick={runBackup}
              disabled={backingUp}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <Archive size={14} className={backingUp ? 'animate-pulse' : ''} />
              <span>{backingUp ? 'Backup...' : 'Backup DB'}</span>
            </button>
          </div>
        </div>

        {message && (
          <div
            className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
              message.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {message.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
            <span>{message.text}</span>
          </div>
        )}

        {/* Status Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Backend</span>
              <Server size={16} className="text-slate-400" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`size-2.5 rounded-full ${
                  health?.status === 'ok' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="text-lg font-black text-slate-900">
                {health?.status === 'ok' ? 'Online' : health ? 'Degraded' : 'Tidak diketahui'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Uptime {health ? fmtUptime(health.uptimeSeconds) : '-'}</p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Database</span>
              <Database size={16} className="text-slate-400" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`size-2.5 rounded-full ${
                  health?.database?.connected ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              <span className="text-lg font-black text-slate-900">
                {health?.database?.connected ? 'Terhubung' : 'Gagal'}
              </span>
            </div>
            <p className="mt-1 truncate text-[11px] text-slate-500" title={health?.database?.server}>
              {health?.database?.name || 'geomin'} @ {health?.database?.server || '-'}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Titik Bor</span>
              <BarChart3 size={16} className="text-slate-400" />
            </div>
            <div className="mt-2 text-lg font-black text-slate-900">{dataHealth?.totalHoles ?? '-'}</div>
            <p className="mt-1 text-[11px] text-slate-500">
              {dataHealth?.totalQcRows ?? '-'} baris QC • {dataHealth?.emptyQcRows ?? '-'} kosong
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Power BI</span>
              <ShieldCheck size={16} className="text-slate-400" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className={`size-2.5 rounded-full ${
                  health?.powerbiEnabled ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              <span className="text-lg font-black text-slate-900">
                {health?.powerbiEnabled ? 'Aktif' : 'Disembunyikan'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">
              {health?.powerbiEnabled ? 'Tab Power BI tampil di dashboard.' : 'Set POWERBI_ENABLED=true untuk menampilkan.'}
            </p>
          </div>
        </div>

        {/* Data Health */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FileWarning size={16} className="text-emerald-600" /> Kesehatan Data
            </h2>
            {dataHealth && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  dataHealth.isHealthy
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-amber-200 bg-amber-50 text-amber-700'
                }`}
              >
                {dataHealth.isHealthy ? 'Sehat' : `${issues.length} isu`}
              </span>
            )}
          </div>

          {dataHealth ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'Tanpa Koordinat', value: dataHealth.missingCoordinates },
                  { label: 'Di Luar Batas', value: dataHealth.outOfBoundsCoordinates },
                  { label: 'Tanpa Proyek', value: dataHealth.missingProject },
                  { label: 'Tanpa Komoditas', value: dataHealth.missingCommodity },
                  { label: 'QC Kosong', value: dataHealth.emptyQcRows },
                  { label: 'Tanpa Tanggal', value: dataHealth.missingDates }
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50 p-2.5">
                    <div
                      className={`text-base font-black ${
                        item.value > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.value}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-500">{item.label}</div>
                  </div>
                ))}
              </div>

              {issues.length > 0 ? (
                <ul className="mt-3 space-y-1.5">
                  {issues.map((issue, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-1.5 text-[11px] text-amber-800"
                    >
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                      <span>{issue}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                  <CheckCircle2 size={13} /> Tidak ada isu kualitas data yang terdeteksi.
                </p>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">Memuat kesehatan data...</p>
          )}
        </section>

        {/* Audit Log */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <ListChecks size={16} className="text-emerald-600" /> Audit Log (100 terakhir)
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
              {audit.length} catatan
            </span>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5">User</th>
                  <th className="px-4 py-2.5">Aksi</th>
                  <th className="px-4 py-2.5">Detail</th>
                  <th className="px-4 py-2.5">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {audit.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Belum ada audit log.
                    </td>
                  </tr>
                )}
                {audit.map((row) => (
                  <tr key={row.LogID} className="hover:bg-slate-50/60">
                    <td className="whitespace-nowrap px-4 py-2.5 text-[11px] text-slate-600">
                      {fmtDate(row.CreatedAt)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700">{row.Username || '-'}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${actionColor(
                          row.Action
                        )}`}
                      >
                        {row.Action}
                      </span>
                    </td>
                    <td className="max-w-[380px] px-4 py-2.5 text-[11px] text-slate-600">{row.Detail || '-'}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[10px] text-slate-500">
                      {row.IP || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <HardDrive size={12} />
          Backup database dibuat ke folder <code className="rounded bg-slate-200 px-1">backup/</code>. Pastikan service
          SQL Server punya izin tulis ke folder tersebut.
        </p>
      </div>
    </main>
  );
}
