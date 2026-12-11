import { dbRepo, type MpesaTransactionRecord } from '../db/repository.ts';
import { DarajaApiError, darajaClient } from './daraja.ts';

export const MAX_STK_AUTO_QUERY_RETRIES = 3;
export const MIN_STK_AUTO_QUERY_INTERVAL_SEC = 5;
export const MAX_STK_AUTO_QUERY_INTERVAL_SEC = 120;
export const DEFAULT_STK_AUTO_QUERY_INTERVAL_SEC = 10;

const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();
const inFlightQueries = new Set<string>();

export function clampAutoQueryIntervalSec(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_STK_AUTO_QUERY_INTERVAL_SEC;
  }
  return Math.min(
    MAX_STK_AUTO_QUERY_INTERVAL_SEC,
    Math.max(MIN_STK_AUTO_QUERY_INTERVAL_SEC, Math.round(raw)),
  );
}

function clearTimer(checkoutRequestId: string): void {
  const existing = activeTimers.get(checkoutRequestId);
  if (existing) {
    clearTimeout(existing);
    activeTimers.delete(checkoutRequestId);
  }
}

function armTimer(checkoutRequestId: string, delayMs: number): void {
  clearTimer(checkoutRequestId);
  const safeDelay = Math.max(250, delayMs);
  const timer = setTimeout(() => {
    activeTimers.delete(checkoutRequestId);
    void executeScheduledQuery(checkoutRequestId);
  }, safeDelay);
  activeTimers.set(checkoutRequestId, timer);
}

function isNonRetryableDarajaError(err: unknown): boolean {
  if (!(err instanceof DarajaApiError)) return false;
  if (err.errorCode === 'MISSING_CREDENTIALS') return true;
  return err.status === 400 || err.status === 401 || err.status === 403 || err.status === 404 || err.status === 428;
}

export async function executeScheduledQuery(checkoutRequestId: string): Promise<MpesaTransactionRecord | null> {
  if (inFlightQueries.has(checkoutRequestId)) {
    return dbRepo.getTransactionByCheckoutId(checkoutRequestId);
  }
  inFlightQueries.add(checkoutRequestId);

  try {
    const tx = await dbRepo.getTransactionByCheckoutId(checkoutRequestId);
    if (!tx) return null;

    if (tx.status !== 'PENDING') {
      clearTimer(checkoutRequestId);
      if (tx.autoQueryEnabled || tx.autoQueryStatus === 'SCHEDULED' || tx.autoQueryStatus === 'QUERYING') {
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          autoQueryEnabled: false,
          autoQueryNextRunAt: null,
          autoQueryStatus:
            tx.autoQueryStatus === 'COMPLETED_TERMINAL' ? 'COMPLETED_TERMINAL' : 'COMPLETED_BY_CALLBACK',
        });
      }
      return tx;
    }

    if (!tx.autoQueryEnabled) {
      clearTimer(checkoutRequestId);
      return tx;
    }

    // Strict hard cap: 3 retries only — never execute a 4th automated query
    if (tx.autoQueryRetries >= MAX_STK_AUTO_QUERY_RETRIES) {
      clearTimer(checkoutRequestId);
      return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
        autoQueryEnabled: false,
        autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
        autoQueryStatus: 'EXHAUSTED',
        autoQueryNextRunAt: null,
      });
    }

    const attemptNumber = tx.autoQueryRetries + 1;
    const intervalSec = clampAutoQueryIntervalSec(tx.autoQueryIntervalSec);

    await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
      autoQueryStatus: 'QUERYING',
      autoQueryLastAttemptAt: new Date(),
      autoQueryNextRunAt: null,
      autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
    });

    try {
      const { outcome } = await darajaClient.stkQuery({
        environment: tx.environment,
        checkoutRequestId,
        businessShortCode: tx.shortcode || undefined,
      });

      // Re-check DB in case Safaricom CallBackURL settled the transaction while STK query was in flight
      const latest = await dbRepo.getTransactionByCheckoutId(checkoutRequestId);
      if (latest && latest.status !== 'PENDING') {
        clearTimer(checkoutRequestId);
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          autoQueryEnabled: false,
          autoQueryRetries: attemptNumber,
          autoQueryStatus: 'COMPLETED_BY_CALLBACK',
          autoQueryNextRunAt: null,
          autoQueryLastError: null,
        });
      }

      if (outcome.state !== 'PENDING') {
        clearTimer(checkoutRequestId);
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          status: outcome.state,
          resultCode: outcome.resultCode,
          resultDesc: outcome.resultDesc,
          rawCallback: outcome.rawResponse,
          autoQueryEnabled: false,
          autoQueryRetries: attemptNumber,
          autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
          autoQueryStatus: 'COMPLETED_TERMINAL',
          autoQueryNextRunAt: null,
          autoQueryLastError: null,
        });
      }

      // Still PENDING
      if (attemptNumber >= MAX_STK_AUTO_QUERY_RETRIES) {
        clearTimer(checkoutRequestId);
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          resultCode: outcome.resultCode ?? tx.resultCode,
          resultDesc: outcome.resultDesc ?? tx.resultDesc,
          rawCallback: outcome.rawResponse,
          autoQueryEnabled: false,
          autoQueryRetries: attemptNumber,
          autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
          autoQueryStatus: 'EXHAUSTED',
          autoQueryNextRunAt: null,
          autoQueryLastError:
            outcome.resultDesc ?? 'Transaction remained pending after 3 automated status query retries.',
        });
      }

      const nextRunAt = new Date(Date.now() + intervalSec * 1000);
      const updated = await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
        resultCode: outcome.resultCode ?? tx.resultCode,
        resultDesc: outcome.resultDesc ?? tx.resultDesc,
        rawCallback: outcome.rawResponse,
        autoQueryEnabled: true,
        autoQueryIntervalSec: intervalSec,
        autoQueryRetries: attemptNumber,
        autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
        autoQueryStatus: 'SCHEDULED',
        autoQueryNextRunAt: nextRunAt,
        autoQueryLastError: null,
      });

      armTimer(checkoutRequestId, intervalSec * 1000);
      return updated;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Automated STK status query failed';

      if (isNonRetryableDarajaError(err)) {
        clearTimer(checkoutRequestId);
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          autoQueryEnabled: false,
          autoQueryRetries: attemptNumber,
          autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
          autoQueryStatus: 'STOPPED_ERROR',
          autoQueryNextRunAt: null,
          autoQueryLastError: errorMsg,
        });
      }

      if (attemptNumber >= MAX_STK_AUTO_QUERY_RETRIES) {
        clearTimer(checkoutRequestId);
        return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
          autoQueryEnabled: false,
          autoQueryRetries: attemptNumber,
          autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
          autoQueryStatus: 'EXHAUSTED',
          autoQueryNextRunAt: null,
          autoQueryLastError: errorMsg,
        });
      }

      const nextRunAt = new Date(Date.now() + intervalSec * 1000);
      const updated = await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
        autoQueryEnabled: true,
        autoQueryIntervalSec: intervalSec,
        autoQueryRetries: attemptNumber,
        autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
        autoQueryStatus: 'SCHEDULED',
        autoQueryNextRunAt: nextRunAt,
        autoQueryLastError: errorMsg,
      });

      armTimer(checkoutRequestId, intervalSec * 1000);
      return updated;
    }
  } finally {
    inFlightQueries.delete(checkoutRequestId);
  }
}

