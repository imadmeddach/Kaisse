import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  LogOut,
  Receipt,
  Flame,
  ArrowRightLeft,
  FileBarChart,
  Lock,
  Smartphone,
  Moon,
  Sun,
  AlertTriangle,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../api/client';
import { useAuthStore, type StorePublicSettings } from '../../store/useAuthStore';
import { useI18n } from '../../i18n';
import { formatMoney, parseDirhamsToCents } from '../../utils/format';
import { buildReceiptHtml, printReceiptWindow, type PrintableOrder, type PrintableOrderItem } from '../../utils/receiptPrinter';
import { OpenShiftModal } from '../../components/pos/OpenShiftModal';
import { ChargesModal } from '../../components/pos/ChargesModal';
import { PassationModal } from '../../components/pos/PassationModal';
import { PaymentModal } from '../../components/pos/PaymentModal';
import { CloturageModal } from '../../components/pos/CloturageModal';
import { XReportModal } from '../../components/pos/XReportModal';
import { PinOverrideModal } from '../../components/common/PinOverrideModal';
import { ShiftOrdersView } from './ShiftOrdersView';
import { ReportErrorView } from './ReportErrorView';

interface Category {
  id: number;
  name: string;
  color: string;
}

interface Product {
  id: number;
  category_id: number | null;
  name: string;
  sku: string | null;
  price_cents: number;
  category_color?: string;
}

interface Customer {
  id: number;
  full_name: string;
  phone: string | null;
}

interface CartItem {
  product: Product;
  quantity: number;
}

interface CurrentShiftResponse {
  shift: {
    id: number;
    business_date: string;
    shift_number: number;
    opened_at: string;
    opened_by_name: string;
    opening_cash_cents: number;
  } | null;
  totals?: {
    orderCount: number;
    grossSalesCents: number;
    netSalesCents: number;
    refundsTotalCents: number;
    cashSalesCents: number;
    cardSalesCents: number;
    cashInCents: number;
    cashOutCents: number;
    refundsCashCents: number;
    expectedCashCents: number;
  };
}

