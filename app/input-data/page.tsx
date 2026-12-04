'use client';
import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthContext';
import axios from 'axios';
import {
  FileSpreadsheet,
  Upload,
  PlayCircle,
  CheckCircle2,
  AlertCircle,
  Terminal,
  Layers,
  Database,
  Search,
  RefreshCw,
  FileCheck,
  Sparkles,
  Copy,
  Clock,
  HardDrive
} from 'lucide-react';

interface SystemFile {
  fileName: string;
  fileType: string;
  fileSize: string;
  sizeBytes: number;
  commodity: string;
  category: string;
  lastModified: string;
  lastModifiedTimestamp: number;
  status: string;
}

export default function InputDataPage() {
  const { user, token, isUser, loading: authLoading } = useAuth();
  const router = useRouter();

  // File Upload State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [autoProcess, setAutoProcess] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ success: boolean; message: string } | null>(null);

  // Existing System Files State
  const [systemFiles, setSystemFiles] = useState<SystemFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [fileSearch, setFileSearch] = useState('');

  // ETL Sync State
  const [runningEtl, setRunningEtl] = useState(false);
  const [etlLogs, setEtlLogs] = useState<string>('');
  const [etlStatus, setEtlStatus] = useState<{ success: boolean; message: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Fetch Existing Files from Backend
  const fetchSystemFiles = async () => {
    if (!token) return;
    setFilesLoading(true);
    try {
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
      const res = await axios.get(`${baseUrl}/api/files`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.data.success && res.data.data) {
        setSystemFiles(res.data.data);
      }
    } catch (e) {
      console.warn('Gagal memuat katalog berkas sistem:', e);
    } finally {
      setFilesLoading(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login');
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    if (user && isUser && token) {
      fetchSystemFiles();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, isUser, token]);

  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-500">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <div className="size-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <span>Memeriksa hak akses sesi...</span>
        </div>
      </div>
    );
  }

  // Handle File Import & Optional Auto-ETL
  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    setUploading(true);
    setUploadStatus(null);
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('autoProcess', String(autoProcess));

    try {
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
      const res = await axios.post(
        `${baseUrl}/api/upload?autoProcess=${autoProcess}`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
            Authorization: `Bearer ${token}`
          }
        }
      );

      setUploadStatus({
        success: true,
        message: res.data.message || 'File berhasil diimpor ke sistem!'
      });

      if (res.data.logs) {
        setEtlLogs(res.data.logs);
        setEtlStatus({ success: true, message: 'Pipeline ETL selesai secara otomatis.' });
      }

      setSelectedFile(null);
      // Refresh system files catalog
      fetchSystemFiles();
    } catch (err: any) {
      setUploadStatus({
        success: false,
        message: err.response?.data?.message || err.message || 'Gagal mengunggah file.'
      });
      if (err.response?.data?.logs) {
        setEtlLogs(err.response.data.logs);
      }
    } finally {
      setUploading(false);
    }
  };

  // Handle Run ETL Pipeline manually
  const handleRunEtl = async () => {
    setRunningEtl(true);
    setEtlStatus(null);
    setEtlLogs('Mempersiapkan lingkungan eksekusi pipeline...\nMenghubungkan ke SQL Server geomin...\n');

    try {
      const baseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
      const res = await axios.post(
        `${baseUrl}/api/sync-etl`,
        {},
        {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }
      );

      setEtlLogs(res.data.logs || 'Pipeline selesai dengan sukses.');
      setEtlStatus({ success: true, message: res.data.message });
      fetchSystemFiles();
    } catch (err: any) {
      const errorMsg = err.response?.data?.error || err.message;
      setEtlLogs((prev) => `${prev}\n❌ ERROR: ${errorMsg}`);
      setEtlStatus({
        success: false,
        message: err.response?.data?.message || 'Pipeline ETL gagal dijalankan.'
      });
    } finally {
      setRunningEtl(false);
    }
  };

  // Filter existing files based on search input
  const filteredFiles = systemFiles.filter(
    (f) =>
      f.fileName.toLowerCase().includes(fileSearch.toLowerCase()) ||
      f.category.toLowerCase().includes(fileSearch.toLowerCase()) ||
      f.commodity.toLowerCase().includes(fileSearch.toLowerCase())
  );

  const copyLogs = () => {
    if (!etlLogs) return;
    navigator.clipboard.writeText(etlLogs);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <main className="min-h-screen w-full bg-slate-100 p-3 lg:p-5 text-slate-800 antialiased">
      <div className="w-full space-y-5">
        {/* Header Banner */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
                <FileSpreadsheet size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-black tracking-tight text-slate-900">
                    Import Berkas Data &amp; Sinkronisasi Otomatis
                  </h1>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 border border-emerald-200">
                    Auto-Processing Engine
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cukup unggah file Excel/CSV data lapangan, sistem akan otomatis membersihkan data, mengonversi koordinat UTM ke Lat/Long, dan menyelaraskan ke SQL Server.
                </p>
              </div>
            </div>

            {/* Quick Master ETL Action Button */}
            <button
              onClick={handleRunEtl}
              disabled={runningEtl}
              className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-slate-800 disabled:opacity-50 transition"
            >
              {runningEtl ? (
                <div className="size-4 animate-spin rounded-full border-2 border-emerald-400 border-t-transparent" />
              ) : (
                <PlayCircle size={15} className="text-emerald-400" />
              )}
              <span>{runningEtl ? 'Memproses Pipeline...' : 'Jalankan Master ETL Pipeline'}</span>
            </button>
          </div>
        </div>

        {/* Section 1: Hero File Dropzone & Auto-ETL */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="border-b border-slate-100 pb-4 mb-5">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <Upload size={16} className="text-emerald-600" />
              Import Berkas Pemboran Baru (Excel / CSV)
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Dukungan format: <strong className="text-slate-700">.xlsx</strong>, <strong className="text-slate-700">.xls</strong>, atau <strong className="text-slate-700">.csv</strong> (Maksimal 100 MB per file).
            </p>
          </div>

          <form onSubmit={handleUpload} className="space-y-4">
            {/* Drag & Drop Box */}
            <div
              className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition cursor-pointer ${
                selectedFile
                  ? 'border-emerald-500 bg-emerald-50/40'
                  : 'border-slate-300 bg-slate-50/50 hover:border-emerald-400 hover:bg-emerald-50/20'
              }`}
              onClick={() => document.getElementById('file-upload-input')?.click()}
            >
              <input
                id="file-upload-input"
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    setSelectedFile(e.target.files[0]);
                    setUploadStatus(null);
                  }
                }}
              />

              <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-white shadow-md border border-slate-200 text-emerald-600">
                <FileSpreadsheet size={28} />
              </div>

              {selectedFile ? (
                <div>
                  <div className="flex items-center justify-center gap-2 text-sm font-bold text-slate-900">
                    <CheckCircle2 size={16} className="text-emerald-600" />
                    <span>{selectedFile.name}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 font-mono">
                    Ukuran Berkas: {(selectedFile.size / 1024).toFixed(1)} KB • Klik untuk mengganti berkas
                  </p>
                </div>
              ) : (
                <div>
                  <p className="text-sm font-bold text-slate-800">
                    Tarik dan lepaskan file Excel atau CSV ke sini, atau{' '}
                    <span className="text-emerald-600 hover:underline">pilih dari komputer</span>
                  </p>
                  <p className="mt-1.5 text-xs text-slate-500">
                    Sistem otomatis mendeteksi komoditas (Nikel / Bauksit), koordinat UTM WGS84, dan interval assay.
                  </p>
                </div>
              )}
            </div>

            {/* Checkbox Auto-Process & Action Button */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pt-1">
              <label className="flex items-center gap-2.5 cursor-pointer text-xs font-semibold text-slate-700 select-none">
                <input
                  type="checkbox"
                  checked={autoProcess}
                  onChange={(e) => setAutoProcess(e.target.checked)}
                  className="size-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300"
                />
                <span>Langsung olah otomatis dengan Python ETL ke SQL Server setelah unggah</span>
              </label>

              <button
                type="submit"
                disabled={!selectedFile || uploading}
                className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-xs font-bold text-white shadow-md hover:bg-emerald-700 disabled:opacity-50 transition"
              >
                {uploading ? (
                  <div className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                ) : (
                  <Sparkles size={15} />
                )}
                <span>
                  {uploading
                    ? 'Sedang Mengunggah & Memproses...'
                    : autoProcess
                    ? 'Unggah & Proses Otomatis'
                    : 'Unggah Berkas Saja'}
                </span>
              </button>
            </div>
          </form>

          {/* Upload Status Banner */}
          {uploadStatus && (
            <div
              className={`mt-4 flex items-center gap-2 rounded-xl p-3.5 text-xs font-medium border ${
                uploadStatus.success
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {uploadStatus.success ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
              )}
              <span>{uploadStatus.message}</span>
            </div>
          )}
        </div>

        {/* Section 2: Katalog Berkas Data Tambang yang Ada di Sistem */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <HardDrive size={16} className="text-emerald-600" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-800">
                  Katalog Berkas Data Tambang (CSV &amp; Excel di Sistem)
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Daftar berkas data kompilasi, assay, dan kontrol mutu yang tersimpan pada direktori server.
              </p>
            </div>

            {/* Search Box */}
            <div className="flex items-center gap-2">
              <div className="relative min-w-56">
                <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari nama berkas atau komoditas..."
                  value={fileSearch}
                  onChange={(e) => setFileSearch(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none"
                />
              </div>

              <button
                onClick={fetchSystemFiles}
                title="Muat Ulang Berkas"
                className="flex size-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-emerald-600 hover:bg-slate-50"
              >
                <RefreshCw size={13} className={filesLoading ? 'animate-spin text-emerald-600' : ''} />
              </button>
            </div>
          </div>

          {/* Files Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase font-bold tracking-wider text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3">Nama Berkas</th>
                  <th className="p-3">Tipe &amp; Komoditas</th>
                  <th className="p-3">Kategori Dataset</th>
                  <th className="p-3 text-right">Ukuran</th>
                  <th className="p-3">Waktu Modifikasi</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {filteredFiles.length > 0 ? (
                  filteredFiles.map((file, idx) => {
                    const isXlsx = file.fileType === 'XLSX' || file.fileType === 'XLS';
                    const isNickel = file.commodity.toLowerCase() === 'nikel';
                    return (
                      <tr key={idx} className="hover:bg-slate-50/80 transition">
                        <td className="p-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex size-7 shrink-0 items-center justify-center rounded-lg text-white font-mono font-bold text-[10px] ${
                                isXlsx ? 'bg-emerald-600' : 'bg-sky-600'
                              }`}
                            >
                              {file.fileType}
                            </span>
                            <span className="font-semibold text-slate-900 truncate max-w-xs" title={file.fileName}>
                              {file.fileName}
                            </span>
                          </div>
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              isNickel
                                ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                : file.commodity.toLowerCase() === 'bauksit'
                                ? 'bg-orange-50 text-orange-700 border border-orange-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {file.commodity}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600 font-normal">
                          {file.category}
                        </td>
                        <td className="p-3 text-right font-mono font-semibold text-slate-800">
                          {file.fileSize}
                        </td>
                        <td className="p-3 text-slate-500 text-[11px] font-mono">
                          {file.lastModified}
                        </td>
                        <td className="p-3">
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <span className="size-1.5 rounded-full bg-emerald-500" />
                            <span>Tersedia</span>
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <button
                            onClick={handleRunEtl}
                            disabled={runningEtl}
                            title="Proses berkas ini ke SQL Server"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 border border-emerald-200 hover:bg-emerald-600 hover:text-white transition disabled:opacity-50"
                          >
                            <PlayCircle size={12} />
                            <span>Proses ETL</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-slate-400">
                      {filesLoading ? 'Memuat katalog berkas...' : 'Tidak ada berkas yang sesuai dengan pencarian.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Live Terminal Log Console */}
        <div className="rounded-2xl border border-slate-900 bg-slate-950 p-5 text-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
            <div className="flex items-center gap-2">
              <Terminal size={16} className="text-emerald-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                Terminal Eksekusi Pipeline Python ETL (Real-Time)
              </h3>
            </div>

            <div className="flex items-center gap-2">
              {etlLogs && (
                <button
                  onClick={copyLogs}
                  className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition"
                >
                  <Copy size={12} />
                  <span>{copied ? 'Tersalin!' : 'Salin Log'}</span>
                </button>
              )}
              <span className="flex items-center gap-1.5 rounded-full bg-slate-800/80 px-2.5 py-0.5 text-[10px] font-mono text-emerald-400 border border-slate-700">
                <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>main_pipeline.py</span>
              </span>
            </div>
          </div>

          <pre className="h-64 overflow-y-auto rounded-xl bg-slate-900/90 p-4 font-mono text-xs leading-relaxed text-emerald-400/90 selection:bg-emerald-800 selection:text-white border border-slate-800">
            {etlLogs ||
              '> Sistem siap. Jalankan pipeline atau unggah file untuk melihat output eksekusi Python ETL...'}
          </pre>

          {etlStatus && (
            <div
              className={`mt-3 flex items-center gap-2 rounded-xl p-3 text-xs font-bold border ${
                etlStatus.success
                  ? 'border-emerald-800/60 bg-emerald-950/60 text-emerald-300'
                  : 'border-rose-800/60 bg-rose-950/60 text-rose-300'
              }`}
            >
              {etlStatus.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{etlStatus.message}</span>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
