import './env.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { dbRepo, type DarajaEnvironment, type TxCategory } from './db/repository.ts';
import {
  hashPassword,
  requireAdmin,
  requireAuth,
  signSessionToken,
  verifyPassword,
  type AuthRequest,
} from './auth.ts';
import {
  clearTokenCache,
  DarajaApiError,
  darajaClient,
  getAppBaseUrl,
  getDarajaReadiness,
  getMaskedDarajaSettings,
  normalizeKenyanPhone,
  notePublicOrigin,
  resolveWebhookBaseUrl,
  testCallbackReachability,
} from './daraja.ts';
import { encryptDarajaSecret } from './darajaCrypto.ts';
import { logger } from './logger.ts';
import { getCorrelationId, getRequestContext, requestContextMiddleware } from './requestContext.ts';
import {
  DEFAULT_STK_AUTO_QUERY_INTERVAL_SEC,
  MAX_STK_AUTO_QUERY_INTERVAL_SEC,
  MIN_STK_AUTO_QUERY_INTERVAL_SEC,
  stkAutoQueryService,
} from './stkAutoQuery.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const CLIENT_DIST_DIR = path.resolve(REPO_ROOT, 'client', 'dist');

const PORT = Number(process.env['PORT']) || 3000;
const app = express();

app.set('trust proxy', 1);
app.use(requestContextMiddleware);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    xFrameOptions: false,
  }),
);

const allowedOrigins = new Set<string>([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  getAppBaseUrl(),
]);

const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/;

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin) || LOCAL_ORIGIN_RE.test(origin) || origin.endsWith('.run.app')) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Trace-Id', 'X-Tracing-Id'],
    exposedHeaders: ['X-Request-Id', 'X-Trace-Id'],
  }),
);

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#059669"/><path d="M16 6l8 3.5v6c0 5-3.4 9.2-8 10.5-4.6-1.3-8-5.5-8-10.5v-6L16 6z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M12.5 16l2.3 2.3 4.7-4.8" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

app.get('/favicon.svg', (_req: Request, res: Response) => {
  res.type('image/svg+xml').setHeader('Cache-Control', 'public, max-age=86400').send(FAVICON_SVG);
});

app.get('/favicon.ico', (_req: Request, res: Response) => {
  res.type('image/svg+xml').setHeader('Cache-Control', 'public, max-age=86400').send(FAVICON_SVG);
});

app.use(express.json({ limit: '1mb' }));

const envSchema = z.enum(['sandbox', 'production']).default('sandbox');

function parseEnvironment(raw: unknown): DarajaEnvironment {
  return raw === 'production' ? 'production' : 'sandbox';
}

function getRequestOrigin(req: Request): string | null {
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0]?.trim();
  if (!host) return null;
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0]?.trim();
  return `${proto}://${host}`;
}

app.use((req: Request, _res: Response, next) => {
  notePublicOrigin(getRequestOrigin(req));
  next();
});

function handleApiError(res: Response, error: unknown, fallbackMessage: string): void {
  const ctx = getRequestContext();
  const traceMeta = {
    requestId: ctx?.requestId ?? null,
    traceId: ctx?.traceId ?? null,
  };
  if (error instanceof DarajaApiError) {
    res.status(error.status).json({
      error: error.message,
      errorCode: error.errorCode,
      details: error.responsePayload,
      ...traceMeta,
    });
    return;
  }
  if (error instanceof z.ZodError) {
    res.status(400).json({
      error: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      ...traceMeta,
    });
    return;
  }
  console.error(fallbackMessage, { ...traceMeta, error });
  res.status(500).json({ error: fallbackMessage, ...traceMeta });
}

// ---------------------------------------------------------------------------
// Custom Auth Management Routes
// ---------------------------------------------------------------------------

app.get('/api/auth/bootstrap-status', async (_req: Request, res: Response) => {
  try {
    const userCount = await dbRepo.countUsers();
    res.json({
      needsBootstrap: userCount === 0,
      requiresPasscode: Boolean(process.env['ADMIN_PASSCODE']?.trim()),
      databaseEngine: dbRepo.getEngineName(),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to check workspace initialization status');
  }
});

app.post('/api/auth/bootstrap', async (req: Request, res: Response) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      displayName: z.string().min(2).max(80),
      password: z.string().min(8).max(128),
      adminPasscode: z.string().optional(),
    });
    const body = schema.parse(req.body);

    const existingCount = await dbRepo.countUsers();
    if (existingCount > 0) {
      res.status(409).json({ error: 'Workspace administrator has already been claimed. Please sign in.' });
      return;
    }

    const configuredPasscode = process.env['ADMIN_PASSCODE']?.trim();
    if (configuredPasscode) {
      const provided = body.adminPasscode?.trim() || '';
      const a = Buffer.from(configuredPasscode, 'utf8');
      const b = Buffer.from(provided, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(403).json({ error: 'Invalid admin setup passcode' });
        return;
      }
    }

    const passwordHash = hashPassword(body.password);
    const created = await dbRepo.createUser({
      email: body.email,
      displayName: body.displayName,
      passwordHash,
      role: 'admin',
    });

    const tokenId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await dbRepo.createSession({
      userId: created.id,
      tokenId,
      ipAddress: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      expiresAt,
    });
    await dbRepo.updateUser(created.id, { lastLoginAt: new Date() });

    const token = signSessionToken({
      sid: tokenId,
      uid: created.id,
      role: created.role,
      exp: expiresAt.getTime(),
    });

    res.status(201).json({ token, user: created });
  } catch (error) {
    handleApiError(res, error, 'Failed to claim admin workspace');
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    });
    const body = schema.parse(req.body);
    const user = await dbRepo.getUserByEmail(body.email);

    if (!user || !user.isActive || !verifyPassword(body.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    const tokenId = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000);
    await dbRepo.createSession({
      userId: user.id,
      tokenId,
      ipAddress: req.ip ?? null,
      userAgent: req.headers['user-agent'] ?? null,
      expiresAt,
    });
    const safeUser = await dbRepo.updateUser(user.id, { lastLoginAt: new Date() });

    const token = signSessionToken({
      sid: tokenId,
      uid: user.id,
      role: user.role,
      exp: expiresAt.getTime(),
    });

    res.json({ token, user: safeUser });
  } catch (error) {
    handleApiError(res, error, 'Sign-in failed');
  }
});

app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.sessionTokenId) {
      await dbRepo.revokeSessionByTokenId(req.sessionTokenId);
    }
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Logout failed');
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.authUser });
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128),
    });
    const body = schema.parse(req.body);
    const userRecord = await dbRepo.getUserById(req.authUser!.id);
    if (!userRecord || !verifyPassword(body.currentPassword, userRecord.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect' });
      return;
    }
    await dbRepo.updateUser(userRecord.id, { passwordHash: hashPassword(body.newPassword) });
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Failed to change password');
  }
});

// ---------------------------------------------------------------------------
// Operator & Session Management Routes
// ---------------------------------------------------------------------------

app.get('/api/users', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const users = await dbRepo.listUsers();
    res.json({ users });
  } catch (error) {
    handleApiError(res, error, 'Failed to fetch operators');
  }
});

app.post('/api/users', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      email: z.string().email(),
      displayName: z.string().min(2).max(80),
      password: z.string().min(8).max(128),
      role: z.enum(['admin', 'operator']),
    });
    const body = schema.parse(req.body);
    const existing = await dbRepo.getUserByEmail(body.email);
    if (existing) {
      res.status(409).json({ error: 'An operator with this email already exists' });
      return;
    }
    const created = await dbRepo.createUser({
      email: body.email,
      displayName: body.displayName,
      passwordHash: hashPassword(body.password),
      role: body.role,
    });
    res.status(201).json({ user: created });
  } catch (error) {
    handleApiError(res, error, 'Failed to create operator');
  }
});

