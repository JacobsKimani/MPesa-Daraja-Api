import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, KeyRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function ReadinessBanner() {
  const environment = useAppStore((s) => s.environment);

  const { data } = useQuery({
    queryKey: ['daraja-status', environment],
    queryFn: () => api.getDarajaStatus(environment),
    staleTime: 30_000,
  });

  if (!data?.readiness) return null;
  const { readiness, databaseEngine } = data;

  if (readiness.missingKeys.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs">
        <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">
            Daraja {readiness.environment === 'production' ? 'Production' : 'Sandbox'} credentials configured
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span className="tabular-mono text-slate-500 dark:text-slate-400">
            Shortcode {readiness.shortcodeMasked ?? '—'}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span className="tabular-mono text-slate-500 dark:text-slate-400">
            Webhook {readiness.webhookBaseUrl}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <Link to="/settings" className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline">
            Manage M-Pesa Settings
          </Link>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span className="tabular-mono text-slate-500 dark:text-slate-400">
            Storage: {databaseEngine === 'postgresql' ? 'Neon PostgreSQL' : 'Local SQLite'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 py-3.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-900 dark:text-amber-200">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-medium">
              Live Daraja {readiness.environment === 'production' ? 'Production' : 'Sandbox'} credentials needed
            </p>
            <p className="text-amber-800 dark:text-amber-300/90">
              Requests run strictly against Safaricom servers ({readiness.baseUrl}). Missing:{' '}
              <span className="tabular-mono font-medium">{readiness.missingKeys.join(', ')}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/settings"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-900/10 dark:bg-amber-400/10 hover:bg-amber-900/20 font-medium text-amber-900 dark:text-amber-200"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            <span>Open M-Pesa Settings</span>
          </Link>
          <span className="tabular-mono text-amber-800 dark:text-amber-300">
            {databaseEngine === 'postgresql' ? 'Neon PostgreSQL' : 'SQLite'}
          </span>
        </div>
      </div>
    </div>
  );
}
