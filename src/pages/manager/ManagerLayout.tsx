import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Lock,
  Receipt,
  UtensilsCrossed,
  Settings,
  ArrowLeft,
  LogOut,
} from 'lucide-react';
import { apiFetch } from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';
import { IntegrityBadge } from '../../components/common/IntegrityBadge';
import { useI18n } from '../../i18n';

export function ManagerLayout() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { settings, logout } = useAuthStore();
  const [integrity, setIntegrity] = useState<{
    valid: boolean;
    brokenAt?: { type: string; receiptNumber?: number } | null;
  }>({ valid: true });

  useEffect(() => {
    apiFetch<{ valid: boolean; brokenAt?: { type: string; receiptNumber?: number } | null }>(
      '/integrity/verify',
    )
      .then(setIntegrity)
      .catch(() => {});
  }, []);

  const navItems = [
    { to: '/manager', end: true, label: t.manager.live, icon: Activity },
    { to: '/manager/shifts', end: false, label: t.manager.shifts, icon: Lock },
    { to: '/manager/orders', end: false, label: t.manager.orders, icon: Receipt },
    { to: '/manager/menu', end: false, label: t.manager.menu, icon: UtensilsCrossed },
    { to: '/manager/settings', end: false, label: t.manager.settings, icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-[var(--kaiss-canvas)] pb-20">
      <header className="sticky top-0 z-30 border-b border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              to="/"
              className="w-9 h-9 rounded-lg border border-[var(--kaiss-border)] flex items-center justify-center shrink-0 hover:bg-slate-50"
              title="Retour Caisse"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="font-extrabold text-sm truncate">{settings.store_name}</p>
              <p className="text-[11px] text-[var(--kaiss-ink-muted)]">Manager Mobile</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <IntegrityBadge valid={integrity.valid} brokenAt={integrity.brokenAt} />
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="w-9 h-9 rounded-lg border border-[var(--kaiss-border)] flex items-center justify-center text-[var(--kaiss-ink-muted)] hover:text-red-600 cursor-pointer"
              title="Déconnexion"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-4">
        <Outlet />
      </main>

      <nav className="fixed bottom-0 inset-x-0 z-30 border-t border-[var(--kaiss-border)] bg-[var(--kaiss-surface)]">
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `py-2.5 flex flex-col items-center gap-1 text-[11px] font-semibold ${
                    isActive ? 'text-[var(--kaiss-primary)]' : 'text-[var(--kaiss-ink-muted)]'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