app.patch('/api/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }
    const schema = z.object({
      role: z.enum(['admin', 'operator']).optional(),
      isActive: z.boolean().optional(),
      newPassword: z.string().min(8).max(128).optional(),
    });
    const body = schema.parse(req.body);
    if (id === req.authUser!.id && body.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own active admin account' });
      return;
    }
    if (id === req.authUser!.id && body.role && body.role !== 'admin') {
      res.status(400).json({ error: 'You cannot remove administrator privileges from your own account' });
      return;
    }
    const patch: Parameters<typeof dbRepo.updateUser>[1] = {};
    if (body.role !== undefined) patch.role = body.role;
    if (body.isActive !== undefined) patch.isActive = body.isActive;
    if (body.newPassword !== undefined) patch.passwordHash = hashPassword(body.newPassword);

    const updated = await dbRepo.updateUser(id, patch);
    if (!updated) {
      res.status(404).json({ error: 'Operator not found' });
      return;
    }
    res.json({ user: updated });
  } catch (error) {
    handleApiError(res, error, 'Failed to update operator');
  }
});

app.get('/api/sessions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const sessions =
      req.authUser!.role === 'admin' ? await dbRepo.listSessions() : await dbRepo.listSessions(req.authUser!.id);
    res.json({ sessions });
  } catch (error) {
    handleApiError(res, error, 'Failed to load sessions');
  }
});

app.post('/api/sessions/:id/revoke', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const sessionId = Number(req.params['id']);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID' });
      return;
    }
    await dbRepo.revokeSessionById(
      sessionId,
      req.authUser!.role === 'admin' ? undefined : req.authUser!.id,
    );
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Failed to revoke session');
  }
});

// ---------------------------------------------------------------------------
// Daraja Readiness & Dashboard Analytics Routes
// ---------------------------------------------------------------------------

app.get('/api/daraja/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    res.json({
      readiness: await getDarajaReadiness(environment, undefined, getRequestOrigin(req)),
      databaseEngine: dbRepo.getEngineName(),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to check Daraja configuration status');
  }
});

app.get('/api/daraja/settings', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    res.json({
      settings: await getMaskedDarajaSettings(environment, getRequestOrigin(req)),
      databaseEngine: dbRepo.getEngineName(),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to load M-Pesa settings');
  }
});

app.put('/api/daraja/settings', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      shortcode: z.string().max(32).optional(),
      consumerKey: z.string().max(512).optional(),
      consumerSecret: z.string().max(512).optional(),
      passkey: z.string().max(512).optional(),
      initiatorName: z.string().max(120).optional(),
      securityCredential: z.string().max(4096).optional(),
      initiatorPassword: z.string().max(512).optional(),
      certPem: z.string().max(16384).optional(),
      billManagerKey: z.string().max(512).optional(),
      callbackBaseUrl: z.string().max(512).optional(),
      clearFields: z
        .array(
          z.enum([
            'shortcode',
            'consumerKey',
            'consumerSecret',
            'passkey',
            'initiatorName',
            'securityCredential',
            'initiatorPassword',
            'certPem',
            'billManagerKey',
            'callbackBaseUrl',
          ]),
        )
        .optional(),
    });

    const body = schema.parse(req.body);
    const clearSet = new Set(body.clearFields ?? []);

    if (body.certPem?.trim()) {
      const normalizedPem = body.certPem.replace(/\\n/g, '\n').trim();
      if (!normalizedPem.includes('BEGIN CERTIFICATE') && !normalizedPem.includes('BEGIN PUBLIC KEY')) {
        res.status(400).json({
          error: 'Public certificate must be a valid PEM-encoded X.509 certificate or public key.',
        });
        return;
      }
    }

    if (body.callbackBaseUrl?.trim()) {
      const candidate = body.callbackBaseUrl.trim();
      try {
        const parsedUrl = new URL(candidate);
        if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
          res.status(400).json({ error: 'Callback Base URL must start with https:// (or http:// for local tunnels).' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'Callback Base URL must be a valid URL (e.g., https://your-service.run.app).' });
        return;
      }
    }

    const patch: Parameters<typeof dbRepo.upsertDarajaSettings>[1] = {};
    if (clearSet.has('shortcode')) patch.shortcode = null;
    else if (body.shortcode?.trim()) patch.shortcode = body.shortcode.trim();

    if (clearSet.has('consumerKey')) patch.consumerKeyEnc = null;
    else if (body.consumerKey?.trim()) patch.consumerKeyEnc = encryptDarajaSecret(body.consumerKey);

    if (clearSet.has('consumerSecret')) patch.consumerSecretEnc = null;
    else if (body.consumerSecret?.trim()) patch.consumerSecretEnc = encryptDarajaSecret(body.consumerSecret);

    if (clearSet.has('passkey')) patch.passkeyEnc = null;
    else if (body.passkey?.trim()) patch.passkeyEnc = encryptDarajaSecret(body.passkey);

    if (clearSet.has('initiatorName')) patch.initiatorName = null;
    else if (body.initiatorName?.trim()) patch.initiatorName = body.initiatorName.trim();

    if (clearSet.has('securityCredential')) patch.securityCredentialEnc = null;
    else if (body.securityCredential?.trim())
      patch.securityCredentialEnc = encryptDarajaSecret(body.securityCredential);

    if (clearSet.has('initiatorPassword')) patch.initiatorPasswordEnc = null;
    else if (body.initiatorPassword?.trim()) patch.initiatorPasswordEnc = encryptDarajaSecret(body.initiatorPassword);

    if (clearSet.has('certPem')) patch.certPem = null;
    else if (body.certPem?.trim()) patch.certPem = body.certPem.replace(/\\n/g, '\n').trim();

    if (clearSet.has('billManagerKey')) patch.billManagerKeyEnc = null;
    else if (body.billManagerKey?.trim()) patch.billManagerKeyEnc = encryptDarajaSecret(body.billManagerKey);

    if (clearSet.has('callbackBaseUrl')) patch.callbackBaseUrl = null;
    else if (body.callbackBaseUrl?.trim()) patch.callbackBaseUrl = body.callbackBaseUrl.trim().replace(/\/+$/, '');

    await dbRepo.upsertDarajaSettings(body.environment, patch, req.authUser!.id);
    clearTokenCache(body.environment);

    res.json({
      settings: await getMaskedDarajaSettings(body.environment, getRequestOrigin(req)),
      databaseEngine: dbRepo.getEngineName(),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to save M-Pesa credentials');
  }
});

app.delete('/api/daraja/settings/:env', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.params['env']);
    await dbRepo.deleteDarajaSettings(environment);
    clearTokenCache(environment);
    res.json({
      settings: await getMaskedDarajaSettings(environment, getRequestOrigin(req)),
      databaseEngine: dbRepo.getEngineName(),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to reset M-Pesa settings');
  }
});

app.post('/api/daraja/settings/test', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({ environment: envSchema });
    const body = schema.parse(req.body);
    clearTokenCache(body.environment);
    const result = await darajaClient.testOAuthConnection(body.environment);
    res.json(result);
  } catch (error) {
    handleApiError(res, error, 'Safaricom OAuth test failed');
  }
});

