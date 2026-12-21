import React, { useEffect, useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { authApi } from '../api/auth.api';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { useTheme } from '../hooks/useTheme';

const navItems = [
  { name: 'Dashboard', path: '/' },
  { name: 'Body Comp', path: '/body-composition' },
  { name: 'Workouts', path: '/workouts' },
  { name: 'Nutrition', path: '/nutrition' },
];

function isNavActive(pathname: string, path: string) {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

const AppLayout: React.FC = () => {
  const location = useLocation();
  const { logout, user, isDemo } = useAuthStore();
  const { theme, toggleTheme } = useTheme();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } catch {
      // Clear local session regardless of server response
    } finally {
      logout();
    }
  };

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [mobileNavOpen]);

  const navClass = (path: string) =>
    isNavActive(location.pathname, path) ? 'nav-link-active' : 'nav-link';

  const sidebarContent = (
    <>
      <div className="flex h-16 items-center px-5 border-b border-surface-200 dark:border-surface-800">
        <Link to="/" className="text-xl font-bold tracking-tight text-surface-900 dark:text-surface-100">
          Physiq<span className="text-brand-600 dark:text-brand-400">Lab</span>
        </Link>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => (
          <Link key={item.name} to={item.path} className={navClass(item.path)}>
            {item.name}
          </Link>
        ))}
      </nav>
      <div className="border-t border-surface-200 p-3 dark:border-surface-800">
        <Link
          to="/profile"
          className="mb-2 flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-900 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-100 text-sm font-semibold text-surface-700 dark:bg-surface-800 dark:text-surface-200">
            {user?.name?.[0]?.toUpperCase() || 'U'}
          </div>
          <span className="truncate">{user?.name || 'Profile'}</span>
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full rounded-xl px-3 py-2 text-left text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-surface-800"
        >
          Logout
        </button>
      </div>
    </>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-surface-50 text-surface-900 dark:bg-surface-950 dark:text-surface-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-surface-200 bg-white dark:border-surface-800 dark:bg-surface-900 md:flex">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-surface-950/40 backdrop-blur-[2px]"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="absolute inset-y-0 left-0 flex w-[min(18rem,85vw)] flex-col bg-white shadow-xl animate-slide-in dark:bg-surface-900">
            <div className="flex items-center justify-between border-b border-surface-200 px-4 dark:border-surface-800">
              <span className="py-4 text-lg font-bold tracking-tight">
                Physiq<span className="text-brand-600 dark:text-brand-400">Lab</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="rounded-lg p-2 text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800"
                aria-label="Close menu"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex flex-1 flex-col overflow-hidden">{sidebarContent}</div>
          </aside>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-surface-200 bg-surface-50/95 px-4 backdrop-blur-xl dark:border-surface-800 dark:bg-surface-950/95 sm:h-16 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-surface-600 hover:bg-surface-100 md:hidden dark:text-surface-300 dark:hover:bg-surface-800"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <span className="text-base font-bold tracking-tight md:hidden">
              Physiq<span className="text-brand-600 dark:text-brand-400">Lab</span>
            </span>
          </div>
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-800 dark:text-surface-400 dark:hover:bg-surface-800 dark:hover:text-surface-100"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {theme === 'dark' ? (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0z"
                  />
                </svg>
              ) : (
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21.752 15.002A9.72 9.72 0 0118 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 003 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 009.002-5.998z"
                  />
                </svg>
              )}
            </button>
            <NotificationBell />
          </div>
        </header>
        {isDemo && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-500/30 bg-brand-600/10 px-4 py-2 text-xs text-brand-800 dark:text-brand-200 sm:px-6">
            <p className="font-medium">
              <span className="font-bold">Interactive Demo Mode</span> — Exploring 90 days of synthetic workout, body composition, and nutrition data (read-only).
            </p>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-brand-500/40 bg-white/80 px-2.5 py-1 text-[11px] font-bold text-brand-700 hover:bg-white dark:bg-surface-900 dark:text-brand-300 dark:hover:bg-surface-800 cursor-pointer"
            >
              Exit Demo
            </button>
          </div>
        )}
        <div className="p-4 sm:p-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
};

export default AppLayout;
