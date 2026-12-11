import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dbRepo, type ApiDomain, type DarajaEnvironment } from '../db/repository.ts';
import { decryptDarajaSecret, maskSecretValue } from './darajaCrypto.ts';
import { getCorrelationId, getRequestContext } from './requestContext.ts';

let cachedSandboxCertPem: string | null = null;
function loadDefaultSandboxCertPem(): string {
  if (cachedSandboxCertPem !== null) return cachedSandboxCertPem;
  const certPath = path.resolve(process.cwd(), 'certs', 'SandboxCertificate.cer');
  try {
    cachedSandboxCertPem = fs.existsSync(certPath) ? fs.readFileSync(certPath, 'utf8').trim() : '';
  } catch {
    cachedSandboxCertPem = '';
  }
  return cachedSandboxCertPem;
}

export interface DarajaEnvConfig {
  environment: DarajaEnvironment;
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  initiatorName: string;
  initiatorPassword: string;
  securityCredential: string;
  certPem: string;
  billManagerAppKey: string;
}

export interface DarajaCallbackUrls {
  stkCallbackUrl: string;
  c2bConfirmationUrl: string;
  c2bValidationUrl: string;
  b2cResultUrl: string;
  b2cTimeoutUrl: string;
  balanceResultUrl: string;
  balanceTimeoutUrl: string;
  reversalResultUrl: string;
  reversalTimeoutUrl: string;
  pullCallbackUrl: string;
  billManagerCallbackUrl: string;
}

export interface DarajaReadiness {
  environment: DarajaEnvironment;
  baseUrl: string;
  appUrlConfigured: boolean;
  webhookBaseUrl: string;
  callbackUrls: DarajaCallbackUrls;
  shortcodeMasked: string | null;
  hasOAuth: boolean;
  hasStk: boolean;
  hasC2b: boolean;
  hasB2cAndSecurity: boolean;
  hasBillManager: boolean;
  hasSecurityCredential: boolean;
  missingKeys: string[];
}