app.post('/api/mpesa/callbacks/test-reachability', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      baseUrl: z.string().max(512).optional(),
    });
    const body = schema.parse(req.body);
    const settingsRow = await dbRepo.getDarajaSettings(body.environment);
    const resolved = body.baseUrl?.trim()
      ? { baseUrl: body.baseUrl.trim().replace(/\/+$/, '') }
      : resolveWebhookBaseUrl(settingsRow?.callbackBaseUrl, getRequestOrigin(req));
    const result = await testCallbackReachability(resolved.baseUrl, body.environment);
    res.json(result);
  } catch (error) {
    handleApiError(res, error, 'Failed to test callback URL reachability');
  }
});

app.get('/api/dashboard/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const [transactions, balances, errors, invoices] = await Promise.all([
      dbRepo.listTransactions({ environment, limit: 250 }),
      dbRepo.listBalances(environment),
      dbRepo.listDarajaErrors(environment),
      dbRepo.listBillInvoices(environment),
    ]);

    let totalCollected = 0;
    let totalDisbursed = 0;
    let completedCount = 0;
    let failedCount = 0;
    let pendingCount = 0;

    const dailyMap = new Map<string, { date: string; collections: number; disbursements: number }>();

    for (const tx of transactions) {
      const amt = Number(tx.amount) || 0;
      const dayKey = tx.createdAt.slice(0, 10);
      const bucket = dailyMap.get(dayKey) ?? { date: dayKey, collections: 0, disbursements: 0 };

      if (tx.status === 'COMPLETED') {
        completedCount += 1;
        if (tx.txCategory === 'B2C') {
          totalDisbursed += amt;
          bucket.disbursements += amt;
        } else {
          totalCollected += amt;
          bucket.collections += amt;
        }
      } else if (tx.status === 'FAILED' || tx.status === 'TIMEOUT') {
        failedCount += 1;
      } else if (tx.status === 'PENDING') {
        pendingCount += 1;
      }
      dailyMap.set(dayKey, bucket);
    }

    const totalFinished = completedCount + failedCount;
    const successRate = totalFinished > 0 ? Number(((completedCount / totalFinished) * 100).toFixed(1)) : 0;
    const latestCompletedBalance = balances.find((b) => b.status === 'COMPLETED') ?? null;

    const cashflowSeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const sortedErrors = [...errors.filter((e) => !e.resolved), ...errors.filter((e) => e.resolved)];

    res.json({
      kpis: {
        totalCollected,
        totalDisbursed,
        netFlow: totalCollected - totalDisbursed,
        successRate,
        totalTransactions: transactions.length,
        completedCount,
        pendingCount,
        failedCount,
        unresolvedErrors: errors.filter((e) => !e.resolved).length,
        paidInvoices: invoices.filter((i) => i.status === 'PAID').length,
      },
      latestBalance: latestCompletedBalance,
      cashflowSeries,
      recentTransactions: transactions.slice(0, 12),
      recentErrors: sortedErrors.slice(0, 10),
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to load dashboard summary');
  }
});

app.get('/api/mpesa/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const rawCat = req.query['category'];
    const category =
      rawCat === 'STK_PUSH' || rawCat === 'C2B' || rawCat === 'B2C' ? (rawCat as TxCategory) : undefined;
    const transactions = await dbRepo.listTransactions({ environment, category, limit: 150 });
    res.json({ transactions });
  } catch (error) {
    handleApiError(res, error, 'Failed to load transactions');
  }
});

app.get('/api/daraja/errors', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const errors = await dbRepo.listDarajaErrors(environment);
    res.json({ errors });
  } catch (error) {
    handleApiError(res, error, 'Failed to load error logs');
  }
});

app.post('/api/daraja/errors/resolve-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env'] ?? req.body?.['environment']);
    await dbRepo.resolveAllErrorLogs(environment);
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Failed to resolve all error logs');
  }
});

app.post('/api/daraja/errors/:id/resolve', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid error log ID' });
      return;
    }
    await dbRepo.resolveErrorLog(id);
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Failed to mark error as resolved');
  }
});

// ---------------------------------------------------------------------------
// Daraja STK Push & Real-Time Transaction Query Routes
// ---------------------------------------------------------------------------

app.post('/api/mpesa/stk/push', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      phoneNumber: z.string().min(9).max(16),
      amount: z.coerce.number().positive().max(250000),
      accountReference: z.string().min(1).max(12),
      transactionDesc: z.string().min(1).max(30).default('Payment'),
      transactionType: z.enum(['CustomerPayBillOnline', 'CustomerBuyGoodsOnline']).default('CustomerPayBillOnline'),
      partyB: z.string().optional(),
      businessShortCode: z.string().max(32).optional(),
      autoQuery: z.boolean().default(true),
      autoQueryIntervalSec: z.coerce
        .number()
        .int()
        .min(MIN_STK_AUTO_QUERY_INTERVAL_SEC)
        .max(MAX_STK_AUTO_QUERY_INTERVAL_SEC)
        .default(DEFAULT_STK_AUTO_QUERY_INTERVAL_SEC),
    });
    const body = schema.parse(req.body);
    const { businessShortCode, payload, response } = await darajaClient.stkPush(body);

    const checkoutRequestId = (response['CheckoutRequestID'] as string) || null;
    const merchantRequestId = (response['MerchantRequestID'] as string) || null;
    const responseCode = String(response['ResponseCode'] ?? '');

    let tx = await dbRepo.createTransaction({
      userId: req.authUser!.id,
      txCategory: 'STK_PUSH',
      environment: body.environment,
      merchantRequestId,
      checkoutRequestId,
      phoneNumber: normalizeKenyanPhone(body.phoneNumber),
      shortcode: businessShortCode,
      accountReference: body.accountReference,
      commandId: body.transactionType,
      amount: body.amount.toFixed(2),
      status: responseCode === '0' ? 'PENDING' : 'FAILED',
      resultCode: responseCode || null,
      resultDesc: (response['ResponseDescription'] as string) || (response['CustomerMessage'] as string) || null,
      rawRequest: payload,
      rawCallback: response,
    });

    if (responseCode === '0' && checkoutRequestId && body.autoQuery) {
      const scheduled = await stkAutoQueryService.scheduleAutoQuery(
        checkoutRequestId,
        body.autoQueryIntervalSec,
        { resetRetries: true },
      );
      if (scheduled) tx = scheduled;
    }

    res.status(201).json({ transaction: tx, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to initiate STK Push');
  }
});

app.post('/api/mpesa/stk/query', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      checkoutRequestId: z.string().min(5),
    });
    const body = schema.parse(req.body);
    const existing = await dbRepo.getTransactionByCheckoutId(body.checkoutRequestId);
    const { response, outcome } = await darajaClient.stkQuery({
      ...body,
      businessShortCode: existing?.shortcode || undefined,
    });

    const hasCallbackPayload = Boolean(
      existing?.rawCallback &&
        typeof existing.rawCallback === 'object' &&
        'Body' in (existing.rawCallback as Record<string, unknown>),
    );

    let updated = null;
    if (outcome.state !== 'PENDING') {
      await stkAutoQueryService.cancelAutoQuery(body.checkoutRequestId, 'COMPLETED_TERMINAL');
      updated = await dbRepo.updateTransactionByCheckoutId(body.checkoutRequestId, {
        status: existing?.status === 'REVERSED' ? 'REVERSED' : outcome.state,
        resultCode: outcome.resultCode ?? existing?.resultCode ?? null,
        resultDesc: outcome.resultDesc ?? existing?.resultDesc ?? null,
        rawCallback: hasCallbackPayload ? existing!.rawCallback : response,
        autoQueryEnabled: false,
        autoQueryStatus:
          existing?.autoQueryStatus === 'COMPLETED_BY_CALLBACK' ? 'COMPLETED_BY_CALLBACK' : 'COMPLETED_TERMINAL',
        autoQueryNextRunAt: null,
        autoQueryLastError: null,
      });
    } else {
      updated = await dbRepo.updateTransactionByCheckoutId(body.checkoutRequestId, {
        resultCode: outcome.resultCode ?? undefined,
        resultDesc: outcome.resultDesc ?? undefined,
        rawCallback: hasCallbackPayload ? existing!.rawCallback : response,
      });
    }

    res.json({
      transaction: updated,
      darajaResponse: response,
      pending: outcome.state === 'PENDING',
    });
  } catch (error) {
    handleApiError(res, error, 'Failed to query STK transaction status');
  }
});

