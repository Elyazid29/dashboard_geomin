'use client';
import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from './AuthContext';
import {
  Layers,
  LayoutDashboard,
  FileSpreadsheet,
  LogOut,
  User as UserIcon,
  ShieldCheck,
  Pickaxe,
  Database,
  ExternalLink,
  Activity,
  Users,
  KeyRound
} from 'lucide-react';

export default function Navbar() {
  const { user, logout, isAdmin, isUser } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  if (!user && pathname === '/login') {
    return null;
  }

  const roleBadge = () => {
    switch (user?.role) {
      case 'Admin':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-2.5 py-0.5 text-xs font-semibold text-purple-700 border border-purple-200">
            <ShieldCheck size={13} className="text-purple-600" />
            Admin
          </span>
        );
      case 'User':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 border border-emerald-200">
            <Pickaxe size={13} className="text-emerald-600" />
            User
          </span>
        );
      default:
        return null;
    }
  };

  const handleNavClick = (href: string, e: React.MouseEvent<HTMLAnchorElement>) => {
    const isActive =
      href === '/dashboard' ? pathname === '/dashboard' || pathname === '/' : pathname === href;

    if (isActive) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Fallback: kalau client router tidak berpindah dalam 1,2 detik, paksa navigasi penuh.
    const startPath = window.location.pathname;
    window.setTimeout(() => {
      if (window.location.pathname === startPath) {
        window.location.assign(href);
      }
    }, 1200);
  };

  return (
    <header className="sticky top-0 z-40 flex shrink-0 items-center justify-between border-b border-slate-200 bg-white/95 px-5 py-2.5 shadow-sm backdrop-blur">
      {/* Brand & Title */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => router.push('/dashboard')}
          className="flex cursor-pointer items-center gap-2.5 text-left focus:outline-none"
        >
          <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-700 to-teal-500 text-white shadow-md shadow-emerald-500/20">
            <Layers size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-black tracking-tight text-slate-900">Geomin</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-600 border">v2.6</span>
            </div>
            <p className="text-[11px] text-slate-500 hidden sm:block">Antigravity Integrated Drillhole &amp; Power BI Hub</p>
          </div>
        </button>
      </div>

      {/* Main Navigation Links */}
      <nav className="flex items-center gap-1.5">
        <Link
          href="/dashboard"
          onClick={(e) => handleNavClick('/dashboard', e)}
          aria-current={pathname === '/dashboard' || pathname === '/' ? 'page' : undefined}
          className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition active:scale-95 ${
            pathname === '/dashboard' || pathname === '/'
              ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <LayoutDashboard size={15} />
          <span>Dashboard &amp; Power BI</span>
        </Link>

        {isUser && (
          <Link
            href="/input-data"
            onClick={(e) => handleNavClick('/input-data', e)}
            aria-current={pathname === '/input-data' ? 'page' : undefined}
            className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition active:scale-95 ${
              pathname === '/input-data'
                ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet size={15} />
            <span>Input Data &amp; Sync ETL</span>
          </Link>
        )}

        {isAdmin && (
          <>
            <Link
              href="/users"
              onClick={(e) => handleNavClick('/users', e)}
              aria-current={pathname === '/users' ? 'page' : undefined}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition active:scale-95 ${
                pathname === '/users'
                  ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Users size={15} />
              <span>Users</span>
            </Link>
            <Link
              href="/monitoring"
              onClick={(e) => handleNavClick('/monitoring', e)}
              aria-current={pathname === '/monitoring' ? 'page' : undefined}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition active:scale-95 ${
                pathname === '/monitoring'
                  ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Activity size={15} />
              <span>Monitoring</span>
            </Link>
          </>
        )}

        <Link
          href="/account"
          onClick={(e) => handleNavClick('/account', e)}
          aria-current={pathname === '/account' ? 'page' : undefined}
          className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold no-underline transition active:scale-95 ${
            pathname === '/account'
              ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <KeyRound size={15} />
          <span>Akun</span>
        </Link>
      </nav>

      {/* Right controls: User Profile & Actions */}
      <div className="flex items-center gap-3">
        {/* System Online Badge */}
        <div className="hidden lg:flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 border border-slate-200">
          <span className="relative flex size-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex size-2 rounded-full bg-emerald-500"></span>
          </span>
          <Database size={12} className="text-slate-500" />
          <span>SQL Server geomin: <strong className="text-emerald-700">Online</strong></span>
        </div>

        {user ? (
          <div className="flex items-center gap-3 border-l border-slate-200 pl-3">
            <div className="hidden md:flex flex-col items-end text-right">
              <span className="text-xs font-bold text-slate-800 leading-tight">{user.fullName}</span>
              <div className="mt-0.5">{roleBadge()}</div>
            </div>

            <button
              onClick={logout}
              title="Logout"
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        ) : (
          <button
            onClick={() => router.push('/login')}
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            Masuk / Login
          </button>
        )}
      </div>
    </header>
  );
}
