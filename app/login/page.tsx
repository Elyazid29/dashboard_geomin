'use client';
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthContext';
import {
  Layers,
  Lock,
  User as UserIcon,
  ShieldCheck,
  Pickaxe,
  AlertCircle,
  ArrowRight,
  Database,
  CheckCircle2
} from 'lucide-react';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [debug, setDebug] = useState('');
  const { login, user } = useAuth();
  const router = useRouter();

  // Baru pindah setelah state user benar-benar tersimpan, supaya tidak
  // terpantul balik ke /login karena guard dashboard membaca user masih null.
  useEffect(() => {
    if (user) router.replace('/dashboard');
  }, [user, router]);

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!username || !password) {
      setError('Harap isi username dan password.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const result = await login(username, password);
      setDebug(`hasil login: success=${String(result.success)} msg=${result.message || ''}`);
      if (result.success) {
        const stored = typeof window !== 'undefined'
          ? (localStorage.getItem('geomin_token') || document.cookie.includes('geomin_token='))
          : false;
        setDebug(`login sukses, token tersimpan=${String(!!stored)}, mengalihkan...`);
        if (!stored) {
          setError('Login berhasil tapi token tidak tersimpan di browser. Coba nonaktifkan mode private/extension, lalu ulangi.');
          setLoading(false);
          return;
        }
        setError('');
        window.location.href = '/dashboard';
        setTimeout(() => { window.location.replace('/dashboard'); }, 300);
        setTimeout(() => { window.location.assign('/dashboard'); }, 800);
        return;
      } else {
        setError(result.message || 'Login gagal.');
      }
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan sistem.');
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 p-4 text-slate-800 antialiased">
      <div className="w-full max-w-md">
        {/* Brand Header */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-400 text-white shadow-xl shadow-emerald-500/30">
            <Layers size={32} />
          </div>
          <h1 className="text-2xl font-black tracking-tight text-white">Geomin</h1>
          <p className="mt-1 text-xs text-slate-400">
            Sistem Informasi Spasial Titik Bor &amp; Embedded Power BI
          </p>
        </div>

        {/* Login Card */}
        <div className="overflow-hidden rounded-3xl border border-slate-700/60 bg-white/95 p-7 shadow-2xl backdrop-blur-md">
          <div className="mb-6 border-b border-slate-100 pb-4">
            <h2 className="text-base font-bold text-slate-900">Autentikasi Pengguna (RBAC)</h2>
            <p className="text-xs text-slate-500">
              Masuk dengan akun terdaftar untuk mengakses hak akses modul.
            </p>
          </div>

          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 animate-shake">
              <AlertCircle size={15} className="shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}
          <div id="login-debug" className="mb-3 text-center text-xs font-semibold text-emerald-700">{debug}</div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Username
              </label>
              <div className="relative">
                <UserIcon size={16} className="absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin / user"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none transition"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                Kata Sandi
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-3 text-slate-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none transition"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-600/30 transition hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50"
            >
              {loading ? (
                <>
                  <div className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Memverifikasi...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Dashboard</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Credentials Buttons */}
          <div className="mt-6 border-t border-slate-100 pt-5">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Pilih Akun Demo (1-Click Fill):
              </span>
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-mono text-emerald-700">
                Role-Based
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => quickFill('admin', 'admin123')}
                className="flex flex-col items-center justify-center rounded-xl border border-purple-200 bg-purple-50/70 p-2 text-center transition hover:bg-purple-100 hover:border-purple-300"
              >
                <ShieldCheck size={16} className="text-purple-600 mb-0.5" />
                <strong className="text-xs text-purple-900">Admin</strong>
                <span className="text-[10px] text-purple-600 font-mono">Full Access</span>
              </button>

              <button
                type="button"
                onClick={() => quickFill('user', 'user123')}
                className="flex flex-col items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50/70 p-2 text-center transition hover:bg-emerald-100 hover:border-emerald-300"
              >
                <Pickaxe size={16} className="text-emerald-600 mb-0.5" />
                <strong className="text-xs text-emerald-900">User</strong>
                <span className="text-[10px] text-emerald-600 font-mono">Input &amp; Dashboard</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer info */}
        <div className="mt-5 text-center text-xs text-slate-400">
          <p className="flex items-center justify-center gap-1.5">
            <Database size={12} className="text-emerald-400" />
            <span>Koneksi database: <strong>geomin</strong></span>
          </p>
          <p className="mt-1 text-[10px] text-slate-500">build 2026-12-07 rev6</p>
        </div>
      </div>
    </div>
  );
}
