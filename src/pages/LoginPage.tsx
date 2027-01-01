import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, KeyRound, Smartphone } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuthStore, type AuthUser, type StorePublicSettings } from '../store/useAuthStore';
import { Numpad } from '../components/common/Numpad';
import { useI18n } from '../i18n';

interface PosUserSummary {
  id: number;
  full_name: string;
  username: string;
  role: 'owner' | 'manager' | 'cashier';
}

export function LoginPage() {
  const { t, locale, setLocale } = useI18n();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const setSettings = useAuthStore((s) => s.setSettings);
  const storeName = useAuthStore((s) => s.settings.store_name);

  const [tab, setTab] = useState<'pin' | 'password'>('pin');
  const [users, setUsers] = useState<PosUserSummary[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<number | undefined>(undefined);
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [apiOffline, setApiOffline] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ settings: StorePublicSettings }>('/settings/public')
      .then((res) => {
        if (res?.settings) setSettings(res.settings);
        setApiOffline(false);
      })
      .catch(() => {
        setApiOffline(true);
      });

    apiFetch<{ users: PosUserSummary[] }>('/auth/pos-users')
      .then((res) => setUsers(Array.isArray(res?.users) ? res.users : []))
      .catch(() => {});
  }, [setSettings]);

  const handlePinLogin = async () => {
    if (pin.length < 4) return;
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({ pin, userId: selectedUserId }),
      });
      setSession(res.token, res.user);
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setSession(res.token, res.user);
      navigate(res.user.role === 'cashier' ? '/' : '/manager');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur de connexion');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--kaiss-canvas)] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-6 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--kaiss-ink)] text-white flex items-center justify-center font-extrabold text-lg">
              K
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-[var(--kaiss-ink)]">
                {storeName}
              </h1>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">{t.login.title}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLocale(locale === 'fr' ? 'en' : 'fr')}
            className="px-2.5 py-1 rounded-full border border-[var(--kaiss-border)] text-xs font-bold text-[var(--kaiss-ink-muted)] hover:bg-slate-50 cursor-pointer"
          >
            {locale.toUpperCase()}
          </button>
        </div>

        {apiOffline && (
          <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            Mode aperçu statique : le serveur local SQLite (127.0.0.1:4321) n’est pas connecté à cette URL.
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 mb-5">
          <button
            type="button"
            onClick={() => {
              setTab('pin');
              setError(null);
            }}
            className={`h-11 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer ${
              tab === 'pin'
                ? 'bg-[var(--kaiss-accent)] border-[var(--kaiss-accent)] text-white'
                : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            {t.login.pinTab}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('password');
              setError(null);
            }}
            className={`h-11 rounded-lg border text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer ${
              tab === 'password'
                ? 'bg-[var(--kaiss-accent)] border-[var(--kaiss-accent)] text-white'
                : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            {t.login.managerTab}
          </button>
        </div>

        {tab === 'pin' ? (
          <div className="space-y-4">
            {users.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedUserId(undefined)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                    selectedUserId === undefined
                      ? 'bg-[var(--kaiss-primary-soft)] border-[var(--kaiss-primary)] text-[var(--kaiss-primary)]'
                      : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
                  }`}
                >
                  Auto
                </button>
                {users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setSelectedUserId(u.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                      selectedUserId === u.id
                        ? 'bg-[var(--kaiss-primary-soft)] border-[var(--kaiss-primary)] text-[var(--kaiss-primary)]'
                        : 'border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
                    }`}
                  >
                    {u.full_name}
                  </button>
                ))}
              </div>
            )}

            <div className="text-center">
              <p className="text-xs text-[var(--kaiss-ink-muted)] mb-2">{t.login.enterPin}</p>
              <div className="flex justify-center gap-3 my-2">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <div
                    key={i}
                    className={`w-3.5 h-3.5 rounded-full border ${
                      i < pin.length
                        ? 'bg-[var(--kaiss-ink)] border-[var(--kaiss-ink)]'
                        : 'border-[var(--kaiss-border)]'
                    }`}
                  />
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 text-center">
                {error}
              </div>
            )}

            <Numpad
              value={pin}
              onChange={setPin}
              maxLength={6}
              onSubmit={loading ? undefined : handlePinLogin}
            />
          </div>
        ) : (
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                {t.login.username}
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="owner / manager"
                className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm bg-[var(--kaiss-canvas)]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--kaiss-ink-muted)] mb-1">
                {t.login.password}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-12 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm bg-[var(--kaiss-canvas)]"
              />
            </div>
            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 rounded-lg bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] text-white font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              {t.login.submit}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-[11px] text-[var(--kaiss-subtle)]">
          Démo : Caissier PIN <span className="font-num font-bold">2222</span> · Responsable PIN{' '}
          <span className="font-num font-bold">1111</span> · Propriétaire PIN{' '}
          <span className="font-num font-bold">0000</span>
        </p>
      </div>
    </div>
  );
}
