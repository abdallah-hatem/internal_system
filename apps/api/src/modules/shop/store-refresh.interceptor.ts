import { createHmac } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Observable, tap } from 'rxjs';

import { storeOrigin } from './order-html';

/** Saves that come together (a page of edits, an import) are one message. */
const WAIT_MS = 300;

/** What changes nothing a shopper sees: signing in, alerts, and all a visitor sends except an order. */
const QUIET =
  /^\/oauth\/|^\/api\/v1\/(auth|notifications|portal\/notifications)(\/|$)|^\/api\/v1\/public\/(?!shop\/orders$)/;

/**
 * Whatever is saved here shows in the store at once (§24, owner 2026-12-31).
 *
 * The store keeps its home page ready made, so an offer saved in the office
 * could take minutes to reach it. Asked for by everything that saves, not by a
 * list of the screens that touch the store: a sale moves stock too, and the
 * next feature would be left off the list.
 */
@Injectable()
export class StoreRefreshInterceptor implements NestInterceptor {
  private readonly logger = new Logger(StoreRefreshInterceptor.name);
  private waiting = false;

  constructor(private readonly config: ConfigService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const { method, url } = ctx
      .switchToHttp()
      .getRequest<{ method: string; url: string }>();
    if (
      ['GET', 'HEAD', 'OPTIONS'].includes(method) ||
      QUIET.test(url.split('?')[0])
    ) {
      return next.handle();
    }
    return next.handle().pipe(tap({ complete: () => this.soon() }));
  }

  private soon() {
    const origin = storeOrigin(this.config.get<string>('STORE_ORIGIN'));
    const secret = this.config.get<string>('SHOP_TICKET_SECRET');
    if (this.waiting || !origin || !secret || secret.length < 32) return;
    this.waiting = true;
    setTimeout(() => {
      this.waiting = false;
      void this.tell(origin, secret);
    }, WAIT_MS).unref();
  }

  /** Never fails a save: the store's own timer brings the page right a little later. */
  private async tell(origin: string, secret: string) {
    const at = Math.floor(Date.now() / 1000);
    const proof = createHmac('sha256', secret)
      .update(`refresh|${at}`)
      .digest('hex');
    try {
      const answer = await fetch(`${origin}/api/refresh`, {
        method: 'POST',
        headers: {
          'x-sf-refresh': `${at}.${proof}`,
          'user-agent': 'sf-office',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!answer.ok) throw new Error(`it answered ${answer.status}`);
    } catch (err) {
      this.logger.warn(
        `The store was not told of a change: ${(err as Error).message}`,
      );
    }
  }
}
