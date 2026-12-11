import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Eye, Play, RefreshCw, Search, Smartphone, Square } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api, type MpesaTransaction } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

const MAX_RETRIES = 3;
const INTERVAL_PRESETS = [5, 10, 15, 30] as const;

function clampInterval(val: number): number {
  if (!Number.isFinite(val)) return 10;
  return Math.min(120, Math.max(5, Math.round(val)));
}

function getCountdownSeconds(nextRunAt: string | null, nowMs: number): number {
  if (!nextRunAt) return 0;
  const targetMs = new Date(nextRunAt).getTime();
  if (!Number.isFinite(targetMs)) return 0;
  return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
}

function AutoQueryCell({ tx, nowMs }: { tx: MpesaTransaction; nowMs: number }) {
  const maxRetries = tx.autoQueryMaxRetries || MAX_RETRIES;

  if (tx.autoQueryStatus === 'SCHEDULED') {
    const sec = getCountdownSeconds(tx.autoQueryNextRunAt, nowMs);
    const nextAttempt = Math.min(tx.autoQueryRetries + 1, maxRetries);
    return (
      <div className="space-y-0.5">
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium tabular-mono whitespace-nowrap">
          <Clock className="w-3 h-3 shrink-0" />
          <span>
            {sec}s · Retry {nextAttempt}/{maxRetries}
          </span>
        </span>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-mono">
          Every {tx.autoQueryIntervalSec}s
        </div>
      </div>
    );
  }

  if (tx.autoQueryStatus === 'QUERYING') {
    const currentAttempt = Math.min(tx.autoQueryRetries + 1, maxRetries);
    return (
      <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-medium tabular-mono whitespace-nowrap">
        <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
        <span>
          Querying {currentAttempt}/{maxRetries}...
        </span>
      </span>
    );
  }

  if (tx.autoQueryStatus === 'EXHAUSTED') {
    return (
      <div className="space-y-0.5" title={tx.autoQueryLastError ?? undefined}>
        <span className="text-amber-700 dark:text-amber-400 font-medium tabular-mono whitespace-nowrap">
          Exhausted ({tx.autoQueryRetries}/{maxRetries})
        </span>
        <div className="text-[11px] text-slate-500 dark:text-slate-400">Max retries reached</div>
      </div>
    );
  }

  if (tx.autoQueryStatus === 'COMPLETED_TERMINAL') {
    return (
      <span className="text-emerald-700 dark:text-emerald-400 tabular-mono whitespace-nowrap">
        Resolved ({tx.autoQueryRetries}/{maxRetries})
      </span>
    );
  }

  if (tx.autoQueryStatus === 'COMPLETED_BY_CALLBACK') {
    return <span className="text-emerald-700 dark:text-emerald-400 whitespace-nowrap">Callback settled</span>;
  }

  if (tx.autoQueryStatus === 'STOPPED_ERROR') {
    return (
      <div className="space-y-0.5" title={tx.autoQueryLastError ?? undefined}>
        <span className="text-rose-700 dark:text-rose-400 font-medium whitespace-nowrap">Stopped (error)</span>
        {tx.autoQueryLastError && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 max-w-[160px] truncate">
            {tx.autoQueryLastError}
          </div>
        )}
      </div>
    );
  }

  if (tx.autoQueryStatus === 'CANCELLED') {
    return (
      <span className="text-slate-500 dark:text-slate-400 tabular-mono whitespace-nowrap">
        Stopped ({tx.autoQueryRetries}/{maxRetries})
      </span>
    );
  }

  return <span className="text-slate-400 dark:text-slate-500 whitespace-nowrap">Manual</span>;
}

