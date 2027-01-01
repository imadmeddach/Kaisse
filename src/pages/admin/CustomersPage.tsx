import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiFetch } from '../../api/client';

interface Customer {
  id: number;
  full_name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
}

export function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState({ fullName: '', phone: '', notes: '' });

  const load = async () => {
    const res = await apiFetch<{ customers: Customer[] }>('/customers');
    setCustomers(res.customers);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/customers', {
      method: 'POST',
      body: JSON.stringify(form),
    });
    setForm({ fullName: '', phone: '', notes: '' });
    load();
  };

  const softDelete = async (id: number) => {
    await apiFetch(`/customers/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Clients (CRM)</h2>

      <form
        onSubmit={add}
        className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-2.5"
      >
        <input
          type="text"
          required
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          placeholder="Nom complet"
          className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
        />
        <input
          type="text"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          placeholder="Téléphone"
          className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
        />
        <input
          type="text"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
          placeholder="Notes"
          className="w-full h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
        />
        <button
          type="submit"
          className="w-full h-11 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold text-sm cursor-pointer"
        >
          Ajouter client
        </button>
      </form>

      <div className="space-y-2">
        {customers.map((c) => (
          <div
            key={c.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 py-3 flex items-center justify-between"
          >
            <div>
              <p className="font-semibold text-sm">{c.full_name}</p>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">
                {c.phone || 'Sans téléphone'} {c.notes ? `· ${c.notes}` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => softDelete(c.id)}
              className="p-2 rounded-lg border border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)] hover:text-red-600 cursor-pointer"
              title="Archiver client"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