app.post('/api/mpesa/stk/auto-query/start', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      checkoutRequestId: z.string().min(5),
      intervalSec: z.coerce
        .number()
        .int()
        .min(MIN_STK_AUTO_QUERY_INTERVAL_SEC)
        .max(MAX_STK_AUTO_QUERY_INTERVAL_SEC)
        .default(DEFAULT_STK_AUTO_QUERY_INTERVAL_SEC),
    });
    const body = schema.parse(req.body);
    const existing = await dbRepo.getTransactionByCheckoutId(body.checkoutRequestId);
    if (!existing || existing.txCategory !== 'STK_PUSH') {
      res.status(404).json({ error: 'STK Push transaction not found for CheckoutRequestID' });
      return;
    }
    if (existing.status !== 'PENDING') {
      res.status(409).json({ error: `Transaction is already ${existing.status} and does not require polling.` });
      return;
    }

    const updated = await stkAutoQueryService.scheduleAutoQuery(body.checkoutRequestId, body.intervalSec, {
      resetRetries: true,
    });
    res.json({ transaction: updated });
  } catch (error) {
    handleApiError(res, error, 'Failed to start automated STK status query');
  }
});

app.post('/api/mpesa/stk/auto-query/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      checkoutRequestId: z.string().min(5),
    });
    const body = schema.parse(req.body);
    const updated = await stkAutoQueryService.cancelAutoQuery(body.checkoutRequestId, 'CANCELLED');
    if (!updated) {
      res.status(404).json({ error: 'STK Push transaction not found' });
      return;
    }
    res.json({ transaction: updated });
  } catch (error) {
    handleApiError(res, error, 'Failed to cancel automated STK status query');
  }
});

// ---------------------------------------------------------------------------
// C2B URL Registration & C2B/B2C Hakikisha Registry Routes
// ---------------------------------------------------------------------------

app.post('/api/mpesa/c2b/register', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      responseType: z.enum(['Completed', 'Cancelled']).default('Completed'),
      shortCode: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { response } = await darajaClient.c2bRegisterUrls(body);
    res.json({ darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to register C2B validation and confirmation URLs');
  }
});

app.get('/api/mpesa/hakikisha', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawType = req.query['type'];
    const lookupType = rawType === 'C2B_ACCOUNT' || rawType === 'B2C_RECIPIENT' ? rawType : undefined;
    const entries = await dbRepo.listHakikisha(lookupType);
    res.json({ entries });
  } catch (error) {
    handleApiError(res, error, 'Failed to load Hakikisha directory');
  }
});

app.post('/api/mpesa/hakikisha', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      lookupType: z.enum(['C2B_ACCOUNT', 'B2C_RECIPIENT']),
      identifier: z.string().min(2).max(60),
      registeredName: z.string().min(2).max(120),
      isActive: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const cleanId =
      body.lookupType === 'B2C_RECIPIENT' ? normalizeKenyanPhone(body.identifier) : body.identifier.trim();
    const entry = await dbRepo.upsertHakikisha({
      lookupType: body.lookupType,
      identifier: cleanId,
      registeredName: body.registeredName,
      isActive: body.isActive,
    });
    res.status(201).json({ entry });
  } catch (error) {
    handleApiError(res, error, 'Failed to save Hakikisha entry');
  }
});

app.post('/api/mpesa/hakikisha/verify', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      lookupType: z.enum(['C2B_ACCOUNT', 'B2C_RECIPIENT']),
      identifier: z.string().min(2),
    });
    const body = schema.parse(req.body);
    const cleanId =
      body.lookupType === 'B2C_RECIPIENT' ? normalizeKenyanPhone(body.identifier) : body.identifier.trim();
    const match = await dbRepo.findHakikisha(body.lookupType, cleanId);
    res.json({ verified: Boolean(match), match });
  } catch (error) {
    handleApiError(res, error, 'Failed to verify Hakikisha record');
  }
});

app.delete('/api/mpesa/hakikisha/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid Hakikisha ID' });
      return;
    }
    await dbRepo.deleteHakikisha(id);
    res.json({ ok: true });
  } catch (error) {
    handleApiError(res, error, 'Failed to delete Hakikisha record');
  }
});

// ---------------------------------------------------------------------------
// B2C Disbursement + B2C Hakikisha Route
// ---------------------------------------------------------------------------

app.post('/api/mpesa/b2c/disburse', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      commandId: z.enum(['SalaryPayment', 'BusinessPayment', 'PromotionPayment']).default('BusinessPayment'),
      amount: z.coerce.number().positive().max(250000),
      partyB: z.string().min(9).max(16),
      remarks: z.string().min(2).max(100),
      occasion: z.string().max(100).optional(),
      requireHakikisha: z.boolean().default(true),
    });
    const body = schema.parse(req.body);
    const normalizedPhone = normalizeKenyanPhone(body.partyB);
    const hakikishaMatch = await dbRepo.findHakikisha('B2C_RECIPIENT', normalizedPhone);

    if (body.requireHakikisha && !hakikishaMatch) {
      res.status(412).json({
        error: `B2C Hakikisha check blocked payout: ${normalizedPhone} is not verified in the B2C Recipient Registry.`,
      });
      return;
    }

    const { cfg, originatorConversationId, payload, response } = await darajaClient.b2cDisburse({
      environment: body.environment,
      commandId: body.commandId,
      amount: body.amount,
      partyB: normalizedPhone,
      remarks: body.remarks,
      occasion: body.occasion,
    });

    const responseCode = String(response['ResponseCode'] ?? '');
    const tx = await dbRepo.createTransaction({
      userId: req.authUser!.id,
      txCategory: 'B2C',
      environment: body.environment,
      conversationId: (response['ConversationID'] as string) || null,
      originatorConversationId: (response['OriginatorConversationID'] as string) || originatorConversationId,
      phoneNumber: normalizedPhone,
      shortcode: cfg.shortcode,
      accountReference: body.occasion ?? body.commandId,
      commandId: body.commandId,
      amount: body.amount.toFixed(2),
      status: responseCode === '0' ? 'PENDING' : 'FAILED',
      hakikishaVerified: Boolean(hakikishaMatch),
      hakikishaAccountName: hakikishaMatch?.registeredName ?? null,
      resultCode: responseCode || null,
      resultDesc: (response['ResponseDescription'] as string) || null,
      rawRequest: payload,
      rawCallback: response,
    });

    res.status(201).json({ transaction: tx, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to submit B2C disbursement');
  }
});

// ---------------------------------------------------------------------------
// Pull Transactions Reconciliation, Account Balance, and Reversals Routes
// ---------------------------------------------------------------------------

app.post('/api/mpesa/pull/register', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      nominatedNumber: z.string().min(9).max(16),
      shortCode: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { response } = await darajaClient.pullRegister(body);
    res.json({ darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to register Pull Transactions endpoint');
  }
});

