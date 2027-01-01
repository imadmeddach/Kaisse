import { create } from 'zustand';

export interface AuthUser {
  id: number;
  fullName: string;
  username: string;
  role: 'owner' | 'manager' | 'cashier';
}

export interface StorePublicSettings {
  store_name: string;
  currency: string;
  locale: string;
  max_shifts_per_day: number;
  blind_closing: number;
  max_cash_diff_cents: number;
  max_cashier_discount_pct: number;
  direct_checkout: number;
  cashier_can_add_charges: number;
  receipt_footer: string | null;
}

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  settings: StorePublicSettings;
  darkMode: boolean;
  setSession: (token: string, user: AuthUser) => void;
  setSettings: (settings: StorePublicSettings) => void;
  toggleDarkMode: () => void;
  logout: () => void;
}

const TOKEN_KEY = 'kaiss_token';
const USER_KEY = 'kaiss_user';

function loadInitialToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

function loadInitialUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY) || localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  token: loadInitialToken(),
  user: loadInitialUser(),
  settings: {
    store_name: 'Café Kaiss',
    currency: 'DH',
    locale: 'fr',
    max_shifts_per_day: 2,
    blind_closing: 1,
    max_cash_diff_cents: 1000,
    max_cashier_discount_pct: 0,
    direct_checkout: 0,
    cashier_can_add_charges: 0,
    receipt_footer: 'Merci de votre visite !',
  },
  darkMode: false,
  setSession: (token, user) => {
    try {
      sessionStorage.setItem(TOKEN_KEY, token);
      sessionStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
    set({ token, user });
  },
  setSettings: (settings) => set({ settings }),
  toggleDarkMode: () =>
    set((s) => {
      const next = !s.darkMode;
      document.documentElement.classList.toggle('dark', next);
      return { darkMode: next };
    }),
  logout: () => {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(USER_KEY);
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    } catch {
      // ignore
    }
    set({ token: null, user: null });
  },
}));
