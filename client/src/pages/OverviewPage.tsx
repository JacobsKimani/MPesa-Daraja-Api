import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, Eye, RefreshCw, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api, type MpesaTransaction } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

function getReceiptNumber(tx: MpesaTransaction): string | null {
  if (tx.mpesaReceiptNumber?.trim()) {
    return tx.mpesaReceiptNumber.trim();
  }
  const cb = tx.rawCallback;
  if (!cb || typeof cb !== 'object') return null;
  const record = cb as Record<string, unknown>;

  if (typeof record['TransID'] === 'string' && record['TransID'].trim()) {
    return record['TransID'].trim();
  }

  const nestedStkCallback = (record['Body'] as Record<string, unknown> | undefined)?.['stkCallback'];
  const stkCallback =
    nestedStkCallback && typeof nestedStkCallback === 'object'
      ? (nestedStkCallback as Record<string, unknown>)
      : record['CallbackMetadata'] && typeof record['CallbackMetadata'] === 'object'
        ? record
        : null;
  if (stkCallback) {
    const items = (stkCallback['CallbackMetadata'] as Record<string, unknown> | undefined)?.['Item'];
    const list = Array.isArray(items) ? items : items ? [items] : [];
    for (const item of list) {
      if (item && typeof item === 'object') {
        const entry = item as { Name?: unknown; Value?: unknown };
        if (entry.Name === 'MpesaReceiptNumber' && entry.Value !== undefined && entry.Value !== null) {
          const val = String(entry.Value).trim();
          if (val) return val;
        }
      }
    }
  }

  const result = record['Result'];
  if (result && typeof result === 'object') {
    const txId = (result as Record<string, unknown>)['TransactionID'];
    if (typeof txId === 'string' && txId.trim()) {
      return txId.trim();
    }
  }

  return null;
}