interface TokenCacheEntry {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<DarajaEnvironment, TokenCacheEntry>();

export function clearTokenCache(environment?: DarajaEnvironment): void {
  if (environment) {
    tokenCache.delete(environment);
  } else {
    tokenCache.clear();
  }
}

export async function getDarajaConfig(environment: DarajaEnvironment): Promise<DarajaEnvConfig> {
  const row = await dbRepo.getDarajaSettings(environment);
  const certPem = row?.certPem?.trim() || (environment === 'sandbox' ? loadDefaultSandboxCertPem() : '');

  return {
    environment,
    baseUrl: environment === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke',
    consumerKey: row ? decryptDarajaSecret(row.consumerKeyEnc) : '',
    consumerSecret: row ? decryptDarajaSecret(row.consumerSecretEnc) : '',
    shortcode: row?.shortcode?.trim() || '',
    passkey: row ? decryptDarajaSecret(row.passkeyEnc) : '',
    initiatorName: row?.initiatorName?.trim() || '',
    initiatorPassword: row ? decryptDarajaSecret(row.initiatorPasswordEnc) : '',
    securityCredential: row ? decryptDarajaSecret(row.securityCredentialEnc) : '',
    certPem,
    billManagerAppKey: row ? decryptDarajaSecret(row.billManagerKeyEnc) : '',
  };
}

export interface SecretFieldStatus {
  configured: boolean;
  source: 'database' | 'none';
  masked: string | null;
}

export interface MaskedDarajaSettings {
  environment: DarajaEnvironment;
  shortcode: string;
  shortcodeSource: 'database' | 'none';
  initiatorName: string;
  initiatorNameSource: 'database' | 'none';
  certSource: 'database' | 'default_sandbox_cer' | 'none';
  certPemConfigured: boolean;
  certMasked: string | null;
  consumerKey: SecretFieldStatus;
  consumerSecret: SecretFieldStatus;
  passkey: SecretFieldStatus;
  securityCredential: SecretFieldStatus;
  initiatorPassword: SecretFieldStatus;
  billManagerKey: SecretFieldStatus;
  updatedAt: string | null;
  readiness: DarajaReadiness;
}

function buildSecretStatus(dbValue: string): SecretFieldStatus {
  if (dbValue) {
    return { configured: true, source: 'database', masked: maskSecretValue(dbValue) };
  }
  return { configured: false, source: 'none', masked: null };
}

export async function getMaskedDarajaSettings(environment: DarajaEnvironment): Promise<MaskedDarajaSettings> {
  const row = await dbRepo.getDarajaSettings(environment);
  const consumerKey = row ? decryptDarajaSecret(row.consumerKeyEnc) : '';
  const consumerSecret = row ? decryptDarajaSecret(row.consumerSecretEnc) : '';
  const passkey = row ? decryptDarajaSecret(row.passkeyEnc) : '';
  const securityCredential = row ? decryptDarajaSecret(row.securityCredentialEnc) : '';
  const initiatorPassword = row ? decryptDarajaSecret(row.initiatorPasswordEnc) : '';
  const billManagerAppKey = row ? decryptDarajaSecret(row.billManagerKeyEnc) : '';
  const shortcode = row?.shortcode?.trim() || '';
  const initiatorName = row?.initiatorName?.trim() || '';
  const dbCertPem = row?.certPem?.trim() || '';
  const activeCertPem = dbCertPem || (environment === 'sandbox' ? loadDefaultSandboxCertPem() : '');

  const certSource: MaskedDarajaSettings['certSource'] = dbCertPem
    ? 'database'
    : environment === 'sandbox' && activeCertPem
      ? 'default_sandbox_cer'
      : 'none';

  const cfg: DarajaEnvConfig = {
    environment,
    baseUrl: environment === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke',
    consumerKey,
    consumerSecret,
    shortcode,
    passkey,
    initiatorName,
    initiatorPassword,
    securityCredential,
    certPem: activeCertPem,
    billManagerAppKey,
  };

  return {
    environment,
    shortcode: maskSecretValue(shortcode) ?? '',
    shortcodeSource: shortcode ? 'database' : 'none',
    initiatorName: maskSecretValue(initiatorName) ?? '',
    initiatorNameSource: initiatorName ? 'database' : 'none',
    certSource,
    certPemConfigured: certSource !== 'none',
    certMasked: dbCertPem ? maskSecretValue(dbCertPem) : null,
    consumerKey: buildSecretStatus(consumerKey),
    consumerSecret: buildSecretStatus(consumerSecret),
    passkey: buildSecretStatus(passkey),
    securityCredential: buildSecretStatus(securityCredential),
    initiatorPassword: buildSecretStatus(initiatorPassword),
    billManagerKey: buildSecretStatus(billManagerAppKey),
    updatedAt: row?.updatedAt ?? null,
    readiness: await getDarajaReadiness(environment, cfg),
  };
}

export function getAppBaseUrl(): string {
  const raw = process.env['APP_URL']?.trim();
  if (!raw || raw === 'MY_APP_URL') {
    return 'http://localhost:3000';
  }
  return raw.replace(/\/+$/, '');
}

export function buildWebhookUrl(pathSegment: string, environment: DarajaEnvironment): string {
  const base = getAppBaseUrl();
  const cleanSegment = pathSegment.replace(/^\/+/, '');
  return `${base}/api/callbacks/${environment}/${cleanSegment}`;
}

export function getCallbackUrls(environment: DarajaEnvironment): DarajaCallbackUrls {
  return {
    stkCallbackUrl: buildWebhookUrl('stk', environment),
    c2bConfirmationUrl: buildWebhookUrl('c2b/confirmation', environment),
    c2bValidationUrl: buildWebhookUrl('c2b/validation', environment),
    b2cResultUrl: buildWebhookUrl('b2c/result', environment),
    b2cTimeoutUrl: buildWebhookUrl('b2c/timeout', environment),
    balanceResultUrl: buildWebhookUrl('balance/result', environment),
    balanceTimeoutUrl: buildWebhookUrl('balance/timeout', environment),
    reversalResultUrl: buildWebhookUrl('reversal/result', environment),
    reversalTimeoutUrl: buildWebhookUrl('reversal/timeout', environment),
    pullCallbackUrl: buildWebhookUrl('pull', environment),
    billManagerCallbackUrl: buildWebhookUrl('bill-manager', environment),
  };
}

export async function getDarajaReadiness(
  environment: DarajaEnvironment,
  existingCfg?: DarajaEnvConfig,
): Promise<DarajaReadiness> {
  const cfg = existingCfg ?? (await getDarajaConfig(environment));
  const missingKeys: string[] = [];

  if (!cfg.consumerKey) missingKeys.push('Consumer Key');
  if (!cfg.consumerSecret) missingKeys.push('Consumer Secret');
  if (!cfg.shortcode) missingKeys.push('ShortCode');
  if (!cfg.passkey) missingKeys.push('STK Passkey');
  if (!cfg.initiatorName) missingKeys.push('Initiator Name');

  const hasSecurityCredential = Boolean(cfg.securityCredential || (cfg.initiatorPassword && cfg.certPem));
  if (!hasSecurityCredential) {
    if (cfg.initiatorPassword && !cfg.certPem) {
      missingKeys.push('Certificate PEM');
    } else {
      missingKeys.push('SecurityCredential');
    }
  }

  const hasOAuth = Boolean(cfg.consumerKey && cfg.consumerSecret);
  const hasStk = Boolean(hasOAuth && cfg.shortcode && cfg.passkey);
  const hasC2b = Boolean(hasOAuth && cfg.shortcode);
  const hasB2cAndSecurity = Boolean(hasOAuth && cfg.shortcode && cfg.initiatorName && hasSecurityCredential);
  const hasBillManager = Boolean(hasOAuth && cfg.shortcode && cfg.billManagerAppKey);

  const masked =
    cfg.shortcode.length > 4
      ? `${cfg.shortcode.slice(0, 2)}${'*'.repeat(cfg.shortcode.length - 4)}${cfg.shortcode.slice(-2)}`
      : cfg.shortcode || null;

  const appUrl = process.env['APP_URL']?.trim();

  return {
    environment,
    baseUrl: cfg.baseUrl,
    appUrlConfigured: Boolean(appUrl && appUrl !== 'MY_APP_URL' && appUrl.startsWith('https://')),
    webhookBaseUrl: `${getAppBaseUrl()}/api/callbacks/${environment}`,
    callbackUrls: getCallbackUrls(environment),
    shortcodeMasked: masked,
    hasOAuth,
    hasStk,
    hasC2b,
    hasB2cAndSecurity,
    hasBillManager,
    hasSecurityCredential,
    missingKeys,
  };
}

export function formatDarajaTimestamp(date = new Date()): string {
  // Africa/Nairobi is always UTC+3 (no DST)
  const eatMs = date.getTime() + 3 * 60 * 60 * 1000;
  const eat = new Date(eatMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    eat.getUTCFullYear(),
    pad(eat.getUTCMonth() + 1),
    pad(eat.getUTCDate()),
    pad(eat.getUTCHours()),
    pad(eat.getUTCMinutes()),
    pad(eat.getUTCSeconds()),
  ].join('');
}

export function normalizeKenyanPhone(phone: string): string {
  const digits = phone.replace(/\D+/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) return `254${digits}`;
  return digits;
}

export function generateStkPassword(shortcode: string, passkey: string, timestamp: string): string {
  return Buffer.from(`${shortcode}${passkey}${timestamp}`, 'utf8').toString('base64');
}

export function encryptSecurityCredential(initiatorPassword: string, certOrPem: string): string {
  const normalized = certOrPem.replace(/\\n/g, '\n').trim();
  if (!normalized.includes('BEGIN CERTIFICATE') && !normalized.includes('BEGIN PUBLIC KEY')) {
    throw new Error(
      'Daraja public certificate must be a PEM-encoded X.509 certificate or public key to encrypt SecurityCredential.',
    );
  }
  const encrypted = crypto.publicEncrypt(
    {
      key: normalized,
      padding: crypto.constants.RSA_PKCS1_PADDING,
    },
    Buffer.from(initiatorPassword, 'utf8'),
  );
  return encrypted.toString('base64');
}

export class DarajaApiError extends Error {
  status: number;
  errorCode: string | null;
  responsePayload: unknown;

