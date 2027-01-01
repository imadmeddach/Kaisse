import { useAuthStore } from '../store/useAuthStore';

export class ApiError extends Error {
  status: number;
  requiresOverride?: boolean;
  constructor(message: string, status: number, requiresOverride?: boolean) {
    super(message);
    this.status = status;
    this.requiresOverride = requiresOverride;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${path}`, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(
      'Serveur API local non connecté (mode statique).',
      res.ok ? 503 : res.status,
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/pin-login' && path !== '/auth/login') {
      useAuthStore.getState().logout();
    }
    throw new ApiError(
      data.error || `Erreur HTTP ${res.status}`,
      res.status,
      Boolean(data.requiresOverride),
    );
  }
  return data as T;
}
