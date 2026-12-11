import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from './auth.ts';

export interface RequestContext {
  requestId: string;
  traceId: string;
  startedAt: number;
}

const SAFE_ID_PATTERN = /^[a-zA-Z0-9._-]{8,64}$/;
const TRACEPARENT_PATTERN = /^00-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i;
const CLOUD_TRACE_PATTERN = /^([0-9a-f]{32})(?:\/\d+(?:;o=\d+)?)?$/i;

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

function firstHeaderValue(raw: string | string[] | undefined): string | null {
  if (typeof raw === 'string') return raw.trim() || null;
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim() || null;
  return null;
}

export function sanitizeCorrelationHeader(raw: string | string[] | undefined): string | null {
  const value = firstHeaderValue(raw);
  if (!value) return null;
  return SAFE_ID_PATTERN.test(value) ? value : null;
}

export function extractRequestId(headers: Request['headers']): string {
  return sanitizeCorrelationHeader(headers['x-request-id']) ?? crypto.randomUUID();
}

export function extractTraceId(headers: Request['headers']): string {
  const direct =
    sanitizeCorrelationHeader(headers['x-trace-id']) ?? sanitizeCorrelationHeader(headers['x-tracing-id']);
  if (direct) return direct;

  const traceparent = firstHeaderValue(headers['traceparent']);
  if (traceparent) {
    const match = TRACEPARENT_PATTERN.exec(traceparent);
    if (match?.[1] && !/^0+$/.test(match[1])) {
      return match[1].toLowerCase();
    }
  }

  const cloudTrace = firstHeaderValue(headers['x-cloud-trace-context']);
  if (cloudTrace) {
    const match = CLOUD_TRACE_PATTERN.exec(cloudTrace);
    if (match?.[1] && !/^0+$/.test(match[1])) {
      return match[1].toLowerCase();
    }
  }

  return crypto.randomUUID();
}

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function getCorrelationId(): string | null {
  const ctx = requestContextStorage.getStore();
  if (!ctx) return null;
  return ctx.traceId;
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = extractRequestId(req.headers);
  const traceId = extractTraceId(req.headers);
  const context: RequestContext = {
    requestId,
    traceId,
    startedAt: Date.now(),
  };

  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-Trace-Id', traceId);

  if (req.path.startsWith('/api/')) {
    res.on('finish', () => {
      if (res.statusCode < 500) return;
      const authReq = req as AuthRequest;
      console.error(
        JSON.stringify({
          type: 'http_request',
          requestId,
          traceId,
          method: req.method,
          path: req.originalUrl || req.url,
          status: res.statusCode,
          durationMs: Date.now() - context.startedAt,
          userId: authReq.authUser?.id ?? null,
        }),
      );
    });
  }

  requestContextStorage.run(context, () => {
    next();
  });
}