  constructor(message: string, status = 400, errorCode: string | null = null, responsePayload: unknown = null) {
    super(message);
    this.name = 'DarajaApiError';
    this.status = status;
    this.errorCode = errorCode;
    this.responsePayload = responsePayload;
  }
}

async function getAccessToken(cfg: DarajaEnvConfig): Promise<string> {
  if (!cfg.consumerKey || !cfg.consumerSecret) {
    const msg = `Missing Daraja ${cfg.environment} OAuth credentials (Consumer Key / Consumer Secret) in M-Pesa Settings.`;
    await dbRepo.logDarajaError({
      environment: cfg.environment,
      apiDomain: 'OAUTH',
      errorCode: 'MISSING_CREDENTIALS',
      errorMessage: msg,
      httpStatus: 428,
      correlationId: getCorrelationId(),
    });
    throw new DarajaApiError(msg, 428, 'MISSING_CREDENTIALS');
  }

  const cached = tokenCache.get(cfg.environment);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }

  const credentials = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`, 'utf8').toString('base64');
  const url = `${cfg.baseUrl}/oauth/v1/generate?grant_type=client_credentials`;
  const startedAt = Date.now();
  const traceCtx = getRequestContext();

  let res: Response;
  let data: Record<string, unknown> = {};
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${credentials}`,
      },
    });
    const text = await res.text();
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to connect to Safaricom Daraja OAuth endpoint';
    await dbRepo.logDarajaError({
      environment: cfg.environment,
      apiDomain: 'OAUTH',
      errorCode: 'NETWORK_ERROR',
      errorMessage: msg,
      httpStatus: 502,
      correlationId: getCorrelationId(),
    });
    throw new DarajaApiError(msg, 502, 'NETWORK_ERROR');
  }

  console.log(
    JSON.stringify({
      type: 'daraja_http',
      requestId: traceCtx?.requestId ?? null,
      traceId: traceCtx?.traceId ?? null,
      environment: cfg.environment,
      apiDomain: 'OAUTH',
      endpointPath: '/oauth/v1/generate',
      status: res.status,
      durationMs: Date.now() - startedAt,
    }),
  );

  if (!res.ok || typeof data['access_token'] !== 'string') {
    const errMsg =
      (data['errorMessage'] as string) ||
      (data['error_description'] as string) ||
      `Daraja OAuth failed with HTTP ${res.status}`;
    const errCode = (data['errorCode'] as string) || (data['error'] as string) || String(res.status);
    await dbRepo.logDarajaError({
      environment: cfg.environment,
      apiDomain: 'OAUTH',
      errorCode: errCode,
      errorMessage: errMsg,
      httpStatus: res.status,
      correlationId: (data['requestId'] as string) || getCorrelationId(),
      responsePayload: data,
    });
    throw new DarajaApiError(errMsg, res.status >= 400 ? res.status : 502, errCode, data);
  }

  const expiresInSec = Number(data['expires_in'] ?? 3599);
  const ttlMs = Math.max(expiresInSec - 60, 60) * 1000;
  tokenCache.set(cfg.environment, {
    token: data['access_token'],
    expiresAt: Date.now() + ttlMs,
  });

  return data['access_token'];
}

