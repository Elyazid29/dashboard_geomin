'use client';
import React, { createContext, useContext, useState, useEffect, useLayoutEffect } from 'react';
import axios from 'axios';
import { useRouter } from 'next/navigation';

export interface User {
  userId: number;
  username: string;
  fullName: string;
  role: 'Admin' | 'User';
  allowedProjects?: string[] | null;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  isAdmin: boolean;
  isUser: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

const TOKEN_STORAGE_KEY = 'geomin_token';
const USER_STORAGE_KEY = 'geomin_user';

// Cadangan sesi: localStorage bisa diblokir/korup di sebagian profil browser.
// Cookie non-HttpOnly dipakai sebagai fallback agar token tetap terbaca.
function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const found = document.cookie.split('; ').find((row) => row.startsWith(prefix));
  return found ? decodeURIComponent(found.slice(prefix.length)) : null;
}

function writeCookie(name: string, value: string) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=86400; SameSite=Lax`;
}

function deleteCookie(name: string) {
  if (typeof document === 'undefined') return;
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

function readStoredToken(): string | null {
  try {
    const fromStorage = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (fromStorage) return fromStorage;
  } catch {
    // localStorage bisa diblokir; lanjut ke cookie.
  }
  return readCookie(TOKEN_STORAGE_KEY);
}

function readStoredUser(): User | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(USER_STORAGE_KEY);
  } catch {
    raw = null;
  }
  raw = raw || readCookie(USER_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

// useLayoutEffect hanya di client; mencegah kedipan Navbar tanpa tombol Input Data.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const router = useRouter();

  const storeUser = (nextUser: User) => {
    setUser(nextUser);
    const serialized = JSON.stringify(nextUser);
    try {
      localStorage.setItem(USER_STORAGE_KEY, serialized);
    } catch {
      // Abaikan; cookie tetap menyimpan cadangan.
    }
    writeCookie(USER_STORAGE_KEY, serialized);
  };

  const clearSession = () => {
    setUser(null);
    setToken(null);
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
    } catch {
      // Abaikan.
    }
    deleteCookie(TOKEN_STORAGE_KEY);
    deleteCookie(USER_STORAGE_KEY);
  };

  const refreshUser = async () => {
    const activeToken = token || readStoredToken();
    if (!activeToken) return;
    try {
      const res = await axios.get(`${API_BASE}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${activeToken}`,
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache'
        },
        params: { _: Date.now() }
      });
      // Jangan timpa sesi baru jika user login saat refresh lama masih berjalan.
      if (readStoredToken() !== activeToken) return;
      if (res.data.success && res.data.user) {
        storeUser(res.data.user);
      }
    } catch (err: any) {
      // Abaikan respons lama. Sesi yang sedang dipakai mungkin sudah token baru.
      if (readStoredToken() !== activeToken) return;
      const status = err.response?.status;
      if (status === 401 || status === 403) {
        clearSession();
        router.push('/login');
      }
    }
  };

  useIsomorphicLayoutEffect(() => {
    // Restore session dari localStorage / cookie sebelum browser paint,
    // supaya Navbar tidak sempat render tanpa tombol Input Data.
    const savedToken = readStoredToken();
    if (savedToken) setToken(savedToken);

    const savedUser = readStoredUser();
    if (savedUser) setUser(savedUser);
    setLoading(false);

    if (savedToken) {
      // Sinkronkan role, status aktif, dan hak akses proyek dari server.
      refreshUser();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const login = async (username: string, password: string) => {
    try {
      const res = await axios.post(`${API_BASE}/api/auth/login`, {
        username,
        password
      });

      if (res.data.success && res.data.token) {
        const serializedUser = JSON.stringify(res.data.user);
        try {
          localStorage.setItem(TOKEN_STORAGE_KEY, res.data.token);
          localStorage.setItem(USER_STORAGE_KEY, serializedUser);
        } catch {
          // Abaikan; cookie di bawah tetap menjadi cadangan.
        }
        writeCookie(TOKEN_STORAGE_KEY, res.data.token);
        writeCookie(USER_STORAGE_KEY, serializedUser);
        setToken(res.data.token);
        setUser(res.data.user);
        // Hard redirect: paling andal untuk profil browser yang bermasalah
        // dengan localStorage/state React. Token sudah tersimpan di atas.
        if (typeof window !== 'undefined') {
          window.location.assign('/dashboard');
        }
        return { success: true, message: res.data.message };
      } else {
        return { success: false, message: res.data.message || 'Login gagal' };
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Gagal menghubungi server autentikasi.';
      return { success: false, message: msg };
    }
  };

  const logout = () => {
    clearSession();
    router.push('/login');
  };

  const role = user?.role;
  const isAdmin = role === 'Admin';
  const isUser = role === 'User' || isAdmin;

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, refreshUser, isAdmin, isUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