export function StkPushPage() {
  const environment = useAppStore((s) => s.environment);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [phoneNumber, setPhoneNumber] = useState('2547');
  const [amount, setAmount] = useState('10');
  const [accountReference, setAccountReference] = useState('INV-001');
  const [transactionDesc, setTransactionDesc] = useState('Checkout payment');
  const [transactionType, setTransactionType] = useState<'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline'>(
    'CustomerPayBillOnline',
  );
  const [partyB, setPartyB] = useState('');
  const [businessShortCode, setBusinessShortCode] = useState('');
  const [manualCheckoutId, setManualCheckoutId] = useState('');
  const [autoQueryEnabled, setAutoQueryEnabled] = useState(true);
  const [autoQueryIntervalSec, setAutoQueryIntervalSec] = useState(10);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const { data, isLoading } = useQuery({
    queryKey: ['transactions', environment, 'STK_PUSH'],
    queryFn: () => api.listTransactions(environment, 'STK_PUSH'),
    refetchInterval: (query) => {
      const txs = query.state.data?.transactions ?? [];
      const hasActiveAutoQuery = txs.some(
        (t) => t.autoQueryStatus === 'SCHEDULED' || t.autoQueryStatus === 'QUERYING',
      );
      return hasActiveAutoQuery ? 2_000 : 10_000;
    },
  });

  const transactions = data?.transactions ?? [];
  const hasScheduled = useMemo(
    () => transactions.some((t) => t.autoQueryStatus === 'SCHEDULED'),
    [transactions],
  );

  useEffect(() => {
    if (!hasScheduled) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [hasScheduled]);

  const activeTrackedTx = useMemo(() => {
    const trimmed = manualCheckoutId.trim();
    if (trimmed) {
      const matched = transactions.find((t) => t.checkoutRequestId === trimmed);
      if (matched) return matched;
    }
    return (
      transactions.find((t) => t.autoQueryStatus === 'SCHEDULED' || t.autoQueryStatus === 'QUERYING') ?? null
    );
  }, [transactions, manualCheckoutId]);

  const stkPushMutation = useMutation({
    mutationFn: () =>
      api.stkPush({
        environment,
        phoneNumber,
        amount: Number(amount),
        accountReference,
        transactionDesc,
        transactionType,
        partyB: partyB.trim() || undefined,
        businessShortCode: businessShortCode.trim() || undefined,
        autoQuery: autoQueryEnabled,
        autoQueryIntervalSec: clampInterval(autoQueryIntervalSec),
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'STK_PUSH'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      const cid = res.transaction.checkoutRequestId;
      if (cid) setManualCheckoutId(cid);
      const autoNote =
        autoQueryEnabled && cid && res.transaction.status === 'PENDING'
          ? ` Auto-query scheduled every ${clampInterval(autoQueryIntervalSec)}s (max ${MAX_RETRIES} retries).`
          : '';
      showToast('success', `STK Push prompt sent (${cid ?? 'accepted'}).${autoNote}`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'STK Push request failed.');
    },
  });

  const stkQueryMutation = useMutation({
    mutationFn: (checkoutRequestId: string) => api.stkQuery({ environment, checkoutRequestId }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'STK_PUSH'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      const d = res.darajaResponse as Record<string, unknown>;
      const msg = String(d['ResultDesc'] ?? d['ResponseDescription'] ?? d['errorMessage'] ?? 'Updated');
      showToast(res.pending ? 'info' : 'success', `STK Query status: ${msg}`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'STK Query failed.');
    },
  });

  const startAutoQueryMutation = useMutation({
    mutationFn: (payload: { checkoutRequestId: string; intervalSec: number }) =>
      api.startStkAutoQuery(payload),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'STK_PUSH'] });
      const sec = res.transaction?.autoQueryIntervalSec ?? clampInterval(autoQueryIntervalSec);
      showToast('success', `Automated query started: every ${sec}s (max ${MAX_RETRIES} retries).`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to start automated query.');
    },
  });

  const cancelAutoQueryMutation = useMutation({
    mutationFn: (checkoutRequestId: string) => api.cancelStkAutoQuery({ checkoutRequestId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'STK_PUSH'] });
      showToast('info', 'Automated status query stopped.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to stop automated query.');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    stkPushMutation.mutate();
  };

  const handleManualQuery = (e: FormEvent) => {
    e.preventDefault();
    if (!manualCheckoutId.trim()) return;
    stkQueryMutation.mutate(manualCheckoutId.trim());
  };

  const handleStartAutoForManual = () => {
    if (!manualCheckoutId.trim()) return;
    startAutoQueryMutation.mutate({
      checkoutRequestId: manualCheckoutId.trim(),
      intervalSec: clampInterval(autoQueryIntervalSec),
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">STK Push & Real-Time Transaction Query</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Initiate M-Pesa Express prompts and automate Safaricom transaction status polling up to 3 retries.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Initiate STK Push */}
        <div className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 mb-5">
            <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Initiate STK Push Checkout
            </h2>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Customer Phone (MSISDN)
              </label>
              <input
                type="text"
                required
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="254712345678"
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Amount (KES)
              </label>
              <input
                type="number"
                required
                min={1}
                max={250000}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Transaction Type
              </label>
              <select
                value={transactionType}
                onChange={(e) =>
                  setTransactionType(e.target.value as 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline')
                }
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="CustomerPayBillOnline">Paybill (CustomerPayBillOnline)</option>
                <option value="CustomerBuyGoodsOnline">Buy Goods Till (CustomerBuyGoodsOnline)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Account Reference (max 12 chars)
              </label>
              <input
                type="text"
                required
                maxLength={12}
                value={accountReference}
                onChange={(e) => setAccountReference(e.target.value)}
                placeholder="ORDER-402"
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Transaction Description
              </label>
              <input
                type="text"
                required
                maxLength={30}
                value={transactionDesc}
                onChange={(e) => setTransactionDesc(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {transactionType === 'CustomerBuyGoodsOnline'
                  ? 'Till Number (PartyB)'
                  : 'PartyB Override (optional)'}
              </label>
              <input
                type="text"
                value={partyB}
                onChange={(e) => setPartyB(e.target.value)}
                placeholder={
                  transactionType === 'CustomerBuyGoodsOnline'
                    ? 'Enter Buy Goods Till number'
                    : 'Defaults to BusinessShortCode'
                }
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {transactionType === 'CustomerBuyGoodsOnline' ? (
                <p
                  className={`text-[11px] mt-1 ${
                    environment === 'production' && !partyB.trim()
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {environment === 'production' && !partyB.trim()
                    ? 'Production Buy Goods requires your Till number in PartyB (leaving it blank defaults to BusinessShortCode and triggers ResultCode 2029).'
                    : 'Public Buy Goods Till number receiving the customer payment.'}
                </p>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  Leave blank for standard Paybill (uses Settings BusinessShortCode).
                </p>
              )}
            </div>

            {transactionType === 'CustomerBuyGoodsOnline' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Store / BusinessShortCode Override (optional)
                </label>
                <input
                  type="text"
                  value={businessShortCode}
                  onChange={(e) => setBusinessShortCode(e.target.value)}
                  placeholder="Defaults to Settings ShortCode (enter Store # if Settings holds HO)"
                  className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  If you have separate Head Office, Store, and Till numbers, keep HO in Settings for C2B/B2C/Pull and enter the Store number here if your STK Passkey is issued to the Store (or leave blank if your Passkey is on the Settings ShortCode).
                </p>
              </div>
            )}

            {/* Automated Status Query Policy */}
            <div className="sm:col-span-2 p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoQueryEnabled}
                    onChange={(e) => setAutoQueryEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Automate Transaction Status Query
                  </span>
                </label>
                <span className="text-[11px] font-medium tabular-mono text-slate-600 dark:text-slate-400">
                  Policy: 3 retries max · stops immediately on settlement
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="auto-query-interval"
                    className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap"
                  >
                    Interval (seconds):
                  </label>
                  <input
                    id="auto-query-interval"
                    type="number"
                    min={5}
                    max={120}
                    value={autoQueryIntervalSec}
                    onChange={(e) => setAutoQueryIntervalSec(Number(e.target.value))}
                    onBlur={() => setAutoQueryIntervalSec((v) => clampInterval(v))}
                    className="w-20 px-2.5 py-1.5 text-xs tabular-mono rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {INTERVAL_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAutoQueryIntervalSec(preset)}
                      className={`px-2.5 py-1 rounded-md text-xs tabular-mono border transition-colors ${
                        autoQueryIntervalSec === preset
                          ? 'border-emerald-600 bg-emerald-600 text-white font-medium'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {preset}s
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="sm:col-span-2 pt-1">
              <button
                type="submit"
                disabled={stkPushMutation.isPending}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
              >
                {stkPushMutation.isPending ? 'Sending STK Prompt...' : 'Send STK Push Prompt'}
              </button>
            </div>
          </form>
        </div>

        {/* Manual & Automated Transaction Status Query */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Transaction Status Query</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Query Safaricom directly via <span className="tabular-mono">/mpesa/stkpushquery/v1/query</span> or start
              automated {clampInterval(autoQueryIntervalSec)}s polling (3 retries only).
            </p>

            <form onSubmit={handleManualQuery} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  CheckoutRequestID
                </label>
                <input
                  type="text"
                  required
                  value={manualCheckoutId}
                  onChange={(e) => setManualCheckoutId(e.target.value)}
                  placeholder="ws_CO_..."
                  className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <button
                type="submit"
                disabled={stkQueryMutation.isPending}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${stkQueryMutation.isPending ? 'animate-spin' : ''}`} />
                <span>{stkQueryMutation.isPending ? 'Querying Daraja...' : 'Query Real-Time Status'}</span>
              </button>

              <button
                type="button"
                onClick={handleStartAutoForManual}
                disabled={!manualCheckoutId.trim() || startAutoQueryMutation.isPending}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-emerald-600/40 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs font-medium hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 disabled:opacity-50 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  Auto-Query Every {clampInterval(autoQueryIntervalSec)}s (Max {MAX_RETRIES} Retries)
                </span>
              </button>
            </form>
          </div>

          {activeTrackedTx && (
            <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Active Poller
                </span>
                <StatusLabel status={activeTrackedTx.status} />
              </div>
              <div className="text-xs tabular-mono text-slate-700 dark:text-slate-300 truncate">
                {activeTrackedTx.checkoutRequestId}
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <AutoQueryCell tx={activeTrackedTx} nowMs={nowMs} />
                {(activeTrackedTx.autoQueryStatus === 'SCHEDULED' ||
                  activeTrackedTx.autoQueryStatus === 'QUERYING') &&
                  activeTrackedTx.checkoutRequestId && (
                    <button
                      type="button"
                      onClick={() => cancelAutoQueryMutation.mutate(activeTrackedTx.checkoutRequestId!)}
                      disabled={cancelAutoQueryMutation.isPending}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium"
                    >
                      <Square className="w-3 h-3" />
                      <span>Stop</span>
                    </button>
                  )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* STK Transactions Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">STK Push Checkout Ledger</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-mono">
            Auto-poll limit: {MAX_RETRIES} retries max
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4">CheckoutRequestID</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Auto-Query</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="p-6 text-center text-slate-500">
                    Loading STK requests...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No STK Push requests sent yet in {environment}.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const isAutoActive =
                    tx.autoQueryStatus === 'SCHEDULED' || tx.autoQueryStatus === 'QUERYING';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 tabular-mono font-medium">{tx.phoneNumber}</td>
                      <td className="py-3 px-4 tabular-mono">
                        <div>{tx.accountReference}</div>
                        {tx.mpesaReceiptNumber && (
                          <div className="text-emerald-700 dark:text-emerald-400">{tx.mpesaReceiptNumber}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-mono text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                        {tx.checkoutRequestId ?? '—'}
                      </td>
                      <td className="py-3 px-4 text-right tabular-mono font-semibold whitespace-nowrap">
                        {formatKes(tx.amount)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={tx.status} />
                      </td>
                      <td className="py-3 px-4">
                        <AutoQueryCell tx={tx} nowMs={nowMs} />
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                        {tx.resultDesc ?? '—'}
                      </td>
                      <td className="py-3 px-4 tabular-mono text-slate-500 whitespace-nowrap">
                        {formatTimestamp(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        {tx.checkoutRequestId && tx.status === 'PENDING' && (
                          isAutoActive ? (
                            <button
                              type="button"
                              onClick={() => cancelAutoQueryMutation.mutate(tx.checkoutRequestId!)}
                              disabled={cancelAutoQueryMutation.isPending}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium"
                            >
                              <Square className="w-3 h-3" />
                              <span>Stop</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                startAutoQueryMutation.mutate({
                                  checkoutRequestId: tx.checkoutRequestId!,
                                  intervalSec: clampInterval(autoQueryIntervalSec),
                                })
                              }
                              disabled={startAutoQueryMutation.isPending}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-emerald-600/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 font-medium"
                            >
                              <Play className="w-3 h-3" />
                              <span>Auto ({clampInterval(autoQueryIntervalSec)}s)</span>
                            </button>
                          )
                        )}
                        {tx.checkoutRequestId && (
                          <button
                            type="button"
                            onClick={() => stkQueryMutation.mutate(tx.checkoutRequestId!)}
                            disabled={stkQueryMutation.isPending}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Query</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openInspector({
                              title: `STK Transaction #${tx.id}`,
                              subtitle: tx.checkoutRequestId ?? '',
                              requestPayload: tx.rawRequest,
                              responsePayload: tx.rawCallback,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                        >
                          <Eye className="w-3 h-3" />
                          <span>JSON</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