app.get('/api/mpesa/pull/history', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const runs = await dbRepo.listPullReconciliations(environment);
    res.json({ runs });
  } catch (error) {
    handleApiError(res, error, 'Failed to load reconciliation runs');
  }
});

app.post('/api/mpesa/pull/query', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      startDate: z.string().min(8),
      endDate: z.string().min(8),
      offsetValue: z.string().default('0'),
      shortCode: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { cfg, response } = await darajaClient.pullQuery(body);
    const queriedShortcode = body.shortCode?.trim() || cfg.shortcode;

    const rawList = extractPullItems(response);

    let matchedCount = 0;
    let recoveredCount = 0;
    let discrepancyCount = 0;

    for (const item of rawList) {
      const parsed = parsePullItem(item);
      if (!parsed.receipt) continue;

      const existing = await dbRepo.getTransactionByReceipt(parsed.receipt);
      if (!existing) {
        await dbRepo.createTransaction({
          userId: req.authUser!.id,
          txCategory: 'C2B',
          environment: body.environment,
          mpesaReceiptNumber: parsed.receipt,
          phoneNumber: parsed.phoneNumber,
          shortcode: queriedShortcode,
          accountReference: parsed.accountReference,
          commandId: parsed.commandId,
          amount: parsed.amount.toFixed(2),
          status: 'COMPLETED',
          resultCode: '0',
          resultDesc: 'Recovered via Pull Transactions API',
          hakikishaAccountName: parsed.senderName,
          rawCallback: item,
          transTime: parsed.transTime,
        });
        recoveredCount += 1;
      } else if (Math.abs(Number(existing.amount) - parsed.amount) > 0.01) {
        discrepancyCount += 1;
      } else {
        matchedCount += 1;
      }
    }

    const responseCode = String(response['ResponseCode'] ?? '');
    const run = await dbRepo.createPullReconciliation({
      userId: req.authUser!.id,
      environment: body.environment,
      shortcode: queriedShortcode,
      startDate: body.startDate,
      endDate: body.endDate,
      totalPulled: rawList.length,
      matchedCount,
      recoveredCount,
      discrepancyCount,
      pulledPayload: response,
      status: responseCode === '1001' && rawList.length === 0 ? 'NO_RECORDS' : 'COMPLETED',
    });

    res.status(201).json({ run, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to pull and reconcile transactions');
  }
});

app.get('/api/mpesa/balance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const balances = await dbRepo.listBalances(environment);
    res.json({ balances });
  } catch (error) {
    handleApiError(res, error, 'Failed to load account balances');
  }
});

app.post('/api/mpesa/balance/query', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      identifierType: z.enum(['1', '2', '4']).default('4'),
      remarks: z.string().min(1).max(100).default('Treasury balance check'),
      partyA: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { cfg, payload, response } = await darajaClient.accountBalance(body);

    const record = await dbRepo.createBalanceQuery({
      userId: req.authUser!.id,
      environment: body.environment,
      shortcode: body.partyA?.trim() || cfg.shortcode,
      conversationId: (response['ConversationID'] as string) || null,
      originatorConversationId: (response['OriginatorConversationID'] as string) || null,
      status: String(response['ResponseCode'] ?? '') === '0' ? 'PENDING' : 'FAILED',
      rawResult: {
        ...response,
        _request: payload,
      },
    });

    res.status(201).json({ balance: record, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to query M-Pesa account balance');
  }
});

app.get('/api/mpesa/reversals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const reversals = await dbRepo.listReversals(environment);
    res.json({ reversals });
  } catch (error) {
    handleApiError(res, error, 'Failed to load reversals');
  }
});

app.post('/api/mpesa/reversal', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      transactionId: z.string().min(4).max(32),
      amount: z.coerce.number().positive(),
      receiverParty: z.string().optional(),
      recieverIdentifierType: z.enum(['11', '4', '2', '1']).default('11'),
      remarks: z.string().min(2).max(100),
      occasion: z.string().max(100).optional(),
    });
    const body = schema.parse(req.body);
    const { cfg, payload, response } = await darajaClient.reverseTransaction(body);
    const responseCode = String(response['ResponseCode'] ?? '');

    const reversal = await dbRepo.createReversal({
      userId: req.authUser!.id,
      environment: body.environment,
      transactionId: body.transactionId,
      amount: body.amount.toFixed(2),
      receiverParty: body.receiverParty?.trim() || cfg.shortcode,
      remarks: body.remarks,
      conversationId: (response['ConversationID'] as string) || null,
      originatorConversationId: (response['OriginatorConversationID'] as string) || null,
      status: responseCode === '0' ? 'PENDING' : 'FAILED',
      resultCode: responseCode && responseCode !== '0' ? responseCode : null,
      resultDesc:
        responseCode && responseCode !== '0'
          ? String(response['ResponseDescription'] ?? response['errorMessage'] ?? 'Reversal request rejected')
          : null,
      rawCallback: {
        ...response,
        _request: payload,
      },
    });

    res.status(201).json({ reversal, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to submit transaction reversal');
  }
});

// ---------------------------------------------------------------------------
// Bill Manager API Routes
// ---------------------------------------------------------------------------

app.post('/api/mpesa/bill-manager/optin', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      email: z.string().email(),
      officialContact: z.string().min(9).max(16),
      sendReminders: z.enum(['0', '1']).default('1'),
      logo: z.string().optional(),
      shortCode: z.string().optional(),
    });
    const body = schema.parse(req.body);
    const { response } = await darajaClient.billManagerOptIn(body);
    res.json({ darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to opt in to Bill Manager');
  }
});

app.get('/api/mpesa/bill-manager/invoices', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const environment = parseEnvironment(req.query['env']);
    const invoices = await dbRepo.listBillInvoices(environment);
    res.json({ invoices });
  } catch (error) {
    handleApiError(res, error, 'Failed to load Bill Manager invoices');
  }
});

app.post('/api/mpesa/bill-manager/invoice', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      externalReference: z.string().min(2).max(40),
      billedFullName: z.string().min(2).max(100),
      billedPhoneNumber: z.string().min(9).max(16),
      billedPeriod: z.string().min(2).max(40),
      invoiceName: z.string().min(2).max(80),
      dueDate: z.string().min(8).max(20),
      accountReference: z.string().min(1).max(30),
      items: z
        .array(
          z.object({
            itemName: z.string().min(1).max(60),
            amount: z.coerce.number().positive(),
          }),
        )
        .min(1),
    });
    const body = schema.parse(req.body);
    const totalAmount = body.items.reduce((sum, item) => sum + item.amount, 0);

    const { response } = await darajaClient.billManagerSingleInvoice({
      ...body,
      amount: totalAmount,
    });

    const invoice = await dbRepo.createBillInvoice({
      userId: req.authUser!.id,
      environment: body.environment,
      externalReference: body.externalReference,
      invoiceName: body.invoiceName,
      billedFullName: body.billedFullName,
      billedPhoneNumber: normalizeKenyanPhone(body.billedPhoneNumber),
      billedPeriod: body.billedPeriod,
      accountReference: body.accountReference,
      dueDate: body.dueDate,
      amount: totalAmount.toFixed(2),
      items: body.items,
      status: 'ISSUED',
      rawResponse: response,
    });

    res.status(201).json({ invoice, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to create Bill Manager invoice');
  }
});

app.post('/api/mpesa/bill-manager/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      environment: envSchema,
      externalReference: z.string().min(2),
    });
    const body = schema.parse(req.body);
    const { response } = await darajaClient.billManagerCancelInvoice(body);
    await dbRepo.updateBillInvoiceByRef(body.externalReference, {
      status: 'CANCELLED',
      rawResponse: response,
    });
    res.json({ ok: true, darajaResponse: response });
  } catch (error) {
    handleApiError(res, error, 'Failed to cancel Bill Manager invoice');
  }
});

