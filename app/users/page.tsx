'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { useAuth } from '@/components/AuthContext';
import {
  Users,
  UserPlus,
  Pencil,
  ShieldCheck,
  Pickaxe,
  CheckCircle2,
  AlertCircle,
  X,
  Save,
  Building2,
  Power,
  RefreshCw,
  KeyRound
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const PROJECTS = ['PML', 'KNT', 'MLT', 'BEI'];

interface UserRow {
  UserID: number;
  Username: string;
  FullName: string;
  Role: 'Admin' | 'User';
  AllowedProjects: string[] | null;
  IsActive: boolean | number;
  LastLoginAt: string | null;
  CreatedAt: string | null;
}

const emptyForm = {
  username: '',
  fullName: '',
  role: 'User' as 'Admin' | 'User',
  password: '',
  projects: [] as string[],
  isActive: true
};

export default function UsersPage() {
  const { user, token, loading: authLoading, refreshUser } = useAuth();
  const router = useRouter();

  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const isAdmin = user?.role === 'Admin';

  const loadUsers = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API_BASE}/api/auth/users`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.data.success) setRows(res.data.data || []);
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || 'Gagal memuat daftar user.'
      });
    } finally {
      setLoading(false);
    }
  }, [token]);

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
    if (isAdmin && token) loadUsers();
  }, [isAdmin, token, loadUsers]);

  const resetForm = () => {
    setEditingId(null);
    setForm({ ...emptyForm });
    setMessage(null);
  };

  const startEdit = (row: UserRow) => {
    setEditingId(row.UserID);
    setForm({
      username: row.Username,
      fullName: row.FullName,
      role: row.Role,
      password: '',
      projects: row.AllowedProjects || [],
      isActive: Boolean(row.IsActive)
    });
    setMessage(null);
  };

  const toggleProject = (code: string) => {
    setForm((prev) => ({
      ...prev,
      projects: prev.projects.includes(code)
        ? prev.projects.filter((p) => p !== code)
        : [...prev.projects, code]
    }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (!form.fullName.trim()) {
      setMessage({ type: 'error', text: 'Nama lengkap wajib diisi.' });
      return;
    }
    if (!editingId && !form.username.trim()) {
      setMessage({ type: 'error', text: 'Username wajib diisi.' });
      return;
    }
    if (!editingId && form.password.length < 6) {
      setMessage({ type: 'error', text: 'Password minimal 6 karakter.' });
      return;
    }
    if (editingId && form.password && form.password.length < 6) {
      setMessage({ type: 'error', text: 'Password baru minimal 6 karakter.' });
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const payload: any = {
          fullName: form.fullName,
          role: form.role,
          allowedProjects: form.projects,
          isActive: form.isActive
        };
        if (form.password) payload.password = form.password;
        await axios.patch(`${API_BASE}/api/auth/users/${editingId}`, payload, {
          headers: { Authorization: `Bearer ${token}` }
        });
        setMessage({ type: 'ok', text: 'User berhasil diperbarui.' });
        if (editingId === user?.userId) refreshUser();
      } else {
        await axios.post(
          `${API_BASE}/api/auth/users`,
          {
            username: form.username.trim(),
            fullName: form.fullName.trim(),
            role: form.role,
            password: form.password,
            allowedProjects: form.projects,
            isActive: form.isActive
          },
          { headers: { Authorization: `Bearer ${token}` } }
        );
        setMessage({ type: 'ok', text: 'User baru berhasil dibuat.' });
      }
      resetForm();
      await loadUsers();
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || err.message || 'Gagal menyimpan user.'
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (row: UserRow) => {
    setMessage(null);
    try {
      await axios.patch(
        `${API_BASE}/api/auth/users/${row.UserID}`,
        { isActive: !Boolean(row.IsActive) },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      await loadUsers();
    } catch (err: any) {
      setMessage({
        type: 'error',
        text: err.response?.data?.message || 'Gagal mengubah status user.'
      });
    }
  };

  const fmtDate = (value: string | null) => {
    if (!value) return 'Belum pernah';
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toLocaleString('id-ID') : value;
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

  return (
    <main className="min-h-screen w-full bg-slate-100 p-3 lg:p-5 text-slate-800 antialiased">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md shadow-emerald-500/20">
              <Users size={20} />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-slate-900">Manajemen User &amp; Hak Akses</h1>
              <p className="text-xs text-slate-500">Tambah user, atur role, status aktif, dan proyek yang boleh diakses.</p>
            </div>
          </div>
          <button
            onClick={loadUsers}
            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin text-emerald-600' : ''} />
            <span className="hidden sm:inline">Muat Ulang</span>
          </button>
        </div>

        {message && (
          <div
            className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
              message.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {message.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
            <span>{message.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Form */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-1">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-bold text-slate-900">
              {editingId ? <Pencil size={16} className="text-emerald-600" /> : <UserPlus size={16} className="text-emerald-600" />}
              {editingId ? `Edit User #${editingId}` : 'Tambah User Baru'}
            </h2>

            <form onSubmit={submit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Username</label>
                <input
                  type="text"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  disabled={Boolean(editingId)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none disabled:opacity-60"
                  placeholder="contoh: budi"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Nama Lengkap</label>
                <input
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  placeholder="Nama lengkap user"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">
                  {editingId ? 'Password Baru (opsional)' : 'Password'}
                </label>
                <input
                  type="password"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  placeholder={editingId ? 'Kosongkan jika tidak diubah' : 'Minimal 6 karakter'}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-600">Role</label>
                <select
                  value={form.role}
                  onChange={(e) => setForm({ ...form, role: e.target.value as 'Admin' | 'User' })}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="User">User</option>
                  <option value="Admin">Admin</option>
                </select>
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-slate-600">
                  <Building2 size={12} /> Proyek Diizinkan
                </label>
                <div className="flex flex-wrap gap-2">
                  {PROJECTS.map((code) => {
                    const on = form.projects.includes(code);
                    return (
                      <button
                        type="button"
                        key={code}
                        onClick={() => toggleProject(code)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                          on
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {code}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  Tidak memilih proyek berarti akses ke semua proyek. Admin selalu akses semua.
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="size-4 rounded border-slate-300 text-emerald-600"
                />
                Akun aktif (bisa login)
              </label>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                >
                  {saving ? (
                    <div className="size-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  ) : (
                    <Save size={15} />
                  )}
                  <span>{editingId ? 'Simpan Perubahan' : 'Buat User'}</span>
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                  >
                    <X size={15} /> Batal
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Table */}
          <section className="rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h2 className="text-sm font-bold text-slate-900">Daftar User</h2>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                {rows.length} akun
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5">User</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Proyek</th>
                    <th className="px-4 py-2.5">Login Terakhir</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Memuat user...
                      </td>
                    </tr>
                  )}
                  {!loading && rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Belum ada user.
                      </td>
                    </tr>
                  )}
                  {rows.map((row) => {
                    const active = Boolean(row.IsActive);
                    const isSelf = row.UserID === user?.userId;
                    return (
                      <tr key={row.UserID} className={active ? 'hover:bg-slate-50/60' : 'bg-slate-50/80 opacity-70'}>
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{row.FullName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{row.Username}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.Role === 'Admin'
                                ? 'bg-purple-50 text-purple-700 border border-purple-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {row.Role === 'Admin' ? <ShieldCheck size={11} /> : <Pickaxe size={11} />}
                            {row.Role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {row.Role === 'Admin' || !row.AllowedProjects || row.AllowedProjects.length === 0 ? (
                              <span className="text-[11px] text-slate-500">Semua</span>
                            ) : (
                              row.AllowedProjects.map((p) => (
                                <span
                                  key={p}
                                  className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 border border-sky-200"
                                >
                                  {p}
                                </span>
                              ))
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[11px] text-slate-600">{fmtDate(row.LastLoginAt)}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              active
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            <span className={`size-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => startEdit(row)}
                              title="Edit user"
                              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-emerald-700"
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              onClick={() => toggleActive(row)}
                              disabled={isSelf}
                              title={active ? 'Nonaktifkan' : 'Aktifkan'}
                              className={`rounded-lg border p-1.5 disabled:cursor-not-allowed disabled:opacity-40 ${
                                active
                                  ? 'border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              }`}
                            >
                              <Power size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
          <KeyRound size={12} />
          Password disimpan sebagai hash bcrypt. User nonaktif tidak bisa login. Admin selalu bisa melihat semua proyek.
        </p>
      </div>
    </main>
  );
}