export function PosPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { user, settings, setSettings, darkMode, toggleDarkMode, logout } = useAuthStore();

  const [viewTab, setViewTab] = useState<'pos' | 'history' | 'error'>('pos');
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [search, setSearch] = useState('');

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [discountStr, setDiscountStr] = useState('');
  const [orderNote, setOrderNote] = useState('');

  const [shiftData, setShiftData] = useState<CurrentShiftResponse>({ shift: null });
  const [openShiftModal, setOpenShiftModal] = useState(false);
  const [chargesModal, setChargesModal] = useState(false);
  const [passationModal, setPassationModal] = useState(false);
  const [paymentModal, setPaymentModal] = useState(false);
  const [xReportModal, setXReportModal] = useState(false);
  const [cloturageModal, setCloturageModal] = useState(false);

  const [payLoading, setPayLoading] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [pendingPayParams, setPendingPayParams] = useState<{
    paymentMethod: 'cash' | 'card' | 'mixed';
    cashPaidCents: number;
    cardPaidCents: number;
  } | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);

  const loadShift = async () => {
    const res = await apiFetch<CurrentShiftResponse>('/shifts/current');
    setShiftData(res);
  };

  useEffect(() => {
    Promise.all([
      apiFetch<{ settings: StorePublicSettings }>('/settings/public'),
      apiFetch<{ categories: Category[] }>('/menu/categories'),
      apiFetch<{ products: Product[] }>('/menu/products'),
      apiFetch<{ customers: Customer[] }>('/customers'),
      loadShift(),
    ])
      .then(([setRes, catRes, prodRes, custRes]) => {
        if (setRes.settings) setSettings(setRes.settings);
        setCategories(catRes.categories);
        setProducts(prodRes.products);
        setCustomers(custRes.customers);
      })
      .catch(() => {});
  }, [setSettings]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (selectedCategoryId && p.category_id !== selectedCategoryId) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [products, selectedCategoryId, search]);

  const addToCart = (product: Product) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.product.id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateQty = (productId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.product.id === productId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  };

  const subtotalCents = cart.reduce((sum, c) => sum + c.product.price_cents * c.quantity, 0);
  const discountCents = Math.min(subtotalCents, parseDirhamsToCents(discountStr || '0'));
  const totalCents = Math.max(0, subtotalCents - discountCents);

  const submitOrder = async (
    params: {
      paymentMethod: 'cash' | 'card' | 'mixed';
      cashPaidCents: number;
      cardPaidCents: number;
    },
    overridePin?: string,
  ) => {
    if (!shiftData.shift) {
      setOpenShiftModal(true);
      return;
    }
    setPayLoading(true);
    setPayError(null);
    try {
      const res = await apiFetch<{ order: PrintableOrder; items: PrintableOrderItem[] }>('/orders', {
        method: 'POST',
        body: JSON.stringify({
          shiftId: shiftData.shift.id,
          customerId: selectedCustomerId,
          items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
          discountCents,
          paymentMethod: params.paymentMethod,
          cashPaidCents: params.cashPaidCents,
          cardPaidCents: params.cardPaidCents,
          note: orderNote.trim() || undefined,
          overridePin,
        }),
      });

      const html = buildReceiptHtml({
        storeName: settings.store_name,
        currency: settings.currency,
        receiptFooter: settings.receipt_footer,
        order: { ...res.order, cashier_name: user?.fullName },
        items: res.items,
      });
      printReceiptWindow(html);

      setCart([]);
      setDiscountStr('');
      setOrderNote('');
      setSelectedCustomerId(null);
      setPaymentModal(false);
      setOverrideOpen(false);
      setOverrideError(null);
      setPendingPayParams(null);
      loadShift();
    } catch (err) {
      if (err instanceof ApiError && err.requiresOverride) {
        setPendingPayParams(params);
        setOverrideOpen(true);
        if (overridePin) setOverrideError(err.message);
      } else {
        setPayError(err instanceof Error ? err.message : 'Erreur');
      }
    } finally {
      setPayLoading(false);
    }
  };

  const isSupervisor = user?.role === 'owner' || user?.role === 'manager';

  return (
    <div className="h-screen flex flex-col bg-[var(--kaiss-canvas)] overflow-hidden">
      {/* Top Bar */}
      <header className="h-14 shrink-0 border-b border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[var(--kaiss-ink)] text-white flex items-center justify-center font-extrabold text-sm">
            K
          </div>
          <span className="font-extrabold text-base tracking-tight">{settings.store_name}</span>

          {shiftData.shift ? (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold font-num">
              {t.pos.shiftLabel} #{shiftData.shift.shift_number}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setOpenShiftModal(true)}
              className="px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-xs font-bold cursor-pointer"
            >
              {t.pos.noShift} — {t.pos.openShiftBtn}
            </button>
          )}
        </div>

        {/* Mode Tabs & Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewTab('pos')}
            className={`h-9 px-3 rounded-lg text-xs font-bold cursor-pointer ${
              viewTab === 'pos'
                ? 'bg-[var(--kaiss-accent)] text-white'
                : 'border border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
            }`}
          >
            {t.pos.posTab}
          </button>
          {isSupervisor && (
            <button
              type="button"
              onClick={() => setViewTab('history')}
              className={`h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                viewTab === 'history'
                  ? 'bg-[var(--kaiss-accent)] text-white'
                  : 'border border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              {t.pos.historyTab}
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewTab('error')}
            className={`h-9 px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              viewTab === 'error'
                ? 'bg-red-600 text-white'
                : 'border border-red-200 text-red-700 bg-red-50'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Signaler erreur
          </button>

          {shiftData.shift && (isSupervisor || settings.cashier_can_add_charges === 1) && (
            <button
              type="button"
              onClick={() => setChargesModal(true)}
              className="h-9 px-3 rounded-lg border border-purple-200 bg-purple-50 text-purple-700 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-purple-100 cursor-pointer"
            >
              <Flame className="w-3.5 h-3.5" />
              Charges
            </button>
          )}

          {shiftData.shift && !isSupervisor && (
            <button
              type="button"
              onClick={() => setPassationModal(true)}
              className="h-9 px-3 rounded-lg bg-[var(--kaiss-accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              Passation
            </button>
          )}

          {shiftData.shift && isSupervisor && (
            <>
              <button
                type="button"
                onClick={() => setXReportModal(true)}
                className="h-9 px-3 rounded-lg border border-[var(--kaiss-border)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <FileBarChart className="w-3.5 h-3.5" />
                {t.pos.xReportBtn}
              </button>
              <button
                type="button"
                onClick={() => setCloturageModal(true)}
                className="h-9 px-3 rounded-lg bg-[var(--kaiss-accent)] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                {t.pos.closeShiftBtn}
              </button>
            </>
          )}

          {isSupervisor && (
            <Link
              to="/manager"
              className="h-9 px-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Smartphone className="w-3.5 h-3.5" />
              {t.pos.managerView}
            </Link>
          )}

          <button
            type="button"
            onClick={toggleDarkMode}
            className="h-9 w-9 rounded-lg border border-[var(--kaiss-border)] flex items-center justify-center cursor-pointer"
            title="Thème"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/login');
            }}
            className="h-9 px-2.5 rounded-lg border border-[var(--kaiss-border)] text-xs font-semibold inline-flex items-center gap-1 text-[var(--kaiss-ink-muted)] hover:text-red-600 cursor-pointer"
            title={t.pos.logout}
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden xl:inline">{user?.fullName}</span>
          </button>
        </div>
      </header>

      {viewTab === 'history' && isSupervisor ? (
        <div className="flex-1 overflow-y-auto">
          <ShiftOrdersView onRefunded={loadShift} />
        </div>
      ) : viewTab === 'error' ? (
        <div className="flex-1 overflow-y-auto">
          <ReportErrorView onReported={loadShift} />
        </div>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Search, Categories, Product Grid */}
          <div className="flex-1 flex flex-col p-4 overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-[var(--kaiss-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.pos.searchPlaceholder}
                  className="w-full h-11 pl-9 pr-3 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] text-sm"
                />
              </div>

              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(null)}
                  className={`h-10 px-4 rounded-full text-xs font-bold shrink-0 cursor-pointer ${
                    selectedCategoryId === null
                      ? 'bg-[var(--kaiss-accent)] text-white'
                      : 'bg-[var(--kaiss-surface)] border border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
                  }`}
                >
                  {t.pos.allCategories}
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`h-10 px-4 rounded-full text-xs font-bold shrink-0 cursor-pointer border ${
                      selectedCategoryId === cat.id
                        ? 'bg-[var(--kaiss-accent)] border-[var(--kaiss-accent)] text-white'
                        : 'bg-[var(--kaiss-surface)] border-[var(--kaiss-border)] text-[var(--kaiss-ink-muted)]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 content-start">
              {filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  className="min-h-[104px] rounded-xl border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] overflow-hidden flex flex-col justify-between text-left hover:border-[var(--kaiss-primary)] active:scale-[0.98] transition cursor-pointer"
                >
                  <div
                    className="h-1.5 w-full"
                    style={{ backgroundColor: p.category_color || '#059669' }}
                  />
                  <div className="p-3 flex-1 flex flex-col justify-between w-full">
                    <span className="font-semibold text-[15px] leading-snug line-clamp-2 text-[var(--kaiss-ink)]">
                      {p.name}
                    </span>
                    <span className="mt-2 font-num font-bold text-sm text-[var(--kaiss-primary)]">
                      {formatMoney(p.price_cents, settings.currency)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Cart Panel */}
          <aside className="w-[360px] xl:w-[400px] shrink-0 border-l border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] flex flex-col">
            <div className="p-3 border-b border-[var(--kaiss-border)] flex items-center justify-between gap-2">
              <select
                value={selectedCustomerId ?? ''}
                onChange={(e) => setSelectedCustomerId(e.target.value ? Number(e.target.value) : null)}
                className="flex-1 h-10 rounded-lg border border-[var(--kaiss-border)] px-2.5 text-xs bg-[var(--kaiss-canvas)]"
              >
                <option value="">{t.pos.noCustomer}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>

              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="h-10 px-2.5 rounded-lg border border-[var(--kaiss-border)] text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {cart.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center px-6 text-sm text-[var(--kaiss-subtle)]">
                  {t.pos.cartEmpty}
                </div>
              ) : (
                cart.map((c) => (
                  <div
                    key={c.product.id}
                    className="rounded-xl border border-[var(--kaiss-border)] p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{c.product.name}</p>
                      <p className="text-xs font-num text-[var(--kaiss-ink-muted)]">
                        {formatMoney(c.product.price_cents, settings.currency)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(c.product.id, -1)}
                        className="w-9 h-9 rounded-lg border border-[var(--kaiss-border)] flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-7 text-center font-num font-bold text-sm">{c.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(c.product.id, 1)}
                        className="w-9 h-9 rounded-lg border border-[var(--kaiss-border)] flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="w-20 text-right font-num font-bold text-sm">
                      {formatMoney(c.product.price_cents * c.quantity, settings.currency)}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-[var(--kaiss-border)] space-y-3 bg-[var(--kaiss-canvas)]">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={discountStr}
                  onChange={(e) => setDiscountStr(e.target.value)}
                  placeholder={`${t.pos.discount} (${settings.currency})`}
                  className="h-10 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-2.5 text-xs font-num"
                />
                <input
                  type="text"
                  value={orderNote}
                  onChange={(e) => setOrderNote(e.target.value)}
                  placeholder={t.pos.orderNote}
                  className="h-10 rounded-lg border border-[var(--kaiss-border)] bg-[var(--kaiss-surface)] px-2.5 text-xs"
                />
              </div>

              <div className="space-y-1 text-sm">
                <div className="flex justify-between text-[var(--kaiss-ink-muted)]">
                  <span>{t.pos.subtotal}</span>
                  <span className="font-num">{formatMoney(subtotalCents, settings.currency)}</span>
                </div>
                {discountCents > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>{t.pos.discount}</span>
                    <span className="font-num">-{formatMoney(discountCents, settings.currency)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1 border-t border-[var(--kaiss-border)]">
                  <span className="font-bold text-base">{t.pos.total}</span>
                  <span className="text-3xl font-extrabold font-num text-[var(--kaiss-ink)]">
                    {formatMoney(totalCents, settings.currency)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || payLoading}
                onClick={() => {
                  if (!shiftData.shift) {
                    setOpenShiftModal(true);
                  } else if (settings.direct_checkout === 1) {
                    submitOrder({
                      paymentMethod: 'cash',
                      cashPaidCents: totalCents,
                      cardPaidCents: 0,
                    });
                  } else {
                    setPayError(null);
                    setPaymentModal(true);
                  }
                }}
                className="w-full h-14 rounded-xl bg-[var(--kaiss-primary)] hover:bg-[var(--kaiss-primary-hover)] disabled:opacity-40 text-white font-extrabold text-lg tracking-wide cursor-pointer active:scale-[0.99] transition"
              >
                {payLoading ? 'Validation...' : `${t.pos.pay} · ${formatMoney(totalCents, settings.currency)}`}
              </button>
            </div>
          </aside>
        </div>
      )}

      <OpenShiftModal
        open={openShiftModal}
        onClose={() => setOpenShiftModal(false)}
        onOpened={() => {
          setOpenShiftModal(false);
          loadShift();
        }}
      />

      {shiftData.shift && (
        <>
          <ChargesModal
            open={chargesModal}
            onClose={() => setChargesModal(false)}
            onSaved={() => {
              setChargesModal(false);
              loadShift();
            }}
          />

          <PassationModal
            open={passationModal}
            shiftId={shiftData.shift.id}
            onClose={() => setPassationModal(false)}
            onDone={() => {
              setPassationModal(false);
              loadShift();
            }}
          />

          {isSupervisor && shiftData.totals && (
            <>
              <XReportModal
                open={xReportModal}
                shift={shiftData.shift}
                totals={shiftData.totals}
                onClose={() => setXReportModal(false)}
              />
              <CloturageModal
                open={cloturageModal}
                shiftId={shiftData.shift.id}
                openingCashCents={shiftData.shift.opening_cash_cents}
                totals={shiftData.totals}
                onClose={() => setCloturageModal(false)}
                onClosed={() => {
                  setCloturageModal(false);
                  loadShift();
                }}
              />
            </>
          )}
        </>
      )}

      <PaymentModal
        open={paymentModal}
        totalCents={totalCents}
        loading={payLoading}
        error={payError}
        onClose={() => setPaymentModal(false)}
        onConfirm={(params) => submitOrder(params)}
      />

      <PinOverrideModal
        open={overrideOpen}
        reasonText="Remise supérieure au plafond autorisé"
        error={overrideError}
        onCancel={() => {
          setOverrideOpen(false);
          setOverrideError(null);
        }}
        onConfirm={(pin) => {
          if (pendingPayParams) submitOrder(pendingPayParams, pin);
        }}
      />
    </div>
  );
}
