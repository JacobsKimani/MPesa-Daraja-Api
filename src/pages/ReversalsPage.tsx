import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, RotateCcw, Wifi } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function ReversalsPage() {
  const environment = useAppStore((s) => s.environment);
  const user = useAppStore((s) => s.user);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [transactionId, setTransactionId] = useState('');
  const [amount, setAmount] = useState('');
  const [receiverParty, setReceiverParty] = useState('');
  const [recieverIdentifierType, setRecieverIdentifierType] = useState<'11' | '4' | '2' | '1'>('11');
  const [remarks, setRemarks] = useState('Erroneous duplicate transaction');
  const [occasion, setOccasion] = useState('Reversal');
  const [reachabilityStatus, setReachabilityStatus] = useState<{
    reachable: boolean;
    status: number | null;
    message: string;
  } | null>(null);

  const { data } = useQuery({
    queryKey: ['reversals', environment],
    queryFn: () => api.listReversals(environment),
    refetchInterval: 10_000,
  });

  const { data: statusData } = useQuery({
    queryKey: ['daraja-status', environment],
    queryFn: () => api.getDarajaStatus(environment),
    staleTime: 30_000,
  });

  const reversalResultUrl = statusData?.readiness?.callbackUrls?.reversalResultUrl ?? '';
  const isCallbackLocalOrDev =
    reversalResultUrl.startsWith('http://localhost') ||
    reversalResultUrl.includes('ais-dev-');

  const reversalMutation = useMutation({
    mutationFn: () =>
      api.submitReversal({
        environment,
        transactionId,
        amount: Number(amount),
        receiverParty: receiverParty.trim() || undefined,
        recieverIdentifierType,
        remarks,
        occasion,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['reversals', environment] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      setTransactionId('');
      setAmount('');
      showToast(
        'success',
        `Reversal submitted (${res.reversal.originatorConversationId ?? 'pending Safaricom callback'}).`,
      );
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Transaction reversal failed.');
    },
  });

  const reachabilityMutation = useMutation({
    mutationFn: () => api.testCallbackReachability({ environment }),
    onSuccess: (res) => {
      setReachabilityStatus(res);
      showToast(res.reachable ? 'success' : 'error', res.message);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Reachability check failed.');
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    reversalMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Transaction Reversals API</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Reverse erroneous C2B/STK M-Pesa transactions via <span className="tabular-mono">/mpesa/reversal/v1/request</span>.
        </p>
      </div>

      <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 max-w-3xl space-y-5">
        <div className="flex items-center gap-2">
          <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Request Transaction Reversal</h2>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              M-Pesa Receipt ID (TransactionID)
            </label>
            <input
              type="text"
              required
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="PDU91HIVIT"
              className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Exact Amount (KES)
            </label>
            <input
              type="number"
              required
              min={0.01}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              ReceiverParty ShortCode (optional)
            </label>
            <input
              type="text"
              value={receiverParty}
              onChange={(e) => setReceiverParty(e.target.value)}
              placeholder="Defaults to BusinessShortCode"
              className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              RecieverIdentifierType
            </label>
            <select
              value={recieverIdentifierType}
              onChange={(e) => setRecieverIdentifierType(e.target.value as '11' | '4' | '2' | '1')}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="11">11 — Organization ShortCode (Standard)</option>
              <option value="4">4 — Organization ShortCode (Alt)</option>
              <option value="2">2 — Till Number</option>
              <option value="1">1 — MSISDN</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Occasion</label>
            <input
              type="text"
              maxLength={100}
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Reversal Reason / Remarks
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          {user?.role !== 'admin' && (
            <p className="sm:col-span-2 text-xs text-amber-700 dark:text-amber-400">
              Administrator privileges required to submit transaction reversals.
            </p>
          )}

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={reversalMutation.isPending || user?.role !== 'admin'}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {reversalMutation.isPending ? 'Submitting Reversal...' : 'Submit Reversal Request'}
            </button>
          </div>
        </form>

        {reversalResultUrl && (
          <div
            className={`p-3 rounded-lg border text-[11px] space-y-2 ${
              isCallbackLocalOrDev || (reachabilityStatus && !reachabilityStatus.reachable)
                ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-200'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400'
            }`}
          >
            <div className="font-medium">
              {isCallbackLocalOrDev
                ? 'Reversal ResultURL may block Safaricom (reversals will stay PENDING):'
                : 'Active Reversal ResultURL:'}
            </div>
            <div className="tabular-mono break-all">{reversalResultUrl}</div>
            {isCallbackLocalOrDev && (
              <div>
                Set a public HTTPS URL (without Google login/IAP) in{' '}
                <Link to="/settings" className="underline font-semibold">
                  M-Pesa Settings → Public Callback Base URL Override
                </Link>{' '}
                or deploy to Cloud Run so Safaricom can POST reversal callbacks.
              </div>
            )}
            {reachabilityStatus && (
              <div className="font-medium">
                {reachabilityStatus.reachable ? 'Verified reachable: ' : 'Blocked: '}
                {reachabilityStatus.message}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => reachabilityMutation.mutate()}
                disabled={reachabilityMutation.isPending}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-current/25 hover:bg-black/5 dark:hover:bg-white/5 font-medium"
              >
                <Wifi className="w-3 h-3" />
                <span>{reachabilityMutation.isPending ? 'Testing...' : 'Test Reachability'}</span>
              </button>
              <Link
                to="/settings"
                className="inline-flex items-center px-2.5 py-1 rounded border border-current/25 hover:bg-black/5 dark:hover:bg-white/5 font-medium"
              >
                Open M-Pesa Settings
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Reversals Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Reversal Audit Ledger</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">TransactionID</th>
                <th className="py-3 px-4">ReceiverParty</th>
                <th className="py-3 px-4">Remarks</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">JSON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.reversals ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No reversal requests recorded yet in {environment}.
                  </td>
                </tr>
              ) : (
                (data?.reversals ?? []).map((rev) => (
                  <tr key={rev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 tabular-mono font-medium">{rev.transactionId}</td>
                    <td className="py-3 px-4 tabular-mono">{rev.receiverParty}</td>
                    <td className="py-3 px-4">{rev.remarks}</td>
                    <td className="py-3 px-4 text-right tabular-mono font-semibold">{formatKes(rev.amount)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={rev.status} />
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{rev.resultDesc ?? '—'}</td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(rev.createdAt)}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openInspector({
                            title: `Reversal #${rev.id} (${rev.transactionId})`,
                            subtitle: rev.originatorConversationId ?? '',
                            responsePayload: rev.rawCallback,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Inspect</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
