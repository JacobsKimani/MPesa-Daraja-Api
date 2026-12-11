import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Landmark, ShieldAlert, Trash2 } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function C2bHakikishaPage() {
  const environment = useAppStore((s) => s.environment);
  const user = useAppStore((s) => s.user);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [shortCode, setShortCode] = useState('');
  const [responseType, setResponseType] = useState<'Completed' | 'Cancelled'>('Completed');

  const [accountRef, setAccountRef] = useState('');
  const [registeredName, setRegisteredName] = useState('');
  const [verifyIdentifier, setVerifyIdentifier] = useState('');
  const [verifyResult, setVerifyResult] = useState<{ verified: boolean; name?: string } | null>(null);

  const { data: txData } = useQuery({
    queryKey: ['transactions', environment, 'C2B'],
    queryFn: () => api.listTransactions(environment, 'C2B'),
    refetchInterval: 15_000,
  });

  const { data: hakikishaData } = useQuery({
    queryKey: ['hakikisha', 'C2B_ACCOUNT'],
    queryFn: () => api.listHakikisha('C2B_ACCOUNT'),
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      api.c2bRegister({
        environment,
        responseType,
        shortCode: shortCode.trim() || undefined,
      }),
    onSuccess: (res) => {
      showToast('success', 'C2B Validation & Confirmation URLs registered with Safaricom.');
      openInspector({
        title: 'C2B RegisterURL Response',
        subtitle: `${environment.toUpperCase()} · /mpesa/c2b/v2/registerurl`,
        responsePayload: res.darajaResponse,
      });
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'C2B URL registration failed.');
    },
  });

  const saveHakikishaMutation = useMutation({
    mutationFn: () =>
      api.saveHakikisha({
        lookupType: 'C2B_ACCOUNT',
        identifier: accountRef,
        registeredName,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hakikisha', 'C2B_ACCOUNT'] });
      setAccountRef('');
      setRegisteredName('');
      showToast('success', 'C2B Hakikisha account mapping saved.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to save Hakikisha record.');
    },
  });

  const deleteHakikishaMutation = useMutation({
    mutationFn: (id: number) => api.deleteHakikisha(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hakikisha', 'C2B_ACCOUNT'] });
    },
  });

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.verifyHakikisha({
        lookupType: 'C2B_ACCOUNT',
        identifier: verifyIdentifier,
      });
      setVerifyResult({
        verified: res.verified,
        name: res.match?.registeredName,
      });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Verification check failed');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">C2B Paybill & C2B Hakikisha</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Register C2B Validation/Confirmation webhooks and enforce C2B Hakikisha account-reference verification before
          settlement.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Register C2B URLs */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Register C2B URLs</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Calls <span className="tabular-mono">POST /mpesa/c2b/v2/registerurl</span> with your live ValidationURL and
            ConfirmationURL.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              registerMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ShortCode Override (optional)
                </label>
                <input
                  type="text"
                  value={shortCode}
                  onChange={(e) => setShortCode(e.target.value)}
                  placeholder="Uses configured ShortCode"
                  className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Default ResponseType
                </label>
                <select
                  value={responseType}
                  onChange={(e) => setResponseType(e.target.value as 'Completed' | 'Cancelled')}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="Completed">Completed (auto-complete on timeout)</option>
                  <option value="Cancelled">Cancelled (strict validation timeout)</option>
                </select>
              </div>
            </div>

            {user?.role !== 'admin' && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Administrator privileges required to register C2B URLs.
              </p>
            )}

            <button
              type="submit"
              disabled={registerMutation.isPending || user?.role !== 'admin'}
              className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-medium transition-colors"
            >
              {registerMutation.isPending ? 'Registering URLs...' : 'Register Validation & Confirmation URLs'}
            </button>
          </form>
        </div>

        {/* C2B Hakikisha Registry & Verification */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            C2B Hakikisha Account Directory
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            When entries exist here, incoming C2B Validation webhooks reject unknown BillRefNumbers with{' '}
            <span className="tabular-mono">C2B00012</span>.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveHakikishaMutation.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            <input
              type="text"
              required
              value={accountRef}
              onChange={(e) => setAccountRef(e.target.value)}
              placeholder="Account / BillRef"
              className="px-3 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={registeredName}
              onChange={(e) => setRegisteredName(e.target.value)}
              placeholder="Verified Customer Name"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={saveHakikishaMutation.isPending}
              className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90"
            >
              Add / Update Account
            </button>
          </form>

          <form onSubmit={handleVerify} className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input
              type="text"
              required
              value={verifyIdentifier}
              onChange={(e) => setVerifyIdentifier(e.target.value)}
              placeholder="Test BillRef lookup..."
              className="flex-1 px-3 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Verify Lookup
            </button>
          </form>

          {verifyResult && (
            <div className="flex items-center gap-2 text-xs">
              {verifyResult.verified ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Verified Account: {verifyResult.name}
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="text-rose-700 dark:text-rose-400">
                    Unverified AccountRef — Validation webhook would reject with C2B00012
                  </span>
                </>
              )}
            </div>
          )}

          <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {(hakikishaData?.entries ?? []).map((entry) => (
              <div key={entry.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="tabular-mono font-medium">{entry.identifier}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-700 dark:text-slate-300">{entry.registeredName}</span>
                </div>
                {user?.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => deleteHakikishaMutation.mutate(entry.id)}
                    aria-label="Remove entry"
                    className="p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* C2B Settled Payments */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Confirmed C2B Settlements</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">TransID</th>
                <th className="py-3 px-4">MSISDN</th>
                <th className="py-3 px-4">BillRefNumber</th>
                <th className="py-3 px-4">Hakikisha Name</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4 text-right">JSON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(txData?.transactions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No C2B confirmation callbacks received yet in {environment}.
                  </td>
                </tr>
              ) : (
                txData!.transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 tabular-mono font-medium">{tx.mpesaReceiptNumber ?? '—'}</td>
                    <td className="py-3 px-4 tabular-mono">{tx.phoneNumber}</td>
                    <td className="py-3 px-4 tabular-mono">{tx.accountReference ?? '—'}</td>
                    <td className="py-3 px-4">
                      {tx.hakikishaAccountName ?? '—'}
                      {tx.hakikishaVerified && (
                        <span className="text-emerald-600 dark:text-emerald-400"> · Verified</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right tabular-mono font-semibold">{formatKes(tx.amount)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={tx.status} />
                    </td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(tx.createdAt)}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openInspector({
                            title: `C2B Settlement #${tx.id}`,
                            subtitle: tx.mpesaReceiptNumber ?? '',
                            responsePayload: tx.rawCallback,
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
