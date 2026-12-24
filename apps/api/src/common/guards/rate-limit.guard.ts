import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';

/**
 * A cap on how often one address may call a public write (the shop's checkout
 * and its proof upload, BUSINESS_LOGIC §24 "Spam").
 *
 * In memory, per instance: on a host with one long-lived process that is the
 * whole answer; on serverless each instance counts on its own, which still
 * stops a script hammering one connection. GUESS 2026-12-17: good enough until
 * fake orders appear, when the plan's answer is Cloudflare Turnstile.
 *
 * Loopback is not counted outside production — the e2e suites place hundreds
 * of orders from one machine. `RATE_LIMIT_LOOPBACK=on` counts it anyway.
 */
export const RATE_LIMIT_KEY = 'rateLimit';

export interface RateLimitRule {
  /** Calls allowed per window. */
  limit: number;
  windowMs: number;
}

export const RateLimit = (limit: number, windowMs: number) =>
  SetMetadata(RATE_LIMIT_KEY, { limit, windowMs } satisfies RateLimitRule);

const TAKE_BACK = Symbol('takeBackAttempt');

/**
 * Take this call off its address's count: it was refused for something the
 * caller did not do (a price that moved during checkout, §24 "Spam"). At most
 * `limit` a window, so no caller can go on for free. Nothing to do when the
 * guard did not count it.
 */
export function takeBackAttempt(req: object): void {
  (req as { [TAKE_BACK]?: () => void })[TAKE_BACK]?.();
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

interface Req {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  route?: { path?: string };
  method?: string;
  [TAKE_BACK]?: () => void;
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private hits = new Map<string, number[]>();

  constructor(
    private reflector: Reflector,
    private config: ConfigService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const rule = this.reflector.getAllAndOverride<RateLimitRule | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!rule) return true;
    const req = context.switchToHttp().getRequest<Req>();
    const ip = clientIp(req);
    if (
      LOOPBACK.has(ip) &&
      this.config.get<string>('NODE_ENV') !== 'production' &&
      this.config.get<string>('RATE_LIMIT_LOOPBACK') !== 'on'
    ) {
      return true;
    }
    const key = `${req.method} ${req.route?.path ?? ''} ${ip}`;
    const now = Date.now();
    const recent = this.within(key, now, rule.windowMs);
    if (recent.length >= rule.limit) {
      this.hits.set(key, recent);
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message:
            'Too many attempts from this connection. Wait a few minutes and try again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    recent.push(now);
    this.hits.set(key, recent);
    req[TAKE_BACK] = () => {
      const spared = this.within(`spared ${key}`, now, rule.windowMs);
      const counted = this.hits.get(key) ?? [];
      const mine = counted.indexOf(now);
      if (mine < 0 || spared.length >= rule.limit) return;
      this.hits.set(key, counted.toSpliced(mine, 1));
      this.hits.set(`spared ${key}`, [...spared, now]);
      delete req[TAKE_BACK];
    };
    if (this.hits.size > 10_000) this.sweep(now);
    return true;
  }

  private within(key: string, now: number, windowMs: number) {
    return (this.hits.get(key) ?? []).filter((t) => t > now - windowMs);
  }

  /** Forget addresses with nothing recent, so the map cannot grow without end. */
  private sweep(now: number) {
    for (const [key, times] of this.hits) {
      if (times.every((t) => t <= now - 60 * 60 * 1000)) this.hits.delete(key);
    }
  }
}

/** The caller's address: the first forwarded hop behind a proxy, else the socket's. */
export function clientIp(req: Req): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim();
  return first || req.ip || 'unknown';
}
