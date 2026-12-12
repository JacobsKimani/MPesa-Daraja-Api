import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function LoginPage() {
  const navigate = useNavigate();
  const theme = useAppStore((s) => s.theme);
  const toggleTheme = useAppStore((s) => s.toggleTheme);
  const setAuthSession = useAppStore((s) => s.setAuthSession);

  const { data: status, isLoading, refetch } = useQuery({
    queryKey: ['auth-bootstrap-status'],
    queryFn: api.getBootstrapStatus,
  });

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const needsBootstrap = status?.needsBootstrap ?? false;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = needsBootstrap
        ? await api.bootstrapAdmin({
            email,
            displayName,
            password,
            adminPasscode: status?.requiresPasscode ? adminPasscode : undefined,
          })
        : await api.login({ email, password });

      setAuthSession(result.token, result.user);
      navigate('/');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await refetch();
      }
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-md bg-emerald-600 dark:bg-emerald-500 flex items-center justify-center text-white">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight">DarajaPay Ops</span>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          {isLoading ? (
            <div className="space-y-4">
              <div className="h-6 w-48 bg-slate-200 dark:bg-slate-800 rounded animate-pulse" />
              <div className="h-4 w-72 bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
              <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
              <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60 rounded animate-pulse" />
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{needsBootstrap ? 'First-Run Workspace Setup' : 'Operator Authentication'}</span>
                </div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  {needsBootstrap ? 'Create Primary Admin Account' : 'Sign in to DarajaPay Ops'}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {needsBootstrap
                    ? 'Claim administrator access to manage Safaricom Daraja collections, payouts, and team operators.'
                    : 'Enter your operator credentials to access M-Pesa Daraja payment workflows.'}
                </p>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {needsBootstrap && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Jane Wanjiku"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Work Email
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ops@company.co.ke"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={needsBootstrap ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={needsBootstrap ? 'Minimum 8 characters' : 'Enter password'}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                {needsBootstrap && status?.requiresPasscode && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Admin Setup Passcode
                    </label>
                    <input
                      type="password"
                      required
                      value={adminPasscode}
                      onChange={(e) => setAdminPasscode(e.target.value)}
                      placeholder="Configured ADMIN_PASSCODE"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
                >
                  {submitting
                    ? 'Verifying...'
                    : needsBootstrap
                      ? 'Create Admin & Enter Console'
                      : 'Sign In'}
                </button>
              </form>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Storage engine:{' '}
                <span className="tabular-mono">
                  {status?.databaseEngine === 'postgresql' ? 'Neon PostgreSQL' : (status?.databaseEngine ?? 'checking')}
                </span>
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