export function OverviewPage() {
  const environment = useAppStore((s) => s.environment);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'STK_PUSH' | 'C2B' | 'B2C'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['dashboard-summary', environment],
    queryFn: () => api.getDashboardSummary(environment),
    refetchInterval: 15_000,
  });

  const resolveMutation = useMutation({
    mutationFn: (id: number) => api.resolveError(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      showToast('success', 'Daraja error marked as resolved.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to update error log.');
    },
  });

  const resolveAllMutation = useMutation({
    mutationFn: () => api.resolveAllErrors(environment),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      showToast('success', 'All Daraja error diagnostics marked as resolved.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to resolve error logs.');
    },
  });

  const filteredTx = (data?.recentTransactions ?? []).filter((tx) => {
    if (categoryFilter !== 'ALL' && tx.txCategory !== categoryFilter) return false;
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    const receipt = getReceiptNumber(tx) ?? '';
    return (
      tx.phoneNumber.toLowerCase().includes(q) ||
      receipt.toLowerCase().includes(q) ||
      (tx.accountReference ?? '').toLowerCase().includes(q) ||
      (tx.checkoutRequestId ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Revenue & Daraja Operations Overview
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Real-time collections, B2C payouts, balances, and Safaricom API error diagnostics ({environment}).
          </p>
        </div>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {isError && (
        <div className="p-4 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-sm text-rose-700 dark:text-rose-300">
          {error instanceof Error ? error.message : 'Failed to load operational metrics.'}
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Gross M-Pesa Collected</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-mono">
            {isLoading ? '—' : formatKes(data?.kpis?.totalCollected ?? 0)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-mono">
            {data?.kpis?.completedCount ?? 0} settled · {data?.kpis?.pendingCount ?? 0} pending
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">B2C Disbursed</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-mono">
            {isLoading ? '—' : formatKes(data?.kpis?.totalDisbursed ?? 0)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-mono">
            Net cashflow {formatKes(data?.kpis?.netFlow ?? 0)}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Callback Success Rate</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-mono">
            {isLoading ? '—' : `${data?.kpis?.successRate ?? 0}%`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-mono">
            {data?.kpis?.totalTransactions ?? 0} total requests · {data?.kpis?.paidInvoices ?? 0} paid bills
          </p>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Unresolved Daraja Errors</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-2 tabular-mono">
            {isLoading ? '—' : data?.kpis?.unresolvedErrors ?? 0}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-mono">
            {data?.kpis?.failedCount ?? 0} failed / timed-out transactions
          </p>
        </div>
      </div>

      {/* Cashflow Chart & Latest Balance Snapshot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 min-w-0 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Collections vs. Disbursements
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Daily settled KES volume across STK Push, C2B, and B2C
              </p>
            </div>
          </div>

          {(data?.cashflowSeries?.length ?? 0) > 0 ? (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height={256} minWidth={0}>
                <BarChart data={data?.cashflowSeries ?? []} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderColor: '#1e293b',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="collections" name="Collections (KES)" fill="#16a34a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="disbursements" name="B2C Payouts (KES)" fill="#64748b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg p-6">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No settled transactions recorded yet in {environment}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
                Initiate an STK Push checkout or C2B collection to plot real Daraja cashflow metrics.
              </p>
              <Link
                to="/stk-push"
                className="mt-4 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors"
              >
                Launch STK Checkout
              </Link>
            </div>
          )}
        </div>

        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Latest Balance</h2>
              <Link
                to="/reconciliation"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Query balance
              </Link>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Most recent completed Account Balance callback
            </p>

            {data?.latestBalance ? (
              <dl className="mt-5 space-y-3.5 text-sm">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Working Account</dt>
                  <dd className="tabular-mono font-semibold">{formatKes(data.latestBalance.workingBalance)}</dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Utility Account</dt>
                  <dd className="tabular-mono font-semibold">{formatKes(data.latestBalance.utilityBalance)}</dd>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Charges Paid</dt>
                  <dd className="tabular-mono font-semibold">{formatKes(data.latestBalance.chargesPaidBalance)}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500 dark:text-slate-400">Merchant Account</dt>
                  <dd className="tabular-mono font-semibold">
                    {formatKes(data.latestBalance.merchantAccountBalance)}
                  </dd>
                </div>
              </dl>
            ) : (
              <div className="mt-6 p-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                No completed Account Balance callback yet. Trigger an Account Balance query from Pull & Balances.
              </div>
            )}
          </div>

          {data?.latestBalance && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-4 tabular-mono">
              Queried {formatTimestamp(data.latestBalance.queriedAt)}
            </p>
          )}
        </div>
      </div>

      {/* Live Transaction Ledger */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Recent Transactions</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click Inspect on any row to audit raw Daraja request and callback payloads
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search phone, receipt, ref..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(['ALL', 'STK_PUSH', 'C2B', 'B2C'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat === 'ALL' ? 'All' : cat.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Phone / Party</th>
                <th className="py-3 px-4">M-Pesa Receipt</th>
                <th className="py-3 px-4">Reference</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4 text-right">Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="h-10">
                    <td colSpan={8} className="px-4 py-2.5">
                      <div className="h-4 w-full bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filteredTx.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No transactions match the current filter in {environment}.
                  </td>
                </tr>
              ) : (
                filteredTx.map((tx) => {
                  const receiptNumber = getReceiptNumber(tx);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {tx.txCategory.replace('_', ' ')}
                        {tx.hakikishaVerified && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-normal"> · Hakikisha</span>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-mono text-slate-700 dark:text-slate-300">
                        <div>{tx.phoneNumber}</div>
                        {tx.hakikishaAccountName && (
                          <div className="text-slate-500 dark:text-slate-400 font-sans">{tx.hakikishaAccountName}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-mono whitespace-nowrap">
                        {receiptNumber ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {receiptNumber}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 tabular-mono text-slate-700 dark:text-slate-300">
                        <div>{tx.accountReference ?? '—'}</div>
                        <div className="text-slate-400 truncate max-w-[200px]">
                          {tx.checkoutRequestId ?? tx.originatorConversationId ?? ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatKes(tx.amount)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusLabel status={tx.status} />
                      </td>
                      <td className="py-3 px-4 tabular-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTimestamp(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            openInspector({
                              title: `${tx.txCategory} Transaction #${tx.id}`,
                              subtitle: receiptNumber || tx.checkoutRequestId || tx.originatorConversationId || '',
                              requestPayload: tx.rawRequest,
                              responsePayload: tx.rawCallback,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Inspect</span>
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

      {/* Daraja Error Handling & Callback Diagnostics */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Daraja Error Handling & Diagnostics
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Captured HTTP, OAuth, ResultCode, and QueueTimeOut errors from Safaricom endpoints
            </p>
          </div>
          {(data?.kpis?.unresolvedErrors ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => resolveAllMutation.mutate()}
              disabled={resolveAllMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-600/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-xs font-medium disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{resolveAllMutation.isPending ? 'Resolving...' : 'Resolve All'}</span>
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {(data?.recentErrors ?? []).length === 0 ? (
            <div className="py-8 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No Daraja API or callback errors logged in {environment}.
            </div>
          ) : (
            (data?.recentErrors ?? []).map((errItem) => (
              <div
                key={errItem.id}
                className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <AlertCircle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      errItem.resolved ? 'text-slate-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {errItem.apiDomain} · {errItem.errorCode ?? 'ERROR'}
                      {errItem.httpStatus ? ` (HTTP ${errItem.httpStatus})` : ''}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                      {errItem.errorMessage}
                    </p>
                    <p className="text-xs text-slate-400 mt-1 tabular-mono">
                      {formatTimestamp(errItem.createdAt)}
                      {errItem.correlationId ? ` · ${errItem.correlationId}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      openInspector({
                        title: `Daraja ${errItem.apiDomain} Error #${errItem.id}`,
                        subtitle: `${errItem.errorCode ?? 'ERR'} · ${formatTimestamp(errItem.createdAt)}`,
                        requestPayload: errItem.requestPayload,
                        responsePayload: errItem.responsePayload,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Inspect
                  </button>
                  {errItem.resolved ? (
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                      Resolved
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => resolveMutation.mutate(errItem.id)}
                      disabled={resolveMutation.isPending}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
