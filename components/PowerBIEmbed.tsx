'use client';
import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { ExternalLink, Maximize2, Minimize2, RefreshCw, Settings, ShieldCheck, AlertCircle } from 'lucide-react';

export default function PowerBIEmbed({ defaultUrl }: { defaultUrl?: string }) {
  const [embedUrl, setEmbedUrl] = useState<string>(
    defaultUrl || process.env.NEXT_PUBLIC_POWERBI_EMBED_URL || ''
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [showConfig, setShowConfig] = useState(false);
  const [tempUrl, setTempUrl] = useState(embedUrl);

  useEffect(() => {
    // Fetch embed configuration from backend if available
    const fetchConfig = async () => {
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('geomin_token') : null;
        const res = await axios.get(
          `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'}/api/embed-token`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} }
        );
        if (res.data?.embedUrl) {
          setEmbedUrl(res.data.embedUrl);
          setTempUrl(res.data.embedUrl);
        }
      } catch (e) {
        console.warn('Using default Power BI Embed URL:', e);
      }
    };
    fetchConfig();
  }, []);

  const handleReload = () => {
    setIframeKey((prev) => prev + 1);
  };

  const handleSaveConfig = () => {
    setEmbedUrl(tempUrl);
    setShowConfig(false);
    handleReload();
  };

  return (
    <div
      className={`flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm transition-all ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none border-0' : 'h-[650px] w-full'
      }`}
    >
      {/* Power BI Toolbar */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-lg bg-amber-500 text-white font-black text-xs shadow-xs">
            PBI
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-800">
              Power BI Embedded Service Report
            </h3>
            <p className="text-[10px] text-slate-500 font-mono">
              Microsoft Power BI Web Engine
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowConfig(!showConfig)}
            title="Konfigurasi URL Embed"
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-xs"
          >
            <Settings size={13} />
            <span className="hidden sm:inline">Konfigurasi URL</span>
          </button>

          <button
            onClick={handleReload}
            title="Muat Ulang Report"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 shadow-xs"
          >
            <RefreshCw size={14} />
          </button>

          <button
            onClick={() => setIsFullscreen(!isFullscreen)}
            title={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen'}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 shadow-xs"
          >
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <a
            href={embedUrl}
            target="_blank"
            rel="noreferrer"
            title="Buka di Tab Baru"
            className="flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 shadow-xs"
          >
            <ExternalLink size={13} />
            <span className="hidden sm:inline">Buka Langsung</span>
          </a>
        </div>
      </div>

      {/* URL Config Bar */}
      {showConfig && (
        <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50/70 p-3 text-xs">
          <span className="font-semibold text-amber-900 shrink-0">Embed URL:</span>
          <input
            type="text"
            value={tempUrl}
            onChange={(e) => setTempUrl(e.target.value)}
            className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:border-amber-500"
            placeholder="https://app.powerbi.com/view?r=..."
          />
          <button
            onClick={handleSaveConfig}
            className="rounded-md bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700"
          >
            Terapkan
          </button>
          <button
            onClick={() => setShowConfig(false)}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-100"
          >
            Tutup
          </button>
        </div>
      )}

      {/* iFrame Container */}
      <div className="relative flex flex-1 items-center justify-center bg-slate-100 overflow-hidden p-6">
        {embedUrl ? (
          <iframe
            key={iframeKey}
            title="Geomin Power BI Embedded Report"
            src={embedUrl}
            className="h-full w-full border-0"
            allowFullScreen={true}
            loading="lazy"
          />
        ) : (
          <div className="max-w-md text-center text-sm text-slate-600">
            <p className="font-semibold text-slate-800">Power BI belum dikonfigurasi.</p>
            <p className="mt-2">
              Isi <code className="rounded bg-slate-200 px-1 py-0.5">NEXT_PUBLIC_POWERBI_EMBED_URL</code> di
              frontend atau <code className="rounded bg-slate-200 px-1 py-0.5">POWERBI_EMBED_URL</code> di backend.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
