'use client';
import React, { createContext, useContext, useState, useEffect, useLayoutEffect } from 'react';
import axios from 'axios';
import { useRouter } from 'next/navigation';

export interface User {
  userId: number;
  username: string;
  fullName: string;
  role: 'Admin' | 'User';
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  isAdmin: boolean;
  isUser: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// useLayoutEffect hanya di client; mencegah kedipan Navbar tanpa tombol Input Data.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const router = useRouter();

  useIsomorphicLayoutEffect(() => {
    // Restore session dari localStorage sebelum browser paint,
    // supaya Navbar tidak sempat render tanpa tombol Input Data.
    try {
      const savedToken = localStorage.getItem('geomin_token');
      const savedUser = localStorage.getItem('geomin_user');
      if (savedToken && savedUser) {
        setToken(savedToken);
        setUser(JSON.parse(savedUser));
      }
    } catch (e) {
      console.warn('Failed to restore auth session:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  const login = async (username: string, password: string) => {
    try {
      const res = await axios.post(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'}/api/auth/login`, {
        username,
        password
      });

      if (res.data.success && res.data.token) {
        setToken(res.data.token);
        setUser(res.data.user);
        localStorage.setItem('geomin_token', res.data.token);
        localStorage.setItem('geomin_user', JSON.stringify(res.data.user));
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
    setUser(null);
    setToken(null);
    localStorage.removeItem('geomin_token');
    localStorage.removeItem('geomin_user');
    router.push('/login');
  };

  const role = user?.role;
  const isAdmin = role === 'Admin';
  const isUser = role === 'User' || isAdmin;

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, isAdmin, isUser }}>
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