// ---------------------------------------------------------------------------
// Public Safaricom Daraja Callback Endpoints
// Mounted on both:
//   - /api/callbacks/:env/*  (clean Safaricom-compliant paths without query params or blocked keywords)
//   - /api/webhooks/daraja/* (legacy ?env= callback paths)
// ---------------------------------------------------------------------------

function resolveCallbackEnv(req: Request): DarajaEnvironment {
  return parseEnvironment(req.params['env'] ?? req.query['env']);
}

function parseResultParameters(resultObj: Record<string, unknown>): Map<string, unknown> {
  const map = new Map<string, unknown>();
  const rawParams = (resultObj['ResultParameters'] as Record<string, unknown> | undefined)?.['ResultParameter'];
  const params = (Array.isArray(rawParams) ? rawParams : rawParams ? [rawParams] : []) as Array<{
    Key?: string;
    Name?: string;
    Value?: unknown;
  }>;
  for (const p of params) {
    const paramKey = p.Key || p.Name;
    if (paramKey) map.set(paramKey, p.Value);
  }
  return map;
}

function extractPullItems(payload: Record<string, unknown>): Record<string, unknown>[] {
  const rawCandidate = Array.isArray(payload['Response'])
    ? payload['Response']
    : Array.isArray(payload['transactions'])
      ? payload['transactions']
      : [];
  return (rawCandidate as unknown[])
    .flat(2)
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)));
}

function parsePullItem(item: Record<string, unknown>) {
  const receipt = String(item['transactionId'] ?? item['TransactionId'] ?? item['TransID'] ?? '').trim();
  const rawAmt = Number(item['amount'] ?? item['Amount'] ?? item['TransAmount'] ?? 0);
  const amount = Number.isFinite(rawAmt) ? rawAmt : 0;
  const phoneNumber = String(item['msisdn'] ?? item['Msisdn'] ?? item['MSISDN'] ?? 'UNKNOWN').trim() || 'UNKNOWN';
  const accountReference = String(
    item['billreference'] ?? item['billRefNumber'] ?? item['BillRefNumber'] ?? '',
  ).trim();
  const commandId = String(
    item['transactiontype'] ?? item['transactionType'] ?? item['TransactionType'] ?? 'PullRecovered',
  ).trim();
  const transTime = String(item['trxDate'] ?? item['TrxDate'] ?? item['TransTime'] ?? '').trim();
  const senderRaw = item['sender'] ?? item['Sender'];
  const senderName = typeof senderRaw === 'string' && senderRaw.trim() ? senderRaw.trim() : undefined;
  const shortCode = String(item['shortCode'] ?? item['ShortCode'] ?? item['BusinessShortCode'] ?? '').trim();
  return { receipt, amount, phoneNumber, accountReference, commandId, transTime, senderName, shortCode };
}