async function darajaPost<T extends Record<string, unknown>>(
  cfg: DarajaEnvConfig,
  apiDomain: ApiDomain,
  endpointPath: string,
  payload: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const token = await getAccessToken(cfg);
  const url = `${cfg.baseUrl}${endpointPath}`;
  const startedAt = Date.now();
  const traceCtx = getRequestContext();

  let res: Response;
  let data: Record<string, unknown> = {};
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      data = { rawText: text };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : `Failed to reach Daraja ${endpointPath}`;
    await dbRepo.logDarajaError({
      environment: cfg.environment,
      apiDomain,
      errorCode: 'NETWORK_ERROR',
      errorMessage: msg,
      httpStatus: 502,
      correlationId: getCorrelationId(),
      requestPayload: redactSensitiveRequest(payload),
    });
    throw new DarajaApiError(msg, 502, 'NETWORK_ERROR');
  }

  console.log(
    JSON.stringify({
      type: 'daraja_http',
      requestId: traceCtx?.requestId ?? null,
      traceId: traceCtx?.traceId ?? null,
      environment: cfg.environment,
      apiDomain,
      endpointPath,
      status: res.status,
      durationMs: Date.now() - startedAt,
    }),
  );

  const hasDarajaErrorCode = typeof data['errorCode'] === 'string' && data['errorCode'].length > 0;
  if (!res.ok || hasDarajaErrorCode) {
    const errMsg =
      (data['errorMessage'] as string) ||
      (data['ResponseDescription'] as string) ||
      (data['resmsg'] as string) ||
      `Daraja ${apiDomain} request failed (HTTP ${res.status})`;
    const errCode = (data['errorCode'] as string) || (data['rescode'] as string) || String(res.status);
    await dbRepo.logDarajaError({
      environment: cfg.environment,
      apiDomain,
      errorCode: errCode,
      errorMessage: errMsg,
      httpStatus: res.status,
      correlationId:
        (data['requestId'] as string) || (data['OriginatorConversationID'] as string) || getCorrelationId(),
      requestPayload: redactSensitiveRequest(payload),
      responsePayload: data,
    });
    throw new DarajaApiError(errMsg, res.status >= 400 ? res.status : 400, errCode, data);
  }

  return data as T;
}

