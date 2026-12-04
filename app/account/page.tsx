'use client';
import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { useAuth } from '@/components/AuthContext';
import {
  KeyRound,
  ShieldCheck,
  User as UserIcon,
  Lock,
  CheckCircle2,
  AlertCircle,
  Building2,
  RefreshCw
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

export default function AccountPage() {
  const { user, token, loading: authLoading, refreshUser } = useAuth();
  const router = useRouter();

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.push('/login');
  }, [authLoading, user, router]);

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (!oldPassword || !newPassword) {
      setMessage({ type: 'error', text: 'Password lama dan password baru wajib diisi.' });
      return;
    }
    if (newPassword.length < 6) {
      setMessage({ type: 'error', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage({ type: 'error', text: 'Konfirmasi password tidak cocok.' });
      return;
    }

    setSaving(true);
    try {
      const res = await axios.post(
        `${API_BASE}/api/auth/change-password`,
        { oldPassword, newPassword },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setMessage({ type: 'ok', text: res.data?.message || 'Password berhasil diubah.' });
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Gagal mengubah password.'
      });
    } finally {
      setSaving(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-slate-500">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <div className="size-5 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <span>Memeriksa sesi...</span>
        </div>
      </div>
    );
  }

  return (
    <main className="min-h-screen w-full bg-slate-100 p-3 lg:p-5 text-slate-800 antialiased">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
              <KeyRound size={20} />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-slate-900">Akun Saya</h1>
              <p className="text-xs text-slate-500">Informasi profil, hak akses proyek, dan ubah password.</p>
            </div>
          </div>
          <button
            onClick={() => refreshUser()}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={14} />
            <span className="hidden sm:inline">Muat Ulang</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
              <UserIcon size={16} className="text-emerald-600" /> Profil
            </h2>
            <dl className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Nama Lengkap</dt>
                <dd className="font-semibold text-slate-900">{user?.fullName}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Username</dt>
                <dd className="font-mono font-semibold text-slate-900">{user?.username}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
                <dt className="text-slate-500">Role</dt>
                <dd>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${
                      user?.role === 'Admin'
                        ? 'bg-purple-50 text-purple-700 border border-purple-200'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    }`}
                  >
                    <ShieldCheck size={12} />
                    {user?.role}
                  </span>
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3">
                <dt className="flex items-center gap-1 text-slate-500">
                  <Building2 size={13} /> Proyek
                </dt>
                <dd className="text-right font-semibold text-slate-900">
                  {user?.role === 'Admin' || !user?.allowedProjects || user.allowedProjects.length === 0
                    ? 'Semua Proyek'
                    : user.allowedProjects.join(', ')}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
              <Lock size={16} className="text-emerald-600" /> Ubah Password
            </h2>

            {message && (
              <div
                className={`mb-3 flex items-center gap-2 rounded-xl border p-3 text-xs ${
                  message.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {message.type === 'ok' ? (
                  <CheckCircle2 size={15} className="shrink-0" />
                ) : (
                  <AlertCircle size={15} className="shrink-0" />
                )}
                <span>{message.text}</span>
              </div>
            )}

            <form onSubmit={submitPassword} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Password Lama
                </label>
                <input
                  type="password"
                  value={oldPassword}
                  onChange={(e) => setOldPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  placeholder="••••••••"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Password Baru
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  placeholder="Minimal 6 karakter"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Konfirmasi Password Baru
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  placeholder="Ulangi password baru"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <div className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                    <span>Menyimpan...</span>
                  </>
                ) : (
                  <>
                    <KeyRound size={15} />
                    <span>Simpan Password Baru</span>
                  </>
                )}
              </button>
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}