function createDarajaCallbackRouter(): express.Router {
  const router = express.Router({ mergeParams: true });

  router.get('/ping', (req: Request, res: Response) => {
    const env = resolveCallbackEnv(req);
    res.json({ ok: true, service: 'daraja-callbacks', env });
  });

  // 1. STK Push CallBackURL
  router.post('/stk', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const stkCallback = ((body['Body'] as Record<string, unknown> | undefined)?.['stkCallback'] ??
        body) as Record<string, unknown>;

      const checkoutRequestId = String(stkCallback['CheckoutRequestID'] ?? '').trim();
      const merchantRequestId = String(stkCallback['MerchantRequestID'] ?? '').trim();
      const resultCode = String(stkCallback['ResultCode'] ?? '').trim();
      const resultDesc = String(stkCallback['ResultDesc'] ?? '').trim();
      const callbackMetadata = stkCallback['CallbackMetadata'] as Record<string, unknown> | undefined;
      const rawItems = callbackMetadata?.['Item'];
      const items = (Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : []) as Array<{
        Name?: string;
        Value?: unknown;
      }>;

      const meta = new Map<string, unknown>();
      for (const item of items) {
        if (item?.Name) meta.set(item.Name, item.Value);
      }

      const receiptRaw = meta.get('MpesaReceiptNumber');
      const transDateRaw = meta.get('TransactionDate');
      const receipt = receiptRaw !== undefined && receiptRaw !== null ? String(receiptRaw).trim() || null : null;
      const transDate = transDateRaw !== undefined && transDateRaw !== null ? String(transDateRaw).trim() || null : null;

      logger.info({
        event: 'stk_callback_received',
        environment: env,
        checkoutRequestId: checkoutRequestId || null,
        merchantRequestId: merchantRequestId || null,
        mpesaReceiptNumber: receipt,
        resultCode: resultCode || null,
        resultDesc: resultDesc || null,
        stkCallback: body,
      }, 'STK Push Checkout Ledger callback payload');

      let matchedCheckoutRequestId = checkoutRequestId;
      if (matchedCheckoutRequestId) {
        const matched = await dbRepo.getTransactionByCheckoutId(matchedCheckoutRequestId);
        if (!matched && merchantRequestId) {
          const merchantMatched = await dbRepo.getTransactionByMerchantId(merchantRequestId);
          matchedCheckoutRequestId = merchantMatched?.checkoutRequestId ?? '';
        }
      } else if (merchantRequestId) {
        const merchantMatched = await dbRepo.getTransactionByMerchantId(merchantRequestId);
        matchedCheckoutRequestId = merchantMatched?.checkoutRequestId ?? '';
      }

      if (matchedCheckoutRequestId) {
        await stkAutoQueryService.cancelAutoQuery(matchedCheckoutRequestId, 'COMPLETED_BY_CALLBACK');
        const updated = await dbRepo.updateTransactionByCheckoutId(matchedCheckoutRequestId, {
          status: resultCode === '0' ? 'COMPLETED' : 'FAILED',
          mpesaReceiptNumber: receipt,
          resultCode,
          resultDesc,
          transTime: transDate,
          rawCallback: body,
          autoQueryEnabled: false,
          autoQueryStatus: 'COMPLETED_BY_CALLBACK',
          autoQueryNextRunAt: null,
          autoQueryLastError: null,
        });
        logger.info({
          event: 'stk_callback_applied',
          environment: env,
          checkoutRequestId: matchedCheckoutRequestId,
          mpesaReceiptNumber: receipt,
          transactionUpdated: Boolean(updated),
        }, 'STK Push callback applied to transaction ledger');
      } else {
        logger.warn({
          event: 'stk_callback_unmatched',
          environment: env,
          checkoutRequestId: checkoutRequestId || null,
          merchantRequestId: merchantRequestId || null,
        }, 'STK Push callback did not match a transaction');
      }

      if (resultCode && resultCode !== '0') {
        await dbRepo.logDarajaError({
          environment: env,
          apiDomain: 'STK',
          errorCode: resultCode,
          errorMessage: resultDesc || 'STK Push transaction failed or cancelled by customer',
          correlationId: checkoutRequestId || getCorrelationId(),
          responsePayload: body,
        });
      }

      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('STK CallBackURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 2. C2B ValidationURL
  router.post('/c2b/validation', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const msisdn = String(body['MSISDN'] ?? '').trim();
      const rawAmount = Number(body['TransAmount']);
      const billRef = String(body['BillRefNumber'] ?? '').trim();

      if (!msisdn) {
        res.json({
          ResultCode: 'C2B00011',
          ResultDesc: 'Rejected: Invalid MSISDN',
        });
        return;
      }

      if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
        res.json({
          ResultCode: 'C2B00013',
          ResultDesc: 'Rejected: Invalid transaction amount',
        });
        return;
      }

      const allC2bEntries = await dbRepo.listHakikisha('C2B_ACCOUNT');

      // Enforce C2B Hakikisha match when merchant has configured C2B account records
      if (allC2bEntries.length > 0) {
        const match = await dbRepo.findHakikisha('C2B_ACCOUNT', billRef);
        if (!match) {
          res.json({
            ResultCode: 'C2B00012',
            ResultDesc: 'Rejected: Account reference failed C2B Hakikisha verification',
          });
          return;
        }
      }

      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('C2B ValidationURL error:', error);
      res.json({ ResultCode: 'C2B00016', ResultDesc: 'Other Error' });
    }
  });

  // 3. C2B ConfirmationURL
  router.post('/c2b/confirmation', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const receipt = String(body['TransID'] ?? '').trim();
      const billRef = String(body['BillRefNumber'] ?? '').trim();
      const existing = receipt ? await dbRepo.getTransactionByReceipt(receipt) : null;

      if (!existing && receipt) {
        const hakikisha = billRef ? await dbRepo.findHakikisha('C2B_ACCOUNT', billRef) : null;
        const fullName = [body['FirstName'], body['MiddleName'], body['LastName']]
          .filter((v) => typeof v === 'string' && v.trim().length > 0)
          .join(' ');

        await dbRepo.createTransaction({
          userId: null,
          txCategory: 'C2B',
          environment: env,
          mpesaReceiptNumber: receipt,
          phoneNumber: String(body['MSISDN'] ?? 'UNKNOWN'),
          shortcode: String(body['BusinessShortCode'] ?? ''),
          accountReference: billRef || null,
          commandId: String(body['TransactionType'] ?? 'Pay Bill'),
          amount: (Number.isFinite(Number(body['TransAmount'] ?? 0)) ? Number(body['TransAmount'] ?? 0) : 0).toFixed(2),
          status: 'COMPLETED',
          hakikishaVerified: Boolean(hakikisha),
          hakikishaAccountName: hakikisha?.registeredName || fullName || null,
          resultCode: '0',
          resultDesc: 'C2B payment confirmed',
          rawCallback: body,
          transTime: String(body['TransTime'] ?? ''),
        });
      }

      res.json({ ResultCode: 0, ResultDesc: 'Success' });
    } catch (error) {
      console.error('C2B ConfirmationURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Success' });
    }
  });

  // 4. B2C ResultURL
  router.post('/b2c/result', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      const resultCode = String(result['ResultCode'] ?? '');
      const resultDesc = String(result['ResultDesc'] ?? '');
      const params = parseResultParameters(result);

      const receipt =
        params.get('TransactionReceipt') ??
        params.get('MpesaReceiptNumber') ??
        (result['TransactionID'] as string | undefined) ??
        null;
      const completedAt =
        params.get('TransactionCompletedDateTime') ?? params.get('TransactionCompletedTime') ?? null;

      if (origId || convId) {
        await dbRepo.updateTransactionByOriginatorId(
          origId,
          {
            status: resultCode === '0' ? 'COMPLETED' : 'FAILED',
            mpesaReceiptNumber: receipt ? String(receipt) : null,
            resultCode,
            resultDesc,
            hakikishaAccountName: params.get('ReceiverPartyPublicName')
              ? String(params.get('ReceiverPartyPublicName'))
              : undefined,
            hakikishaVerified: params.has('ReceiverPartyPublicName') ? true : undefined,
            transTime: completedAt ? String(completedAt) : null,
            rawCallback: body,
          },
          convId,
        );
      }

      if (resultCode && resultCode !== '0') {
        await dbRepo.logDarajaError({
          environment: env,
          apiDomain: 'B2C',
          errorCode: resultCode,
          errorMessage: resultDesc || 'B2C payout failed',
          correlationId: origId || convId || getCorrelationId(),
          responsePayload: body,
        });
      }

      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('B2C ResultURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 5. B2C QueueTimeOutURL
  router.post('/b2c/timeout', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      if (origId || convId) {
        await dbRepo.updateTransactionByOriginatorId(
          origId,
          {
            status: 'TIMEOUT',
            resultDesc: 'B2C QueueTimeOutURL triggered',
            rawCallback: body,
          },
          convId,
        );
      }
      await dbRepo.logDarajaError({
        environment: env,
        apiDomain: 'B2C',
        errorCode: 'QUEUE_TIMEOUT',
        errorMessage: 'B2C disbursement timed out in Safaricom queue',
        correlationId: origId || convId || getCorrelationId(),
        responsePayload: body,
      });
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('B2C QueueTimeOutURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 6. Account Balance ResultURL
  router.post('/balance/result', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      const resultCode = String(result['ResultCode'] ?? '');
      const resultDesc = String(result['ResultDesc'] ?? '');
      const params = parseResultParameters(result);
      const balanceText = String(params.get('AccountBalance') ?? '');

      // Daraja AccountBalance string format: "Working Account|KES|1000.00|1000.00|0.00|0.00&Utility Account|KES|..."
      let working: string | null = null;
      let utility: string | null = null;
      let charges: string | null = null;
      let merchant: string | null = null;

      const parseNumericBalance = (raw?: string | null): string | null => {
        const cleaned = (raw ?? '').replace(/,/g, '').trim();
        return /^-?\d+(\.\d+)?$/.test(cleaned) ? cleaned : null;
      };

      for (const part of balanceText.split('&')) {
        const cols = part.split('|');
        const acctName = (cols[0] ?? '').toLowerCase();
        const available = parseNumericBalance(cols[3]?.trim() ? cols[3] : cols[2]);
        if (!available) continue;
        if (acctName.includes('working')) working = available;
        else if (acctName.includes('utility')) utility = available;
        else if (acctName.includes('charges')) charges = available;
        else if (acctName.includes('merchant')) merchant = available;
      }

      if (origId || convId) {
        await dbRepo.updateBalanceByOriginatorId(
          origId,
          {
            workingBalance: working,
            utilityBalance: utility,
            chargesPaidBalance: charges,
            merchantAccountBalance: merchant,
            rawResult: body,
            status: resultCode === '0' ? 'COMPLETED' : 'FAILED',
          },
          convId,
        );
      }

      if (resultCode && resultCode !== '0') {
        await dbRepo.logDarajaError({
          environment: env,
          apiDomain: 'BALANCE',
          errorCode: resultCode,
          errorMessage: resultDesc || 'Account balance query failed',
          correlationId: origId || convId || getCorrelationId(),
          responsePayload: body,
        });
      }

      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Balance ResultURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 7. Account Balance QueueTimeOutURL
  router.post('/balance/timeout', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      if (origId || convId) {
        await dbRepo.updateBalanceByOriginatorId(origId, { status: 'FAILED', rawResult: body }, convId);
      }
      await dbRepo.logDarajaError({
        environment: env,
        apiDomain: 'BALANCE',
        errorCode: 'QUEUE_TIMEOUT',
        errorMessage: 'Account balance query timed out in Safaricom queue',
        correlationId: origId || convId || getCorrelationId(),
        responsePayload: body,
      });
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Balance QueueTimeOutURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 8. Transaction Reversal ResultURL
  router.post('/reversal/result', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      const resultCode = String(result['ResultCode'] ?? '');
      const resultDesc = String(result['ResultDesc'] ?? '');

      if (origId || convId) {
        await dbRepo.updateReversalByOriginatorId(
          origId,
          {
            status: resultCode === '0' ? 'COMPLETED' : 'FAILED',
            resultCode,
            resultDesc,
            rawCallback: body,
          },
          convId,
        );
      }
      if (resultCode && resultCode !== '0') {
        await dbRepo.logDarajaError({
          environment: env,
          apiDomain: 'REVERSAL',
          errorCode: resultCode,
          errorMessage: resultDesc || 'Transaction reversal failed',
          correlationId: origId || convId || getCorrelationId(),
          responsePayload: body,
        });
      }
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Reversal ResultURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 9. Transaction Reversal QueueTimeOutURL
  router.post('/reversal/timeout', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const result = (body['Result'] ?? body) as Record<string, unknown>;
      const origId = String(result['OriginatorConversationID'] ?? '');
      const convId = String(result['ConversationID'] ?? '');
      if (origId || convId) {
        await dbRepo.updateReversalByOriginatorId(
          origId,
          {
            status: 'FAILED',
            resultDesc: 'Reversal request timed out',
            rawCallback: body,
          },
          convId,
        );
      }
      await dbRepo.logDarajaError({
        environment: env,
        apiDomain: 'REVERSAL',
        errorCode: 'QUEUE_TIMEOUT',
        errorMessage: 'Transaction reversal timed out in Safaricom queue',
        correlationId: origId || convId || getCorrelationId(),
        responsePayload: body,
      });
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Reversal QueueTimeOutURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 10. Bill Manager callbackurl
  router.post('/bill-manager', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const invoiceNumber = String(body['InvoiceNumber'] ?? body['externalReference'] ?? body['accountReference'] ?? '');
      const transId = String(body['TransID'] ?? body['transactionId'] ?? body['receiptNumber'] ?? '');
      if (invoiceNumber) {
        await dbRepo.updateBillInvoiceByRef(invoiceNumber, {
          status: 'PAID',
          mpesaReceiptNumber: transId || null,
          paidAt: new Date(),
          rawResponse: body,
        });
      }
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Bill Manager callbackurl error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  // 11. Pull Transactions CallBackURL
  router.post('/pull', async (req: Request, res: Response) => {
    try {
      const env = resolveCallbackEnv(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawList = extractPullItems(body);

      if (rawList.length > 0) {
        let matchedCount = 0;
        let recoveredCount = 0;
        let discrepancyCount = 0;

        for (const item of rawList) {
          const parsed = parsePullItem(item);
          if (!parsed.receipt) continue;

          const existing = await dbRepo.getTransactionByReceipt(parsed.receipt);
          if (!existing) {
            await dbRepo.createTransaction({
              userId: null,
              txCategory: 'C2B',
              environment: env,
              mpesaReceiptNumber: parsed.receipt,
              phoneNumber: parsed.phoneNumber,
              shortcode: parsed.shortCode,
              accountReference: parsed.accountReference,
              commandId: parsed.commandId,
              amount: parsed.amount.toFixed(2),
              status: 'COMPLETED',
              resultCode: '0',
              resultDesc: 'Received via Pull Transactions CallBackURL',
              hakikishaAccountName: parsed.senderName,
              rawCallback: item,
              transTime: parsed.transTime,
            });
            recoveredCount += 1;
          } else if (Math.abs(Number(existing.amount) - parsed.amount) > 0.01) {
            discrepancyCount += 1;
          } else {
            matchedCount += 1;
          }
        }

        const nowIso = new Date().toISOString();
        const firstShortcode = parsePullItem(rawList[0]).shortCode;
        await dbRepo.createPullReconciliation({
          userId: null,
          environment: env,
          shortcode: firstShortcode,
          startDate: nowIso,
          endDate: nowIso,
          totalPulled: rawList.length,
          matchedCount,
          recoveredCount,
          discrepancyCount,
          pulledPayload: body,
          status: 'COMPLETED',
        });
      }

      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    } catch (error) {
      console.error('Pull CallBackURL error:', error);
      res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
    }
  });

  return router;
}

const darajaCallbackRouter = createDarajaCallbackRouter();
app.use('/api/callbacks/:env', darajaCallbackRouter);
app.use('/api/webhooks/daraja', darajaCallbackRouter);

// Ensure unmatched /api/* requests return JSON 404 rather than HTML SPA fallback
app.use('/api', (_req: Request, res: Response) => {
  const ctx = getRequestContext();
  res.status(404).json({
    error: 'API route not found',
    requestId: ctx?.requestId ?? null,
    traceId: ctx?.traceId ?? null,
  });
});

// ---------------------------------------------------------------------------
// Frontend Hosting & Startup Banner
// ---------------------------------------------------------------------------

function getNetworkAddresses(): string[] {
  const addresses: string[] = [];
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    if (!iface) continue;
    for (const details of iface) {
      if (details.family === 'IPv4' && !details.internal) {
        addresses.push(details.address);
      }
    }
  }
  return addresses;
}

function printStartupBanner(elapsedMs: number, servingClientDist: boolean): void {
  const useColor = Boolean(process.stdout.isTTY) && !process.env['NO_COLOR'];
  const c = {
    reset: useColor ? '\x1b[0m' : '',
    bold: useColor ? '\x1b[1m' : '',
    dim: useColor ? '\x1b[2m' : '',
    green: useColor ? '\x1b[32m' : '',
    cyan: useColor ? '\x1b[36m' : '',
  };

  const nodeEnv = process.env['NODE_ENV'] || 'development';
  const connMode = dbRepo.getConnectionMode();
  const dbLabel =
    connMode === 'pooled'
      ? 'Neon PostgreSQL (pooled)'
      : connMode === 'direct_fallback'
        ? `Neon PostgreSQL ${c.dim}(direct fallback — set pooled DATABASE_URL)${c.reset}`
        : `Neon PostgreSQL ${c.dim}(missing DATABASE_URL)${c.reset}`;
  const modeLabel = servingClientDist
    ? `${nodeEnv} (API + client/dist)`
    : `${nodeEnv} (API server; Vite proxies /api)`;
  const webhookInfo = resolveWebhookBaseUrl();
  const networkAddrs = getNetworkAddresses();

  const lines = [
    '',
    `  ${c.green}${c.bold}DarajaPay Ops${c.reset} ${c.dim}server ready in ${Math.round(elapsedMs)} ms${c.reset}`,
    '',
    `  ${c.green}➜${c.reset}  ${c.bold}Local:${c.reset}    ${c.cyan}http://localhost:${PORT}${c.reset}`,
    ...networkAddrs.map(
      (addr) => `  ${c.dim}➜${c.reset}  ${c.bold}Network:${c.reset}  ${c.cyan}http://${addr}:${PORT}${c.reset}`,
    ),
    `  ${c.dim}➜${c.reset}  ${c.bold}Mode:${c.reset}     ${modeLabel}`,
    `  ${c.dim}➜${c.reset}  ${c.bold}Storage:${c.reset}  ${dbLabel}`,
    `  ${c.dim}➜${c.reset}  ${c.bold}Webhooks:${c.reset} ${webhookInfo.baseUrl} ${c.dim}(${webhookInfo.source})${c.reset}`,
    '',
  ];

  console.log(lines.join('\n'));
}

async function startServer() {
  const startedAt = performance.now();
  await dbRepo.ensureReady();
  const hasClientDist = fs.existsSync(path.join(CLIENT_DIST_DIR, 'index.html'));
  const servingClientDist = process.env['NODE_ENV'] === 'production' && hasClientDist;

  if (servingClientDist) {
    app.use(express.static(CLIENT_DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(CLIENT_DIST_DIR, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    printStartupBanner(performance.now() - startedAt, servingClientDist);
    void stkAutoQueryService.rehydratePendingAutoQueries();
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
