import { create } from 'zustand';

export type ThemeMode = 'light' | 'dark';
export type DarajaEnvironment = 'sandbox' | 'production';
export type UserRole = 'admin' | 'operator';

export interface AuthUser {
  id: number;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface PayloadInspectorItem {
  title: string;
  subtitle: string;
  requestPayload?: unknown;
  responsePayload?: unknown;
}

export interface ToastNotice {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;

  environment: DarajaEnvironment;
  setEnvironment: (env: DarajaEnvironment) => void;

  // Kept strictly in JS memory — never persisted to localStorage/sessionStorage
  token: string | null;
  user: AuthUser | null;
  setAuthSession: (token: string, user: AuthUser) => void;
  clearAuthSession: () => void;

  inspector: PayloadInspectorItem | null;
  openInspector: (item: PayloadInspectorItem) => void;
  closeInspector: () => void;

  toast: ToastNotice | null;
  showToast: (type: ToastNotice['type'], message: string) => void;
  clearToast: () => void;
}

const THEME_STORAGE_KEY = 'darajapay-theme-preference';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const useAppStore = create<AppState>((set) => ({
  theme: readInitialTheme(),
  setTheme: (theme) => {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors
    }
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage access errors
      }
      return { theme: next };
    }),

  environment: 'sandbox',
  setEnvironment: (environment) => set({ environment }),

  token: null,
  user: null,
  setAuthSession: (token, user) => set({ token, user }),
  clearAuthSession: () => set({ token: null, user: null }),

  inspector: null,
  openInspector: (inspector) => set({ inspector }),
  closeInspector: () => set({ inspector: null }),

  toast: null,
  showToast: (type, message) => set({ toast: { id: Date.now(), type, message } }),
  clearToast: () => set({ toast: null }),
}));
