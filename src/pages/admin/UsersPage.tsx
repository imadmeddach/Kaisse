import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useAuthStore } from '../../store/useAuthStore';

interface UserRow {
  id: number;
  full_name: string;
  username: string;
  role: 'owner' | 'manager' | 'cashier';
  is_active: number;
}

export function UsersPage() {
  const currentUser = useAuthStore((s) => s.user);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [form, setForm] = useState({ fullName: '', username: '', role: 'cashier', pin: '', password: '' });
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const res = await apiFetch<{ users: UserRow[] }>('/users');
    setUsers(res.users);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ fullName: '', username: '', role: 'cashier', pin: '', password: '' });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
  };

  const toggleActive = async (u: UserRow) => {
    await apiFetch(`/users/${u.id}`, {
      method: 'PUT',
      body: JSON.stringify({ isActive: u.is_active === 1 ? 0 : 1 }),
    });
    load();
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Équipe &amp; Codes PIN</h2>

      <form
        onSubmit={add}
        className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-2.5"
      >
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            placeholder="Nom complet"
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
          <input
            type="text"
            required
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
            placeholder="Identifiant"
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
          <select
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value })}
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          >
            <option value="cashier">Caissier</option>
            {currentUser?.role === 'owner' && <option value="manager">Responsable</option>}
          </select>
          <input
            type="text"
            required
            pattern="\d{4,6}"
            value={form.pin}
            onChange={(e) => setForm({ ...form, pin: e.target.value })}
            placeholder="PIN (4-6 chiffres)"
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm font-num"
          />
        </div>
        {form.role === 'manager' && (
          <input
            type="password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="Mot de passe accès mobile"
            className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
        <button
          type="submit"
          className="w-full h-11 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold text-sm cursor-pointer"
        >
          Créer utilisateur
        </button>
      </form>

      <div className="space-y-2">
        {users.map((u) => (
          <div
            key={u.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 py-3 flex items-center justify-between"
          >
            <div>
              <p className="font-semibold text-sm">{u.full_name}</p>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">
                @{u.username} · {u.role}
              </p>
            </div>
            {u.role !== 'owner' && (
              <button
                type="button"
                onClick={() => toggleActive(u)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                  u.is_active === 1
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {u.is_active === 1 ? 'Actif' : 'Désactivé'}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
