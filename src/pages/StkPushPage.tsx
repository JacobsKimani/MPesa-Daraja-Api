import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, RefreshCw, Search, Smartphone } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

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
  const [manualCheckoutId, setManualCheckoutId] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['transactions', environment, 'STK_PUSH'],
    queryFn: () => api.listTransactions(environment, 'STK_PUSH'),
    refetchInterval: 10_000,
  });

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
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['transactions', environment, 'STK_PUSH'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      const cid = res.transaction.checkoutRequestId;
      if (cid) setManualCheckoutId(cid);
      showToast('success', `STK Push prompt sent (${cid ?? 'accepted'}). Waiting for customer PIN entry.`);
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
      showToast('info', `STK Query status: ${String(d['ResultDesc'] ?? d['ResponseDescription'] ?? 'Updated')}`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'STK Query failed.');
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">STK Push & Real-Time Transaction Query</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Initiate M-Pesa Express prompts and poll Safaricom transaction status in real time.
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
                Till / PartyB Override (optional)
              </label>
              <input
                type="text"
                value={partyB}
                onChange={(e) => setPartyB(e.target.value)}
                placeholder="Defaults to BusinessShortCode"
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="sm:col-span-2 pt-2">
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

        {/* Manual Transaction Status Query */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <Search className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Transaction Status Query</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Query Safaricom directly via <span className="tabular-mono">/mpesa/stkpushquery/v1/query</span> for any
              CheckoutRequestID.
            </p>

            <form onSubmit={handleManualQuery} className="space-y-4">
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
            </form>
          </div>
        </div>
      </div>

      {/* STK Transactions Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">STK Push Checkout Ledger</h2>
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
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4">Created</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500">
                    Loading STK requests...
                  </td>
                </tr>
              ) : (data?.transactions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No STK Push requests sent yet in {environment}.
                  </td>
                </tr>
              ) : (
                (data?.transactions ?? []).map((tx) => (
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
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-[200px] truncate">
                      {tx.resultDesc ?? '—'}
                    </td>
                    <td className="py-3 px-4 tabular-mono text-slate-500 whitespace-nowrap">
                      {formatTimestamp(tx.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