export const stkAutoQueryService = {
  async scheduleAutoQuery(
    checkoutRequestId: string,
    intervalSec?: number,
    options?: { resetRetries?: boolean },
  ): Promise<MpesaTransactionRecord | null> {
    const tx = await dbRepo.getTransactionByCheckoutId(checkoutRequestId);
    if (!tx || tx.txCategory !== 'STK_PUSH') return null;

    if (tx.status !== 'PENDING') {
      clearTimer(checkoutRequestId);
      return tx;
    }

    const clampedInterval = clampAutoQueryIntervalSec(intervalSec ?? tx.autoQueryIntervalSec);
    const resetRetries = options?.resetRetries ?? true;
    const startingRetries = resetRetries ? 0 : tx.autoQueryRetries;

    if (startingRetries >= MAX_STK_AUTO_QUERY_RETRIES) {
      clearTimer(checkoutRequestId);
      return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
        autoQueryEnabled: false,
        autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
        autoQueryStatus: 'EXHAUSTED',
        autoQueryNextRunAt: null,
      });
    }

    const nextRunAt = new Date(Date.now() + clampedInterval * 1000);
    const updated = await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
      autoQueryEnabled: true,
      autoQueryIntervalSec: clampedInterval,
      autoQueryRetries: startingRetries,
      autoQueryMaxRetries: MAX_STK_AUTO_QUERY_RETRIES,
      autoQueryStatus: 'SCHEDULED',
      autoQueryNextRunAt: nextRunAt,
      autoQueryLastError: null,
    });

    armTimer(checkoutRequestId, clampedInterval * 1000);
    return updated;
  },

  async cancelAutoQuery(
    checkoutRequestId: string,
    reason: 'CANCELLED' | 'COMPLETED_BY_CALLBACK' | 'COMPLETED_TERMINAL' = 'CANCELLED',
  ): Promise<MpesaTransactionRecord | null> {
    clearTimer(checkoutRequestId);
    const tx = await dbRepo.getTransactionByCheckoutId(checkoutRequestId);
    if (!tx) return null;

    if (!tx.autoQueryEnabled && tx.autoQueryStatus !== 'SCHEDULED' && tx.autoQueryStatus !== 'QUERYING') {
      return tx;
    }

    return await dbRepo.updateTransactionByCheckoutId(checkoutRequestId, {
      autoQueryEnabled: false,
      autoQueryStatus: reason,
      autoQueryNextRunAt: null,
    });
  },

  async rehydratePendingAutoQueries(): Promise<void> {
    try {
      const pending = await dbRepo.listActiveAutoQueryTransactions();
      const nowMs = Date.now();

      for (const tx of pending) {
        if (!tx.checkoutRequestId) continue;

        if (tx.autoQueryRetries >= MAX_STK_AUTO_QUERY_RETRIES) {
          await dbRepo.updateTransactionByCheckoutId(tx.checkoutRequestId, {
            autoQueryEnabled: false,
            autoQueryStatus: 'EXHAUSTED',
            autoQueryNextRunAt: null,
          });
          continue;
        }

        const intervalSec = clampAutoQueryIntervalSec(tx.autoQueryIntervalSec);
        const nextRunMs = tx.autoQueryNextRunAt ? new Date(tx.autoQueryNextRunAt).getTime() : nowMs;
        const delayMs = Number.isFinite(nextRunMs) ? Math.max(1000, nextRunMs - nowMs) : intervalSec * 1000;

        if (tx.autoQueryStatus === 'QUERYING') {
          await dbRepo.updateTransactionByCheckoutId(tx.checkoutRequestId, {
            autoQueryStatus: 'SCHEDULED',
            autoQueryNextRunAt: new Date(nowMs + delayMs),
          });
        }

        armTimer(tx.checkoutRequestId, delayMs);
      }
    } catch (err) {
      console.error('Failed to rehydrate pending STK auto-query schedules:', err);
    }
  },
};
