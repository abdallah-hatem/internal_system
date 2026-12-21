import { orderHtml, orderText, type Receipt } from './order-html';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * The buyer's email (BUSINESS_LOGIC §24, plan §5a): Resend's HTTP API, called
 * with fetch — no SDK, one endpoint.
 *
 * On only when both `SHOP_EMAIL_API_KEY` and `SHOP_EMAIL_FROM` are set (the
 * sender needs a verified domain, which comes with the shop's domain). Without
 * them every send is skipped and logged, and the action reports
 * `emailSent: false` — the office still has the WhatsApp text.
 *
 * Never throws: an email that fails must never fail the order, the payment or
 * the status change that raised it. Bounded at 5 s for the same reason.
 */
export const RESEND_URL = 'https://api.resend.com/emails';

@Injectable()
export class ShopEmailService {
  private readonly log = new Logger(ShopEmailService.name);

  constructor(private config: ConfigService) {}

  get enabled(): boolean {
    return Boolean(this.apiKey && this.from);
  }

  private get apiKey(): string | undefined {
    return this.config.get<string>('SHOP_EMAIL_API_KEY')?.trim() || undefined;
  }

  private get from(): string | undefined {
    return this.config.get<string>('SHOP_EMAIL_FROM')?.trim() || undefined;
  }

  async send(
    to: string | null,
    subject: string,
    text: string,
    receipt?: Receipt,
  ) {
    if (!to) return false;
    if (!this.enabled) {
      this.log.log(`shop email skipped (not configured): "${subject}"`);
      return false;
    }
    try {
      const site = this.config.get<string>('STORE_ORIGIN');
      const res = await fetch(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: this.from,
          to: [to],
          subject,
          text: receipt ? orderText(receipt, text, site) : text,
          html: receipt ? orderHtml(receipt, text, site) : undefined,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        this.log.warn(`shop email "${subject}" refused: HTTP ${res.status}`);
        return false;
      }
      return true;
    } catch (err) {
      this.log.warn(
        `shop email "${subject}" failed: ${(err as Error).message}`,
      );
      return false;
    }
  }
}
