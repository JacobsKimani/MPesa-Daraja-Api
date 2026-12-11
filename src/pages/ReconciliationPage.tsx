import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, Eye, RefreshCw, Wallet, Wifi } from 'lucide-react';
import { StatusLabel, formatKes, formatTimestamp } from '../components/StatusLabel.tsx';
import { api } from '../lib/api.ts';
import { useAppStore } from '../store/useAppStore.ts';

function defaultStartEnd() {
  // Safaricom Pull Transactions expects Africa/Nairobi (EAT, UTC+3) timestamps
  const eatOffsetMs = 3 * 60 * 60 * 1000;
  const nowEat = new Date(Date.now() + eatOffsetMs);
  const yesterdayEat = new Date(nowEat.getTime() - 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
  return { start: fmt(yesterdayEat), end: fmt(nowEat) };
}

export function ReconciliationPage() {
  const environment = useAppStore((s) => s.environment);
  const user = useAppStore((s) => s.user);
  const openInspector = useAppStore((s) => s.openInspector);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const initialWindow = defaultStartEnd();
  const [nominatedNumber, setNominatedNumber] = useState('2547');
  const [pullShortCode, setPullShortCode] = useState('');
  const [startDate, setStartDate] = useState(initialWindow.start);
  const [endDate, setEndDate] = useState(initialWindow.end);
  const [offsetValue, setOffsetValue] = useState('0');

  const [balPartyA, setBalPartyA] = useState('');
  const [balIdentifierType, setBalIdentifierType] = useState<'4' | '2' | '1'>('4');
  const [balRemarks, setBalRemarks] = useState('Treasury balance check');

  const { data: pullHistory } = useQuery({
    queryKey: ['pull-history', environment],
    queryFn: () => api.listPullHistory(environment),
  });

  const { data: balanceData } = useQuery({
    queryKey: ['account-balances', environment],
    queryFn: () => api.listBalances(environment),
    refetchInterval: 10_000,
  });

  const { data: statusData } = useQuery({
    queryKey: ['daraja-status', environment],
    queryFn: () => api.getDarajaStatus(environment),
    staleTime: 30_000,
  });

  const balanceResultUrl = statusData?.readiness?.callbackUrls?.balanceResultUrl ?? '';
  const isCallbackLocalOrDev =
    balanceResultUrl.startsWith('http://localhost') ||
    balanceResultUrl.includes('ais-dev-');

  const pullRegisterMutation = useMutation({
    mutationFn: () =>
      api.pullRegister({
        environment,
        nominatedNumber,
        shortCode: pullShortCode.trim() || undefined,
      }),
    onSuccess: (res) => {
      const daraja = (res.darajaResponse ?? {}) as Record<string, unknown>;
      const respStatus = String(daraja['Response Status'] ?? daraja['ResponseCode'] ?? '');
      const respDesc =
        (typeof daraja['Response Description'] === 'string' && daraja['Response Description']) ||
        (typeof daraja['ResponseMessage'] === 'string' && daraja['ResponseMessage']) ||
        '';
      if (respStatus && respStatus !== '200' && respStatus !== '0' && respStatus !== '1000') {
        showToast('error', `Pull registration rejected (${respStatus}): ${respDesc || 'Invalid request'}`);
      } else {
        showToast('success', respDesc || 'Pull Transactions API registered with Safaricom.');
      }
      openInspector({
        title: 'Pull Transactions Register Response',
        subtitle: `${environment.toUpperCase()} · /pulltransactions/v1/register`,
        responsePayload: res.darajaResponse,
      });
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Pull registration failed.');
    },
  });

  const pullQueryMutation = useMutation({
    mutationFn: () =>
      api.pullQuery({
        environment,
        startDate,
        endDate,
        offsetValue,
        shortCode: pullShortCode.trim() || undefined,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['pull-history', environment] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-summary', environment] });
      const daraja = (res.darajaResponse ?? {}) as Record<string, unknown>;
      const respCode = String(daraja['ResponseCode'] ?? '');
      const respMsg = typeof daraja['ResponseMessage'] === 'string' ? daraja['ResponseMessage'] : '';
      if (respCode === '1001' && res.run.totalPulled === 0) {
        showToast('info', respMsg || 'Safaricom returned 1001: No records found for this window/ShortCode.');
      } else {
        showToast(
          'success',
          `Reconciliation complete: ${res.run.totalPulled} pulled, ${res.run.recoveredCount} recovered, ${res.run.discrepancyCount} discrepancies.`,
        );
      }
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Pull query failed.');
    },
  });

  const balanceMutation = useMutation({
    mutationFn: () =>
      api.queryBalance({
        environment,
        identifierType: balIdentifierType,
        partyA: balPartyA.trim() || undefined,
        remarks: balRemarks,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account-balances', environment] });
      showToast('success', 'Account Balance query accepted. Waiting for Safaricom ResultURL callback.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Account balance query failed.');
    },
  });

  const [reachabilityStatus, setReachabilityStatus] = useState<{
    reachable: boolean;
    status: number | null;
    message: string;
  } | null>(null);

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

  const handlePullQuery = (e: FormEvent) => {
    e.preventDefault();
    pullQueryMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          Pull Transactions Reconciliation & Account Balance
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Reconcile missed callbacks over a time window via Pull Transactions API and query real-time M-Pesa float
          balances.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pull Transactions Period Query */}
        <div className="lg:col-span-2 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center gap-2">
            <ArrowDownUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pull Transactions Period Reconciliation
            </h2>
          </div>

          <form onSubmit={handlePullQuery} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Start Date (EAT UTC+3: YYYY-MM-DD HH:mm:ss)
              </label>
              <input
                type="text"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                End Date (EAT UTC+3: YYYY-MM-DD HH:mm:ss)
              </label>
              <input
                type="text"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                OffSetValue
              </label>
              <input
                type="text"
                value={offsetValue}
                onChange={(e) => setOffsetValue(e.target.value)}
                className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                ShortCode Override (Query & Registration, optional)
              </label>
              <input
                type="text"
                value={pullShortCode}
                onChange={(e) => setPullShortCode(e.target.value)}
                placeholder="Defaults to Settings ShortCode (e.g. Store #)"
                className="w-full px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={pullQueryMutation.isPending}
                className="px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-medium transition-colors"
              >
                {pullQueryMutation.isPending ? 'Pulling & Reconciling...' : 'Pull & Reconcile Period'}
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              One-Time Pull API ShortCode Registration
            </h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                pullRegisterMutation.mutate();
              }}
              className="flex flex-wrap items-center gap-3"
            >
              <input
                type="text"
                required
                value={nominatedNumber}
                onChange={(e) => setNominatedNumber(e.target.value)}
                placeholder="Nominated MSISDN (2547...)"
                className="flex-1 min-w-[200px] px-3.5 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={pullRegisterMutation.isPending || user?.role !== 'admin'}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {pullRegisterMutation.isPending ? 'Registering...' : 'Register Pull Endpoint'}
              </button>
            </form>
          </div>
        </div>

        {/* Account Balance Query */}
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Account Balance API</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Queries <span className="tabular-mono">POST /mpesa/accountbalance/v1/query</span> across Working, Utility,
            and Charges accounts.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              balanceMutation.mutate();
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                PartyA ShortCode / Till (optional)
              </label>
              <input
                type="text"
                value={balPartyA}
                onChange={(e) => setBalPartyA(e.target.value)}
                placeholder="Defaults to Settings ShortCode"
                className="w-full px-3 py-2 text-xs tabular-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                IdentifierType
              </label>
              <select
                value={balIdentifierType}
                onChange={(e) => setBalIdentifierType(e.target.value as '4' | '2' | '1')}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="4">4 — Organization ShortCode (Paybill / HO / Store)</option>
                <option value="2">2 — Till Number (Buy Goods)</option>
                <option value="1">1 — MSISDN</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Remarks</label>
              <input
                type="text"
                maxLength={100}
                value={balRemarks}
                onChange={(e) => setBalRemarks(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <button
              type="submit"
              disabled={balanceMutation.isPending}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${balanceMutation.isPending ? 'animate-spin' : ''}`} />
              <span>{balanceMutation.isPending ? 'Querying Balance...' : 'Query Live M-Pesa Balance'}</span>
            </button>

            {balanceResultUrl && (
              <div
                className={`p-3 rounded-lg border text-[11px] space-y-2 ${
                  isCallbackLocalOrDev || (reachabilityStatus && !reachabilityStatus.reachable)
                    ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-200'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="font-medium">
                  {isCallbackLocalOrDev
                    ? 'Callback URL may block Safaricom (snapshots will stay PENDING):'
                    : 'Active ResultURL:'}
                </div>
                <div className="tabular-mono break-all">{balanceResultUrl}</div>
                {isCallbackLocalOrDev && (
                  <div className="space-y-1">
                    <div>
                      AI Studio <span className="tabular-mono">ais-dev-*</span> and{' '}
                      <span className="tabular-mono">localhost</span> URLs require login/private access, so Safaricom
                      cannot POST callbacks here.
                    </div>
                    <div>
                      Fix: Deploy to Cloud Run (allow unauthenticated access) or run an HTTPS tunnel, then paste that
                      public <span className="tabular-mono">https://...</span> URL in{' '}
                      <Link to="/settings" className="underline font-semibold">
                        M-Pesa Settings → Public Callback Base URL Override
                      </Link>
                      .
                    </div>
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
          </form>
        </div>
      </div>

      {/* Balance Snapshots Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Account Balance Snapshots</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">ShortCode</th>
                <th className="py-3 px-4 text-right">Working</th>
                <th className="py-3 px-4 text-right">Utility</th>
                <th className="py-3 px-4 text-right">Charges Paid</th>
                <th className="py-3 px-4 text-right">Merchant</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Queried At</th>
                <th className="py-3 px-4 text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(balanceData?.balances ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No balance snapshots queried yet in {environment}.
                  </td>
                </tr>
              ) : (
                balanceData!.balances.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 tabular-mono font-medium">{b.shortcode}</td>
                    <td className="py-3 px-4 text-right tabular-mono">{b.workingBalance ? formatKes(b.workingBalance) : '—'}</td>
                    <td className="py-3 px-4 text-right tabular-mono">{b.utilityBalance ? formatKes(b.utilityBalance) : '—'}</td>
                    <td className="py-3 px-4 text-right tabular-mono">{b.chargesPaidBalance ? formatKes(b.chargesPaidBalance) : '—'}</td>
                    <td className="py-3 px-4 text-right tabular-mono">
                      {b.merchantAccountBalance ? formatKes(b.merchantAccountBalance) : '—'}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={b.status} />
                    </td>
                    <td className="py-3 px-4 tabular-mono text-slate-500">{formatTimestamp(b.queriedAt)}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openInspector({
                            title: `Account Balance Snapshot #${b.id}`,
                            subtitle: b.originatorConversationId ?? b.shortcode,
                            responsePayload: b.rawResult,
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

      {/* Pull Reconciliation History */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Pull Reconciliation Audit Log</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-3 px-4">Window</th>
                <th className="py-3 px-4">ShortCode</th>
                <th className="py-3 px-4 text-right">Pulled</th>
                <th className="py-3 px-4 text-right">Matched</th>
                <th className="py-3 px-4 text-right">Recovered</th>
                <th className="py-3 px-4 text-right">Discrepancies</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Payload</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(pullHistory?.runs ?? []).length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                    No Pull Transaction reconciliation runs recorded yet.
                  </td>
                </tr>
              ) : (
                pullHistory!.runs.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 tabular-mono">
                      {run.startDate} → {run.endDate}
                    </td>
                    <td className="py-3 px-4 tabular-mono">{run.shortcode}</td>
                    <td className="py-3 px-4 text-right tabular-mono">{run.totalPulled}</td>
                    <td className="py-3 px-4 text-right tabular-mono">{run.matchedCount}</td>
                    <td className="py-3 px-4 text-right tabular-mono text-emerald-700 dark:text-emerald-400">
                      {run.recoveredCount}
                    </td>
                    <td className="py-3 px-4 text-right tabular-mono text-rose-700 dark:text-rose-400">
                      {run.discrepancyCount}
                    </td>
                    <td className="py-3 px-4">
                      <StatusLabel status={run.status} />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          openInspector({
                            title: `Pull Reconciliation Run #${run.id}`,
                            subtitle: `${run.startDate} → ${run.endDate}`,
                            responsePayload: run.pulledPayload,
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