function redactSensitiveRequest(payload: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...payload };
  if ('Password' in clone) clone['Password'] = '[REDACTED]';
  if ('SecurityCredential' in clone) clone['SecurityCredential'] = '[REDACTED]';
  return clone;
}

export const darajaClient = {
  async stkPush(input: {
    environment: DarajaEnvironment;
    phoneNumber: string;
    amount: number;
    accountReference: string;
    transactionDesc: string;
    transactionType?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
    partyB?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    if (!cfg.shortcode || !cfg.passkey) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} STK configuration (ShortCode / STK Passkey) in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const timestamp = formatDarajaTimestamp();
    const password = generateStkPassword(cfg.shortcode, cfg.passkey, timestamp);
    const normalizedPhone = normalizeKenyanPhone(input.phoneNumber);
    const payload = {
      BusinessShortCode: cfg.shortcode,
      Password: password,
      Timestamp: timestamp,
      TransactionType: input.transactionType ?? 'CustomerPayBillOnline',
      Amount: Math.round(input.amount),
      PartyA: normalizedPhone,
      PartyB: input.partyB?.trim() || cfg.shortcode,
      PhoneNumber: normalizedPhone,
      CallBackURL: buildWebhookUrl('stk', cfg.environment),
      AccountReference: input.accountReference.slice(0, 12),
      TransactionDesc: input.transactionDesc.slice(0, 13) || 'Payment',
    };
    const response = await darajaPost(cfg, 'STK', '/mpesa/stkpush/v1/processrequest', payload);
    return { cfg, payload: redactSensitiveRequest(payload), response };
  },

  async stkQuery(input: { environment: DarajaEnvironment; checkoutRequestId: string }) {
    const cfg = await getDarajaConfig(input.environment);
    if (!cfg.shortcode || !cfg.passkey) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} STK configuration (ShortCode / STK Passkey) in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const timestamp = formatDarajaTimestamp();
    const password = generateStkPassword(cfg.shortcode, cfg.passkey, timestamp);
    const payload = {
      BusinessShortCode: cfg.shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: input.checkoutRequestId,
    };
    const response = await darajaPost(cfg, 'STK_QUERY', '/mpesa/stkpushquery/v1/query', payload);
    return { cfg, payload: redactSensitiveRequest(payload), response };
  },

  async c2bRegisterUrls(input: {
    environment: DarajaEnvironment;
    responseType: 'Completed' | 'Cancelled';
    shortCode?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const shortcode = input.shortCode?.trim() || cfg.shortcode;
    if (!shortcode) {
      throw new DarajaApiError(`Missing Daraja ${cfg.environment} ShortCode in M-Pesa Settings.`, 428, 'MISSING_CREDENTIALS');
    }
    const payload = {
      ShortCode: shortcode,
      ResponseType: input.responseType,
      ConfirmationURL: buildWebhookUrl('c2b/confirmation', cfg.environment),
      ValidationURL: buildWebhookUrl('c2b/validation', cfg.environment),
    };
    const response = await darajaPost(cfg, 'C2B', '/mpesa/c2b/v2/registerurl', payload);
    return { cfg, payload, response };
  },

  async b2cDisburse(input: {
    environment: DarajaEnvironment;
    commandId: 'SalaryPayment' | 'BusinessPayment' | 'PromotionPayment';
    amount: number;
    partyB: string;
    remarks: string;
    occasion?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const hasSecurity = Boolean(cfg.securityCredential || (cfg.initiatorPassword && cfg.certPem));
    if (!cfg.shortcode || !cfg.initiatorName || !hasSecurity) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} B2C credentials (ShortCode, Initiator Name, SecurityCredential or Initiator Password + Certificate PEM) in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const securityCredential = cfg.securityCredential || encryptSecurityCredential(cfg.initiatorPassword, cfg.certPem);
    const originatorConversationId = `B2C-${crypto.randomUUID()}`;
    const payload = {
      OriginatorConversationID: originatorConversationId,
      InitiatorName: cfg.initiatorName,
      SecurityCredential: securityCredential,
      CommandID: input.commandId,
      Amount: Math.round(input.amount),
      PartyA: cfg.shortcode,
      PartyB: normalizeKenyanPhone(input.partyB),
      Remarks: input.remarks.slice(0, 100),
      QueueTimeOutURL: buildWebhookUrl('b2c/timeout', cfg.environment),
      ResultURL: buildWebhookUrl('b2c/result', cfg.environment),
      Occasion: (input.occasion || 'Disbursement').slice(0, 100),
    };
    const response = await darajaPost(cfg, 'B2C', '/mpesa/b2c/v3/paymentrequest', payload);
    return { cfg, originatorConversationId, payload: redactSensitiveRequest(payload), response };
  },

  async pullRegister(input: { environment: DarajaEnvironment; nominatedNumber: string; shortCode?: string }) {
    const cfg = await getDarajaConfig(input.environment);
    const shortcode = input.shortCode?.trim() || cfg.shortcode;
    if (!shortcode) {
      throw new DarajaApiError(`Missing Daraja ${cfg.environment} ShortCode in M-Pesa Settings.`, 428, 'MISSING_CREDENTIALS');
    }
    const payload = {
      ShortCode: shortcode,
      RequestType: 'Pull',
      NominatedNumber: normalizeKenyanPhone(input.nominatedNumber),
      CallBackURL: buildWebhookUrl('pull', cfg.environment),
    };
    const response = await darajaPost(cfg, 'PULL', '/pulltransactions/v1/register', payload);
    return { cfg, payload, response };
  },

  async pullQuery(input: {
    environment: DarajaEnvironment;
    startDate: string;
    endDate: string;
    offsetValue?: string;
    shortCode?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const shortcode = input.shortCode?.trim() || cfg.shortcode;
    if (!shortcode) {
      throw new DarajaApiError(`Missing Daraja ${cfg.environment} ShortCode in M-Pesa Settings.`, 428, 'MISSING_CREDENTIALS');
    }
    const payload = {
      ShortCode: shortcode,
      StartDate: input.startDate,
      EndDate: input.endDate,
      OffSetValue: input.offsetValue ?? '0',
    };
    const response = await darajaPost(cfg, 'PULL', '/pulltransactions/v1/query', payload);
    return { cfg, payload, response };
  },

  async accountBalance(input: {
    environment: DarajaEnvironment;
    identifierType?: string;
    remarks?: string;
    partyA?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const hasSecurity = Boolean(cfg.securityCredential || (cfg.initiatorPassword && cfg.certPem));
    if (!cfg.shortcode || !cfg.initiatorName || !hasSecurity) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} Account Balance credentials (ShortCode, Initiator Name, SecurityCredential or Initiator Password + Certificate PEM) in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const securityCredential = cfg.securityCredential || encryptSecurityCredential(cfg.initiatorPassword, cfg.certPem);
    const payload = {
      Initiator: cfg.initiatorName,
      SecurityCredential: securityCredential,
      CommandID: 'AccountBalance',
      PartyA: input.partyA?.trim() || cfg.shortcode,
      IdentifierType: input.identifierType ?? '4',
      Remarks: (input.remarks || 'Treasury balance check').slice(0, 100),
      QueueTimeOutURL: buildWebhookUrl('balance/timeout', cfg.environment),
      ResultURL: buildWebhookUrl('balance/result', cfg.environment),
    };
    const response = await darajaPost(cfg, 'BALANCE', '/mpesa/accountbalance/v1/query', payload);
    return { cfg, payload: redactSensitiveRequest(payload), response };
  },

  async reverseTransaction(input: {
    environment: DarajaEnvironment;
    transactionId: string;
    amount: number;
    receiverParty?: string;
    remarks: string;
    occasion?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const hasSecurity = Boolean(cfg.securityCredential || (cfg.initiatorPassword && cfg.certPem));
    if (!cfg.shortcode || !cfg.initiatorName || !hasSecurity) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} Reversal credentials (ShortCode, Initiator Name, SecurityCredential or Initiator Password + Certificate PEM) in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const securityCredential = cfg.securityCredential || encryptSecurityCredential(cfg.initiatorPassword, cfg.certPem);
    const payload = {
      Initiator: cfg.initiatorName,
      SecurityCredential: securityCredential,
      CommandID: 'TransactionReversal',
      TransactionID: input.transactionId.trim(),
      Amount: Math.round(input.amount),
      ReceiverParty: input.receiverParty?.trim() || cfg.shortcode,
      RecieverIdentifierType: '11',
      ResultURL: buildWebhookUrl('reversal/result', cfg.environment),
      QueueTimeOutURL: buildWebhookUrl('reversal/timeout', cfg.environment),
      Remarks: input.remarks.slice(0, 100),
      Occasion: (input.occasion || 'Reversal').slice(0, 100),
    };
    const response = await darajaPost(cfg, 'REVERSAL', '/mpesa/reversal/v1/request', payload);
    return { cfg, payload: redactSensitiveRequest(payload), response };
  },

  async billManagerOptIn(input: {
    environment: DarajaEnvironment;
    email: string;
    officialContact: string;
    sendReminders: '0' | '1';
    logo?: string;
    shortCode?: string;
  }) {
    const cfg = await getDarajaConfig(input.environment);
    const shortcode = input.shortCode?.trim() || cfg.shortcode;
    if (!shortcode) {
      throw new DarajaApiError(`Missing Daraja ${cfg.environment} ShortCode in M-Pesa Settings.`, 428, 'MISSING_CREDENTIALS');
    }
    const payload: Record<string, unknown> = {
      shortcode,
      email: input.email.trim(),
      officialContact: normalizeKenyanPhone(input.officialContact),
      sendReminders: input.sendReminders,
      callbackurl: buildWebhookUrl('bill-manager', cfg.environment),
    };
    if (input.logo?.trim()) {
      payload['logo'] = input.logo.trim();
    }
    const response = await darajaPost(cfg, 'BILL_MANAGER', '/v1/billmanager-invoice/optin', payload);
    return { cfg, payload, response };
  },

  async billManagerSingleInvoice(input: {
    environment: DarajaEnvironment;
    externalReference: string;
    billedFullName: string;
    billedPhoneNumber: string;
    billedPeriod: string;
    invoiceName: string;
    dueDate: string;
    accountReference: string;
    amount: number;
    items: { itemName: string; amount: number }[];
  }) {
    const cfg = await getDarajaConfig(input.environment);
    if (!cfg.billManagerAppKey) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} Bill Manager appKey (complete Bill Manager Opt-In and save it in M-Pesa Settings).`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const payload = {
      externalReference: input.externalReference.trim(),
      billedFullName: input.billedFullName.trim(),
      billedPhoneNumber: normalizeKenyanPhone(input.billedPhoneNumber),
      billedPeriod: input.billedPeriod.trim(),
      invoiceName: input.invoiceName.trim(),
      dueDate: input.dueDate.trim(),
      accountReference: input.accountReference.trim(),
      amount: Number(input.amount.toFixed(2)),
      items: input.items.map((item) => ({
        itemName: item.itemName.trim(),
        amount: Number(item.amount.toFixed(2)),
      })),
    };
    const response = await darajaPost(cfg, 'BILL_MANAGER', '/v1/billmanager-invoice/single-invoicing', payload, {
      appKey: cfg.billManagerAppKey,
    });
    return { cfg, payload, response };
  },

  async billManagerCancelInvoice(input: { environment: DarajaEnvironment; externalReference: string }) {
    const cfg = await getDarajaConfig(input.environment);
    if (!cfg.billManagerAppKey) {
      throw new DarajaApiError(
        `Missing Daraja ${cfg.environment} Bill Manager appKey in M-Pesa Settings.`,
        428,
        'MISSING_CREDENTIALS',
      );
    }
    const payload = {
      externalReference: input.externalReference.trim(),
    };
    const response = await darajaPost(cfg, 'BILL_MANAGER', '/v1/billmanager-invoice/cancel-single-invoice', payload, {
      appKey: cfg.billManagerAppKey,
    });
    return { cfg, payload, response };
  },

  async testOAuthConnection(environment: DarajaEnvironment) {
    tokenCache.delete(environment);
    const cfg = await getDarajaConfig(environment);
    const token = await getAccessToken(cfg);
    return {
      ok: Boolean(token),
      environment,
      baseUrl: cfg.baseUrl,
    };
  },
};
