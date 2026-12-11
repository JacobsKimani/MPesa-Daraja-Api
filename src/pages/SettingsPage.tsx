import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Wifi,
  X,
} from 'lucide-react';
import { api, type SecretFieldStatus } from '../lib/api.ts';
import { useAppStore, type DarajaEnvironment } from '../store/useAppStore.ts';

function FieldSourceTag({
  saved,
  onClear,
}: {
  saved: boolean;
  onClear?: () => void;
}) {
  if (!saved) {
    return <span className="text-xs text-slate-400 dark:text-slate-500">Not set</span>;
  }
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <span className="tabular-mono text-emerald-700 dark:text-emerald-400">Saved in DB</span>
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="text-rose-600 dark:text-rose-400 hover:underline font-medium"
        >
          Clear
        </button>
      )}
    </span>
  );
}

function CredentialInput({
  id,
  label,
  hint,
  value,
  onChange,
  placeholder,
  isSaved,
  maskedPlaceholder,
  savedPlainValue,
  isEditing,
  onStartEdit,
  onCancelEdit,
  onClear,
  isSecret = true,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  isSaved: boolean;
  maskedPlaceholder?: string | null;
  savedPlainValue?: string | null;
  isEditing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onClear?: () => void;
  isSecret?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const [revealSaved, setRevealSaved] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const locked = isSaved && !isEditing;
  const canRevealSaved = Boolean(locked && savedPlainValue);

  useEffect(() => {
    setRevealSaved(false);
  }, [savedPlainValue, isSaved, isEditing]);

  const handleEditClick = () => {
    setVisible(false);
    setRevealSaved(false);
    onStartEdit();
    setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  };

  const handleCancelClick = () => {
    setVisible(false);
    setRevealSaved(false);
    onCancelEdit();
  };

  const resolvedType = locked ? 'text' : isSecret && !visible ? 'password' : 'text';
  const resolvedValue = locked ? (revealSaved && savedPlainValue ? savedPlainValue : '') : value;
  const resolvedPlaceholder = locked ? maskedPlaceholder || '************' : placeholder;
  const paddingRightClass = locked ? (canRevealSaved ? 'pr-28' : 'pr-20') : isSecret ? 'pr-28' : 'pr-22';

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
        <label htmlFor={id} className="text-xs font-medium text-slate-700 dark:text-slate-300">
          {label}
        </label>
        <FieldSourceTag saved={isSaved} onClear={onClear} />
      </div>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type={resolvedType}
          value={resolvedValue}
          disabled={locked && !revealSaved}
          readOnly={locked && revealSaved}
          onChange={(e) => onChange(e.target.value)}
          placeholder={resolvedPlaceholder}
          autoComplete="off"
          className={`w-full ${paddingRightClass} px-3.5 py-2 text-sm tabular-mono rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
            locked
              ? revealSaved
                ? 'border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100'
                : 'border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 placeholder:text-slate-700 dark:placeholder:text-slate-300 placeholder:tracking-widest cursor-not-allowed'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100'
          }`}
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {canRevealSaved && (
            <button
              type="button"
              onClick={() => setRevealSaved((v) => !v)}
              aria-label={revealSaved ? `Hide saved ${label}` : `Show saved ${label}`}
              title={revealSaved ? `Hide saved ${label}` : `Show saved ${label}`}
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
            >
              {revealSaved ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
          {!locked && isSecret && (
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              aria-label={visible ? `Hide ${label}` : `Show ${label}`}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
          {isSaved &&
            (locked ? (
              <button
                type="button"
                onClick={handleEditClick}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <Pencil className="w-3 h-3" />
                <span>Edit</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelClick}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="w-3 h-3" />
                <span>Cancel</span>
              </button>
            ))}
        </div>
      </div>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

type FieldKey =
  | 'shortcode'
  | 'callbackBaseUrl'
  | 'consumerKey'
  | 'consumerSecret'
  | 'passkey'
  | 'initiatorName'
  | 'securityCredential'
  | 'initiatorPassword'
  | 'certPem'
  | 'billManagerKey';

export function SettingsPage() {
  const globalEnv = useAppStore((s) => s.environment);
  const setGlobalEnv = useAppStore((s) => s.setEnvironment);
  const user = useAppStore((s) => s.user);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();

  const [targetEnv, setTargetEnv] = useState<DarajaEnvironment>(globalEnv);
  const [shortcode, setShortcode] = useState('');
  const [callbackBaseUrl, setCallbackBaseUrl] = useState('');
  const [consumerKey, setConsumerKey] = useState('');
  const [consumerSecret, setConsumerSecret] = useState('');
  const [passkey, setPasskey] = useState('');
  const [initiatorName, setInitiatorName] = useState('');
  const [securityCredential, setSecurityCredential] = useState('');
  const [initiatorPassword, setInitiatorPassword] = useState('');
  const [certPem, setCertPem] = useState('');
  const [billManagerKey, setBillManagerKey] = useState('');
  const [editingFields, setEditingFields] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [reachabilityResult, setReachabilityResult] = useState<{
    reachable: boolean;
    status: number | null;
    pingUrl: string;
    message: string;
  } | null>(null);
  const certTextareaRef = useRef<HTMLTextAreaElement>(null);

  const isAdmin = user?.role === 'admin';

  const { data: statusData } = useQuery({
    queryKey: ['daraja-status', targetEnv],
    queryFn: () => api.getDarajaStatus(targetEnv),
  });

  const { data: settingsData, isLoading } = useQuery({
    queryKey: ['daraja-settings', targetEnv],
    queryFn: () => api.getDarajaSettings(targetEnv),
    enabled: isAdmin,
  });

  useEffect(() => {
    setTargetEnv(globalEnv);
  }, [globalEnv]);

  const resetFormInputs = () => {
    setShortcode('');
    setCallbackBaseUrl('');
    setInitiatorName('');
    setConsumerKey('');
    setConsumerSecret('');
    setPasskey('');
    setSecurityCredential('');
    setInitiatorPassword('');
    setCertPem('');
    setBillManagerKey('');
    setEditingFields({});
  };

  useEffect(() => {
    resetFormInputs();
  }, [targetEnv]);

  const startEditing = (field: FieldKey) => {
    setEditingFields((prev) => ({ ...prev, [field]: true }));
  };

  const cancelEditing = (field: FieldKey, clearSetter: (val: string) => void) => {
    clearSetter('');
    setEditingFields((prev) => ({ ...prev, [field]: false }));
  };

  const invalidateAllStatus = () => {
    queryClient.invalidateQueries({ queryKey: ['daraja-status'] });
    queryClient.invalidateQueries({ queryKey: ['daraja-settings', targetEnv] });
  };

  const saveMutation = useMutation({
    mutationFn: () =>
      api.saveDarajaSettings({
        environment: targetEnv,
        shortcode: shortcode.trim() || undefined,
        callbackBaseUrl: callbackBaseUrl.trim() || undefined,
        consumerKey: consumerKey.trim() || undefined,
        consumerSecret: consumerSecret.trim() || undefined,
        passkey: passkey.trim() || undefined,
        initiatorName: initiatorName.trim() || undefined,
        securityCredential: securityCredential.trim() || undefined,
        initiatorPassword: initiatorPassword.trim() || undefined,
        certPem: certPem.trim() || undefined,
        billManagerKey: billManagerKey.trim() || undefined,
      }),
    onSuccess: () => {
      resetFormInputs();
      invalidateAllStatus();
      showToast('success', `Saved encrypted Daraja ${targetEnv} credentials.`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to save M-Pesa credentials.');
    },
  });

  const clearFieldMutation = useMutation({
    mutationFn: (field: FieldKey) =>
      api.saveDarajaSettings({
        environment: targetEnv,
        clearFields: [field],
      }),
    onSuccess: (_data, field) => {
      setEditingFields((prev) => ({ ...prev, [field]: false }));
      invalidateAllStatus();
      showToast('info', 'Cleared saved credential.');
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to clear field.');
    },
  });

  const resetMutation = useMutation({
    mutationFn: () => api.resetDarajaSettings(targetEnv),
    onSuccess: () => {
      resetFormInputs();
      invalidateAllStatus();
      showToast('info', `Cleared all saved database credentials for ${targetEnv}.`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Failed to reset settings.');
    },
  });

  const testOAuthMutation = useMutation({
    mutationFn: () => api.testDarajaOAuth(targetEnv),
    onSuccess: (res) => {
      showToast('success', `Safaricom ${res.environment} OAuth handshake succeeded (${res.baseUrl}).`);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'OAuth connection test failed.');
    },
  });

  const testReachabilityMutation = useMutation({
    mutationFn: () =>
      api.testCallbackReachability({
        environment: targetEnv,
        baseUrl: callbackBaseUrl.trim() || undefined,
      }),
    onSuccess: (res) => {
      setReachabilityResult(res);
      showToast(res.reachable ? 'success' : 'error', res.message);
    },
    onError: (err) => {
      showToast('error', err instanceof Error ? err.message : 'Callback reachability test failed.');
    },
  });

  const hasDraftInput = Boolean(
    shortcode.trim() ||
      callbackBaseUrl.trim() ||
      consumerKey.trim() ||
      consumerSecret.trim() ||
      passkey.trim() ||
      initiatorName.trim() ||
      securityCredential.trim() ||
      initiatorPassword.trim() ||
      certPem.trim() ||
      billManagerKey.trim(),
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!hasDraftInput) {
      showToast('info', 'Click Edit on a field or enter a new credential value before saving.');
      return;
    }
    saveMutation.mutate();
  };

  const handleCopy = async (label: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(label);
      setTimeout(() => setCopiedUrl(null), 2000);
    } catch {
      showToast('info', url);
    }
  };

  const readiness = settingsData?.settings.readiness ?? statusData?.readiness;
  const settings = settingsData?.settings;

  const isCertSaved = settings?.certSource === 'database';
  const isCertLocked = isCertSaved && !editingFields.certPem;

  const secretStatus = (s?: SecretFieldStatus) => ({
    isSaved: Boolean(s?.configured),
    maskedPlaceholder: s?.masked ?? null,
  });

  const callbackEntries = readiness?.callbackUrls
    ? [
        { label: 'STK Push CallBackURL', url: readiness.callbackUrls.stkCallbackUrl },
        { label: 'C2B ConfirmationURL', url: readiness.callbackUrls.c2bConfirmationUrl },
        { label: 'C2B ValidationURL', url: readiness.callbackUrls.c2bValidationUrl },
        { label: 'B2C ResultURL', url: readiness.callbackUrls.b2cResultUrl },
        { label: 'B2C QueueTimeOutURL', url: readiness.callbackUrls.b2cTimeoutUrl },
        { label: 'Account Balance ResultURL', url: readiness.callbackUrls.balanceResultUrl },
        { label: 'Account Balance QueueTimeOutURL', url: readiness.callbackUrls.balanceTimeoutUrl },
        { label: 'Reversal ResultURL', url: readiness.callbackUrls.reversalResultUrl },
        { label: 'Reversal QueueTimeOutURL', url: readiness.callbackUrls.reversalTimeoutUrl },
        { label: 'Pull Transactions CallBackURL', url: readiness.callbackUrls.pullCallbackUrl },
        { label: 'Bill Manager callbackurl', url: readiness.callbackUrls.billManagerCallbackUrl },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">M-Pesa Daraja Settings</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Save your Safaricom Sandbox and Production merchant credentials directly in the database. Saved values are
            masked in asterisk placeholders—click Edit on any field to update it.
          </p>
        </div>

        <div className="flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
          <button
            type="button"
            onClick={() => {
              setTargetEnv('sandbox');
              setGlobalEnv('sandbox');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              targetEnv === 'sandbox'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Sandbox Credentials
          </button>
          <button
            type="button"
            onClick={() => {
              setTargetEnv('production');
              setGlobalEnv('production');
            }}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
              targetEnv === 'production'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            Production Credentials
          </button>
        </div>
      </div>

      {/* API Readiness Matrix */}
      {readiness && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Daraja OAuth', ready: readiness.hasOAuth },
            { label: 'STK Push & Query', ready: readiness.hasStk },
            { label: 'C2B Paybill / Till', ready: readiness.hasC2b },
            { label: 'B2C / Balance / Reversal', ready: readiness.hasB2cAndSecurity },
            { label: 'Bill Manager', ready: readiness.hasBillManager },
          ].map((cap) => (
            <div
              key={cap.label}
              className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
            >
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{cap.label}</span>
              <span
                className={`text-xs font-semibold tabular-mono ${
                  cap.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {cap.ready ? 'Ready' : 'Incomplete'}
              </span>
            </div>
          ))}
        </div>
      )}

      {!isAdmin ? (
        <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-3">
          <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Admin access required</h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              Only workspace administrators can configure or test Safaricom Daraja merchant credentials.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Card 1: Core OAuth & STK Push */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Core App, OAuth & STK Push ({targetEnv === 'production' ? 'api.safaricom.co.ke' : 'sandbox.safaricom.co.ke'})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Required for OAuth bearer tokens, M-Pesa Express STK Push, C2B RegisterURL, and Pull Transactions.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => testOAuthMutation.mutate()}
                disabled={testOAuthMutation.isPending || isLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                {testOAuthMutation.isPending ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                <span>Test Live OAuth</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CredentialInput
                id="daraja-shortcode"
                label="Business ShortCode (Paybill or Store / HO Number)"
                hint="For Paybill use your Paybill number. For Buy Goods Till use your Store / Head Office number here and pass the Till number as PartyB."
                value={shortcode}
                onChange={setShortcode}
                placeholder={targetEnv === 'sandbox' ? '174379' : 'Your live Paybill or Store number'}
                isSaved={settings?.shortcodeSource === 'database'}
                maskedPlaceholder={settings?.shortcode || null}
                savedPlainValue={settings?.shortcodeValue || null}
                isEditing={Boolean(editingFields.shortcode)}
                onStartEdit={() => startEditing('shortcode')}
                onCancelEdit={() => cancelEditing('shortcode', setShortcode)}
                onClear={() => clearFieldMutation.mutate('shortcode')}
                isSecret={false}
              />

              <CredentialInput
                id="daraja-passkey"
                label="Lipa na M-Pesa Online Passkey (STK Push)"
                value={passkey}
                onChange={setPasskey}
                placeholder="Paste Daraja STK Passkey"
                {...secretStatus(settings?.passkey)}
                isEditing={Boolean(editingFields.passkey)}
                onStartEdit={() => startEditing('passkey')}
                onCancelEdit={() => cancelEditing('passkey', setPasskey)}
                onClear={() => clearFieldMutation.mutate('passkey')}
              />

              <CredentialInput
                id="daraja-consumer-key"
                label="Consumer Key"
                value={consumerKey}
                onChange={setConsumerKey}
                placeholder="Daraja App Consumer Key"
                {...secretStatus(settings?.consumerKey)}
                isEditing={Boolean(editingFields.consumerKey)}
                onStartEdit={() => startEditing('consumerKey')}
                onCancelEdit={() => cancelEditing('consumerKey', setConsumerKey)}
                onClear={() => clearFieldMutation.mutate('consumerKey')}
              />

              <CredentialInput
                id="daraja-consumer-secret"
                label="Consumer Secret"
                value={consumerSecret}
                onChange={setConsumerSecret}
                placeholder="Daraja App Consumer Secret"
                {...secretStatus(settings?.consumerSecret)}
                isEditing={Boolean(editingFields.consumerSecret)}
                onStartEdit={() => startEditing('consumerSecret')}
                onCancelEdit={() => cancelEditing('consumerSecret', setConsumerSecret)}
                onClear={() => clearFieldMutation.mutate('consumerSecret')}
              />

              <div className="md:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <CredentialInput
                  id="daraja-callback-base-url"
                  label="Public Callback Base URL Override (optional — fixes ais-dev / localhost PENDING callbacks)"
                  hint="Paste a public HTTPS URL without Google login/IAP (e.g., your deployed Cloud Run URL https://your-service.run.app). Overrides APP_URL for all Daraja webhooks."
                  value={callbackBaseUrl}
                  onChange={setCallbackBaseUrl}
                  placeholder="https://your-deployed-service.run.app"
                  isSaved={Boolean(settings?.callbackBaseUrl)}
                  maskedPlaceholder={settings?.callbackBaseUrl || null}
                  savedPlainValue={settings?.callbackBaseUrl || null}
                  isEditing={Boolean(editingFields.callbackBaseUrl)}
                  onStartEdit={() => startEditing('callbackBaseUrl')}
                  onCancelEdit={() => cancelEditing('callbackBaseUrl', setCallbackBaseUrl)}
                  onClear={() => clearFieldMutation.mutate('callbackBaseUrl')}
                  isSecret={false}
                />
              </div>
            </div>
          </div>

          {/* Card 2: SecurityCredential, B2C, Account Balance & Reversals */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-4">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  B2C, Account Balance & Reversal Security
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Provide your pre-encrypted <span className="tabular-mono">SecurityCredential</span> directly, or supply{' '}
                  <span className="tabular-mono">Initiator Password</span> to encrypt automatically using the active
                  Safaricom certificate.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <CredentialInput
                id="daraja-initiator"
                label="Initiator Name"
                value={initiatorName}
                onChange={setInitiatorName}
                placeholder={targetEnv === 'sandbox' ? 'testapi' : 'M-Pesa Org Portal API Operator'}
                isSaved={settings?.initiatorNameSource === 'database'}
                maskedPlaceholder={settings?.initiatorName || null}
                isEditing={Boolean(editingFields.initiatorName)}
                onStartEdit={() => startEditing('initiatorName')}
                onCancelEdit={() => cancelEditing('initiatorName', setInitiatorName)}
                onClear={() => clearFieldMutation.mutate('initiatorName')}
                isSecret={false}
              />

              <CredentialInput
                id="daraja-bill-manager-key"
                label="Bill Manager AppKey (optional)"
                value={billManagerKey}
                onChange={setBillManagerKey}
                placeholder="Returned after Bill Manager Opt-In"
                {...secretStatus(settings?.billManagerKey)}
                isEditing={Boolean(editingFields.billManagerKey)}
                onStartEdit={() => startEditing('billManagerKey')}
                onCancelEdit={() => cancelEditing('billManagerKey', setBillManagerKey)}
                onClear={() => clearFieldMutation.mutate('billManagerKey')}
              />

              <CredentialInput
                id="daraja-security-credential"
                label="SecurityCredential (pre-encrypted base64)"
                hint="Recommended: used verbatim for B2C, Account Balance, and Reversal requests."
                value={securityCredential}
                onChange={setSecurityCredential}
                placeholder="Paste base64 SecurityCredential"
                {...secretStatus(settings?.securityCredential)}
                isEditing={Boolean(editingFields.securityCredential)}
                onStartEdit={() => startEditing('securityCredential')}
                onCancelEdit={() => cancelEditing('securityCredential', setSecurityCredential)}
                onClear={() => clearFieldMutation.mutate('securityCredential')}
              />

              <CredentialInput
                id="daraja-initiator-password"
                label="Initiator Password (fallback if encrypting on server)"
                hint={
                  targetEnv === 'sandbox'
                    ? 'Auto-encrypted with certs/SandboxCertificate.cer when SecurityCredential is not set.'
                    : 'Auto-encrypted with your Production Certificate PEM when SecurityCredential is not set.'
                }
                value={initiatorPassword}
                onChange={setInitiatorPassword}
                placeholder="API operator password"
                {...secretStatus(settings?.initiatorPassword)}
                isEditing={Boolean(editingFields.initiatorPassword)}
                onStartEdit={() => startEditing('initiatorPassword')}
                onCancelEdit={() => cancelEditing('initiatorPassword', setInitiatorPassword)}
                onClear={() => clearFieldMutation.mutate('initiatorPassword')}
              />
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="daraja-cert-pem" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Safaricom Public Certificate PEM (optional override)
                </label>
                {settings && (
                  <span className="text-xs tabular-mono text-slate-500 dark:text-slate-400">
                    {isCertSaved ? (
                      <span className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                        <span>Custom PEM saved in DB</span>
                        <button
                          type="button"
                          onClick={() => clearFieldMutation.mutate('certPem')}
                          className="text-rose-600 dark:text-rose-400 hover:underline font-medium"
                        >
                          Clear
                        </button>
                      </span>
                    ) : settings.certSource === 'default_sandbox_cer' ? (
                      <span className="text-emerald-700 dark:text-emerald-400">
                        Active: certs/SandboxCertificate.cer
                      </span>
                    ) : (
                      'Required only if encrypting Initiator Password without SecurityCredential'
                    )}
                  </span>
                )}
              </div>
              <div className="relative">
                <textarea
                  ref={certTextareaRef}
                  id="daraja-cert-pem"
                  rows={3}
                  value={isCertLocked ? '' : certPem}
                  disabled={isCertLocked}
                  onChange={(e) => setCertPem(e.target.value)}
                  placeholder={
                    isCertLocked
                      ? settings?.certMasked || '************************'
                      : '-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----'
                  }
                  className={`w-full pr-24 px-3.5 py-2 text-xs tabular-mono rounded-lg border focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                    isCertLocked
                      ? 'border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/70 text-slate-500 dark:text-slate-400 placeholder:text-slate-700 dark:placeholder:text-slate-300 placeholder:tracking-widest cursor-not-allowed'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100'
                  }`}
                />
                {isCertSaved && (
                  <div className="absolute right-2.5 top-2.5">
                    {isCertLocked ? (
                      <button
                        type="button"
                        onClick={() => {
                          startEditing('certPem');
                          setTimeout(() => certTextareaRef.current?.focus(), 0);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => cancelEditing('certPem', setCertPem)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      >
                        <X className="w-3 h-3" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {settings?.updatedAt
                ? `Last updated in database: ${new Date(settings.updatedAt).toLocaleString()}`
                : 'No credentials saved in the database yet for this environment.'}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => resetMutation.mutate()}
                disabled={resetMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Saved Credentials</span>
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>{saveMutation.isPending ? 'Saving...' : `Save ${targetEnv === 'production' ? 'Production' : 'Sandbox'} Credentials`}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Safaricom Callback URLs Reference */}
      {callbackEntries.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Active Safaricom Callback Endpoints ({targetEnv})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Clean HTTPS paths automatically sent in Daraja payloads
                {readiness?.callbackBaseUrlSource ? ` · Source: ${readiness.callbackBaseUrlSource}` : ''}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => testReachabilityMutation.mutate()}
              disabled={testReachabilityMutation.isPending}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              {testReachabilityMutation.isPending ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wifi className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              )}
              <span>Test Callback Reachability</span>
            </button>
          </div>
          {reachabilityResult && (
            <div
              className={`px-6 py-3 border-b text-xs ${
                reachabilityResult.reachable
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-200'
                  : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-200'
              }`}
            >
              <span className="font-semibold">
                {reachabilityResult.reachable ? 'Reachable' : 'Blocked'}
                {reachabilityResult.status ? ` (HTTP ${reachabilityResult.status})` : ''}:
              </span>{' '}
              {reachabilityResult.message}
            </div>
          )}
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {callbackEntries.map((item) => (
              <div
                key={item.label}
                className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <span className="font-medium text-slate-700 dark:text-slate-300">{item.label}</span>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="tabular-mono text-slate-500 dark:text-slate-400 truncate max-w-[460px]">
                    {item.url}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(item.label, item.url)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    {copiedUrl === item.label ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
