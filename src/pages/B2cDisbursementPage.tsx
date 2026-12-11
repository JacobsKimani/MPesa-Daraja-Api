import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Send, ShieldAlert, Trash2 } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function B2cDisbursementPage() {
  const environment = useAppStore((s) => s.environment);
  const user = useAppStore((s) => s.user);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [commandId, setCommandId] = useState<'SalaryPayment' | 'BusinessPayment' | 'PromotionPayment'>(
    'BusinessPayment',
  );
  const [partyB, setPartyB] = useState('2547');
  const [amount, setAmount] = useState('100');
  const [remarks, setRemarks] = useState('Vendor settlement');
  const [occasion, setOccasion] = useState('Payout');
  const [requireHakikisha, setRequireHakikisha] = useState(true);

  const [regPhone, setRegPhone] = useState('');
  const [regName, setRegName] = useState('');
  const [hakikishaCheck, setHakikishaCheck] = useState<{ verified: boolean; name?: string } | null>(null);

  const { data: txData } = useQuery({
    queryKey: ['transactions', environment, 'B2C'],
    queryFn: () => api.listTransactions(environment, 'B2C'),
    refetchInterval: 10_000,
  });

  const { data: recipientsData } = useQuery({
    queryKey: ['hakikisha', 'B2C_RECIPIENT'],
    queryFn: () => api.listHakikisha('B2C_RECIPIENT'),
  });

  const disburseMutation = useMutation({
    mutationFn: () =>
      api.b2cDisburse({
        environment,
        commandId,
        amount: Number(amount),
        partyB,
        remarks,
        occasion,
        requireHakikisha,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'B2C'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      showToast(
        'success',
        `B2C disbursement submitted (${res.transaction.originatorConversationId ?? 'pending callback'}).`,
      );
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'B2C disbursement failed.');
    },
  });

  const saveRecipientMutation = useMutation({
    mutationFn: () =>
      api.saveHakikisha({
        lookupType: 'B2C_RECIPIENT',
        identifier: regPhone,
        registeredName: regName,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hakikisha', 'B2C_RECIPIENT'] });
      setRegPhone('');
      setRegName('');
      showToast('success', 'B2C Hakikisha recipient verified and saved.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to save recipient.');
    },
  });

  const deleteRecipientMutation = useMutation({
    mutationFn: (id: number) => api.deleteHakikisha(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['hakikisha', 'B2C_RECIPIENT'] });
    },
  });

  const runPreCheck = async () => {
    try {
      const res = await api.verifyHakikisha({
        lookupType: 'B2C_RECIPIENT',
        identifier: partyB,
      });
      setHakikishaCheck({ verified: res.verified, name: res.match?.registeredName });
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Recipient lookup failed');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    disburseMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">B2C Disbursements & B2C Hakikisha</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Execute RSA-encrypted Business-to-Customer payouts with pre-disbursement Hakikisha recipient verification.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* B2C Payout Form */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Automated B2C Payout</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  CommandID
                </label>
                <select
                  value={commandId}
                  onChange={(e) =>
                    setCommandId(e.target.value as 'SalaryPayment' | 'BusinessPayment' | 'PromotionPayment')
                  }
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="BusinessPayment">BusinessPayment</option>
                  <option value="SalaryPayment">SalaryPayment</option>
                  <option value="PromotionPayment">PromotionPayment</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Amount (KES)
                </label>
                <input
                  type="number"
                  required
                  min={10}
                  max={250000}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Recipient Phone (PartyB)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={partyB}
                  onChange={(e) => {
                    setPartyB(e.target.value);
                    setHakikishaCheck(null);
                  }}
                  placeholder="254712345678"
                  className="flex-1 px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={runPreCheck}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Verify Hakikisha
                </button>
              </div>
              {hakikishaCheck && (
                <div className="mt-2 flex items-center gap-1.5 text-xs">
                  {hakikishaCheck.verified ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                        Verified recipient: {hakikishaCheck.name}
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span className="text-rose-700 dark:text-rose-400">
                        Not found in B2C Hakikisha directory
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Remarks</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Occasion
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={requireHakikisha}
                onChange={(e) => setRequireHakikisha(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>Require B2C Hakikisha recipient verification before calling Daraja</span>
            </label>

            {user?.role !== 'admin' && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Administrator privileges required to authorize B2C disbursements.
              </p>
            )}

            <button
              type="submit"
              disabled={disburseMutation.isPending || user?.role !== 'admin'}
              className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {disburseMutation.isPending ? 'Disbursing...' : 'Authorize & Send B2C Payout'}
            </button>
          </form>
        </div>

        {/* B2C Hakikisha Directory */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            B2C Hakikisha Recipient Registry
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Register verified beneficiary phone numbers and legal names. Daraja Result callbacks also populate
            ReceiverPartyPublicName automatically.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRecipientMutation.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3"
          >
            <input
              type="text"
              required
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              placeholder="254712345678"
              className="px-3 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              placeholder="Recipient Legal Name"
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={saveRecipientMutation.isPending}
              className="px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90"
            >
              Save Recipient
            </button>
          </form>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {(recipientsData?.entries ?? []).length === 0 ? (
              <p className="py-6 text-center text-slate-500 dark:text-slate-400">
                No B2C recipients registered yet.
              </p>
            ) : (
              recipientsData!.entries.map((entry) => (
                <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="tabular-mono font-medium">{entry.identifier}</span>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-700 dark:text-slate-300">{entry.registeredName}</span>
                  </div>
                  {user?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => deleteRecipientMutation.mutate(entry.id)}
                      aria-label="Delete recipient"
                      className="p-1 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* B2C Payout Ledger */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">B2C Disbursement Ledger</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">Command</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Hakikisha Name</th>
                <th className="py-3 px-4">Receipt</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(txData?.transactions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No B2C disbursements initiated yet in {environment}.
                  </td>
                </tr>
              ) : (
                txData!.transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-medium">{tx.commandId ?? 'B2C'}</td>
                    <td className="py-3 px-4 tabular-mono">{tx.phoneNumber}</td>
                    <td className="py-3 px-4">{tx.hakikishaAccountName ?? '—'}</td>
                    <td className="py-3 px-4 tabular-mono">{tx.mpesaReceiptNumber ?? '—'}</td>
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
                            title: `B2C Disbursement #${tx.id}`,
                            subtitle: tx.originatorConversationId ?? '',
                            requestPayload: tx.rawRequest,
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
