import { useEffect, useState } from 'react';
import { Plus, Archive } from 'lucide-react';
import { apiFetch } from '../../api/client';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { useAuthStore } from '../../store/useAuthStore';

interface Category {
  id: number;
  name: string;
  color: string;
}

interface Product {
  id: number;
  category_id: number | null;
  category_name?: string;
  name: string;
  sku: string | null;
  price_cents: number;
  is_active: number;
}

export function MenuPage() {
  const currency = useAuthStore((s) => s.settings.currency);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [newProd, setNewProd] = useState({ name: '', price: '', categoryId: '', sku: '' });

  const load = async () => {
    const [c, p] = await Promise.all([
      apiFetch<{ categories: Category[] }>('/menu/categories'),
      apiFetch<{ products: Product[] }>('/menu/products?includeInactive=1'),
    ]);
    setCategories(c.categories);
    setProducts(p.products);
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const addCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiFetch('/menu/categories', {
      method: 'POST',
      body: JSON.stringify({ name: newCatName }),
    });
    setNewCatName('');
    load();
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/menu/products', {
      method: 'POST',
      body: JSON.stringify({
        name: newProd.name,
        priceCents: parseDirhamsToCents(newProd.price),
        categoryId: newProd.categoryId ? Number(newProd.categoryId) : null,
        sku: newProd.sku || undefined,
      }),
    });
    setNewProd({ name: '', price: '', categoryId: '', sku: '' });
    load();
  };

  const archiveProduct = async (id: number) => {
    await apiFetch(`/menu/products/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Gestion du Menu</h2>

      <form onSubmit={addCategory} className="flex gap-2">
        <input
          type="text"
          value={newCatName}
          onChange={(e) => setNewCatName(e.target.value)}
          placeholder="Nouvelle catégorie..."
          className="flex-1 h-11 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-3 text-sm"
        />
        <button
          type="submit"
          className="h-11 px-4 rounded-lg bg-[var(--kaiss-accent)] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Catégorie
        </button>
      </form>

      <form
        onSubmit={addProduct}
        className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] p-4 space-y-3"
      >
        <h3 className="text-sm font-bold">Ajouter un article</h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            value={newProd.name}
            onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
            placeholder="Nom de l'article"
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm col-span-2 sm:col-span-1"
          />
          <input
            type="number"
            step="0.5"
            required
            value={newProd.price}
            onChange={(e) => setNewProd({ ...newProd, price: e.target.value })}
            placeholder={`Prix (${currency})`}
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm font-num"
          />
          <select
            value={newProd.categoryId}
            onChange={(e) => setNewProd({ ...newProd, categoryId: e.target.value })}
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          >
            <option value="">Sans catégorie</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newProd.sku}
            onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })}
            placeholder="Code / SKU (optionnel)"
            className="h-11 rounded-lg border border-[var(--kaiss-border)] px-3 text-sm"
          />
        </div>
        <button
          type="submit"
          className="w-full h-11 rounded-lg bg-[var(--kaiss-primary)] text-white font-bold text-sm cursor-pointer"
        >
          Ajouter au menu
        </button>
      </form>

      <div className="space-y-2">
        {products.map((p) => (
          <div
            key={p.id}
            className="rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 py-3 flex items-center justify-between gap-2"
          >
            <div>
              <p className="font-semibold text-sm">{p.name}</p>
              <p className="text-xs text-[var(--kaiss-ink-muted)]">
                {p.category_name || 'Divers'} {p.sku ? `· ${p.sku}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-num font-bold text-sm text-[var(--kaiss-primary)]">
                {formatMoney(p.price_cents, currency)}
              </span>
              <button
                type="button"
                onClick={() => archiveProduct(p.id)}
                className="p-2 rounded-lg border border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)] hover:text-red-600 cursor-pointer"
                title="Archiver"
              >
                <Archive className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
