import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Eye, FileText, Plus, Trash2 } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

export function BillManagerPage() {
  const environment = useAppStore((s) => s.environment);
  const user = useAppStore((s) => s.user);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  // Opt-In state
  const [optEmail, setOptEmail] = useState('');
  const [optContact, setOptContact] = useState('2547');
  const [sendReminders, setSendReminders] = useState<'1' | '0'>('1');

  // Single Invoice state
  const [externalReference, setExternalReference] = useState(() => `INV-${Date.now().toString().slice(-6)}`);
  const [invoiceName, setInvoiceName] = useState('Monthly Subscription');
  const [billedFullName, setBilledFullName] = useState('');
  const [billedPhoneNumber, setBilledPhoneNumber] = useState('2547');
  const [billedPeriod, setBilledPeriod] = useState('December 2026');
  const [accountReference, setAccountReference] = useState('ACC-1001');
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));
  const [items, setItems] = useState<{ itemName: string; amount: string }[]>([
    { itemName: 'Service Fee', amount: '500' },
  ]);

  const { data } = useQuery({
    queryKey: ['bill-invoices', environment],
    queryFn: () => api.listBillInvoices(environment),
    refetchInterval: 15_000,
  });

  const optInMutation = useMutation({
    mutationFn: () =>
      api.billManagerOptIn({
        environment,
        email: optEmail,
        officialContact: optContact,
        sendReminders,
      }),
    onSuccess: (res) => {
      showToast('success', 'Bill Manager Opt-In submitted to Safaricom.');
      openInspector({
        title: 'Bill Manager Opt-In Response',
        subtitle: `${environment.toUpperCase()} · /v1/billmanager-invoice/optin`,
        responsePayload: res.darajaResponse,
      });
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Bill Manager opt-in failed.');
    },
  });

  const createInvoiceMutation = useMutation({
    mutationFn: () =>
      api.createBillInvoice({
        environment,
        externalReference,
        invoiceName,
        billedFullName,
        billedPhoneNumber,
        billedPeriod,
        accountReference,
        dueDate,
        items: items.map((i) => ({ itemName: i.itemName, amount: Number(i.amount) })),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bill-invoices', environment] });
      setExternalReference(`INV-${Date.now().toString().slice(-6)}`);
      setBilledFullName('');
      showToast('success', 'Bill Manager e-invoice created and pushed to Safaricom.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Invoice creation failed.');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (ref: string) => api.cancelBillInvoice({ environment, externalReference: ref }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['bill-invoices', environment] });
      showToast('info', 'Invoice cancelled on Daraja Bill Manager.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to cancel invoice.');
    },
  });

  const totalAmount = items.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);

  const handleInvoiceSubmit = (e: FormEvent) => {
    e.preventDefault();
    createInvoiceMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">M-Pesa Bill Manager API</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Onboard shortcodes, issue itemized digital invoices with SMS reminders, and reconcile payments automatically.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Create Single Invoice */}
        <div className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Issue Single Invoice</h2>
            </div>
            <span className="text-sm font-semibold tabular-mono text-emerald-700 dark:text-emerald-400">
              Total {formatKes(totalAmount)}
            </span>
          </div>

          <form onSubmit={handleInvoiceSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                External Reference
              </label>
              <input
                type="text"
                required
                value={externalReference}
                onChange={(e) => setExternalReference(e.target.value)}
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Invoice Title
              </label>
              <input
                type="text"
                required
                value={invoiceName}
                onChange={(e) => setInvoiceName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Billed Customer Name
              </label>
              <input
                type="text"
                required
                value={billedFullName}
                onChange={(e) => setBilledFullName(e.target.value)}
                placeholder="John Kamau"
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Billed Phone (MSISDN)
              </label>
              <input
                type="text"
                required
                value={billedPhoneNumber}
                onChange={(e) => setBilledPhoneNumber(e.target.value)}
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Account Reference
              </label>
              <input
                type="text"
                required
                value={accountReference}
                onChange={(e) => setAccountReference(e.target.value)}
                className="w-full px-3.5 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Billing Period
                </label>
                <input
                  type="text"
                  required
                  value={billedPeriod}
                  onChange={(e) => setBilledPeriod(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Due Date</label>
                <input
                  type="date"
                  required
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="sm:col-span-2 space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Invoice Line Items</span>
                <button
                  type="button"
                  onClick={() => setItems((prev) => [...prev, { itemName: '', amount: '100' }])}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add item</span>
                </button>
              </div>
              {items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Item description"
                    value={item.itemName}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, itemName: e.target.value } : row)),
                      )
                    }
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    required
                    min={1}
                    placeholder="Amount"
                    value={item.amount}
                    onChange={(e) =>
                      setItems((prev) => prev.map((row, i) => (i === idx ? { ...row, amount: e.target.value } : row)))
                    }
                    className="w-32 px-3 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove item"
                      className="p-2 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="sm:col-span-2 pt-2">
              <button
                type="submit"
                disabled={createInvoiceMutation.isPending}
                className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
              >
                {createInvoiceMutation.isPending ? 'Issuing Invoice...' : 'Push Invoice to Bill Manager'}
              </button>
            </div>
          </form>
        </div>

        {/* Bill Manager Opt-In */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Bill Manager Opt-In</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Registers your organization with <span className="tabular-mono">/v1/billmanager-invoice/optin</span> to
            obtain your <span className="tabular-mono">appKey</span>.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              optInMutation.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Official Billing Email
              </label>
              <input
                type="email"
                required
                value={optEmail}
                onChange={(e) => setOptEmail(e.target.value)}
                placeholder="billing@company.co.ke"
                className="w-full px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Support Phone Contact
              </label>
              <input
                type="text"
                required
                value={optContact}
                onChange={(e) => setOptContact(e.target.value)}
                className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Automated SMS Reminders
              </label>
              <select
                value={sendReminders}
                onChange={(e) => setSendReminders(e.target.value as '1' | '0')}
                className="w-full px-3.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="1">Enabled (1)</option>
                <option value="0">Disabled (0)</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={optInMutation.isPending || user?.role !== 'admin'}
              className="w-full py-2.5 px-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50"
            >
              {optInMutation.isPending ? 'Submitting Opt-In...' : 'Opt-In to Bill Manager'}
            </button>
          </form>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Digital Invoices & Payments</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">External Ref</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Invoice</th>
                <th className="py-3 px-4">Due Date</th>
                <th className="py-3 px-4 text-right">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">M-Pesa Receipt</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.invoices ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    No Bill Manager invoices issued yet in {environment}.
                  </td>
                </tr>
              ) : (
                (data?.invoices ?? []).map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 tabular-mono font-medium">{inv.externalReference}</td>
                    <td className="py-3 px-4">
                      <div>{inv.billedFullName}</div>
                      <div className="tabular-mono text-slate-500">{inv.billedPhoneNumber}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div>{inv.invoiceName}</div>
                      <div className="text-slate-500">
                        {inv.accountReference} · {inv.billedPeriod}
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-mono">{inv.dueDate}</td>
                    <td className="py-3 px-4 text-right tabular-mono font-semibold">{formatKes(inv.amount)}</td>
                    <td className="py-3 px-4">
                      <StatusLabel status={inv.status} />
                    </td>
                    <td className="py-3 px-4 tabular-mono">
                      {inv.mpesaReceiptNumber ?? '—'}
                      {inv.paidAt && <div className="text-slate-400">{formatTimestamp(inv.paidAt)}</div>}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {inv.status === 'ISSUED' && (
                        <button
                          type="button"
                          onClick={() => cancelMutation.mutate(inv.externalReference)}
                          disabled={cancelMutation.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          openInspector({
                            title: `Invoice ${inv.externalReference}`,
                            subtitle: inv.invoiceName,
                            requestPayload: inv.items,
                            responsePayload: inv.rawResponse,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700"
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
