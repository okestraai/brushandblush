import type { Page, Response } from '@playwright/test';

/**
 * Records every response (body + headers) and outbound request a page makes, and reports any that carry a
 * forbidden token (canary title/slug/ID, storage key). gate-integrity-plan §3.2.
 * Bodies are read for text-like content types only; images are checked by URL.
 */
export interface Leak {
  url: string;
  token: string;
  where: 'body' | 'header' | 'url' | 'request';
}

export class LeakScanner {
  private readonly tokens = new Set<string>();
  private readonly pending: Promise<void>[] = [];
  readonly leaks: Leak[] = [];
  readonly thirdPartyRequests: string[] = [];

  constructor(private readonly firstPartyHosts: string[]) {}

  forbid(...tokens: string[]): this {
    for (const t of tokens) if (t) this.tokens.add(t);
    return this;
  }

  attach(page: Page): this {
    page.on('request', (req) => {
      const url = req.url();
      const host = new URL(url).host;
      if (!this.firstPartyHosts.includes(host) && !url.startsWith('data:')) this.thirdPartyRequests.push(url);
      this.check(url, url, 'request');
    });
    page.on('response', (res) => this.pending.push(this.inspect(res)));
    return this;
  }

  /** Feed an API response read outside a page (APIRequestContext). */
  async inspectText(url: string, headers: Record<string, string>, body: string): Promise<void> {
    this.check(url, url, 'url');
    this.check(url, JSON.stringify(headers), 'header');
    this.check(url, body, 'body');
  }

  private async inspect(res: Response): Promise<void> {
    const url = res.url();
    this.check(url, url, 'url');
    const headers = await res.allHeaders().catch(() => ({}) as Record<string, string>);
    this.check(url, JSON.stringify(headers), 'header');
    const type = headers['content-type'] ?? '';
    if (/json|text|html|xml|javascript|svg/.test(type)) {
      const body = await res.text().catch(() => '');
      this.check(url, body, 'body');
    }
  }

  private check(url: string, haystack: string, where: Leak['where']): void {
    const lower = haystack.toLowerCase();
    for (const token of this.tokens) if (lower.includes(token.toLowerCase())) this.leaks.push({ url, token, where });
  }

  /** Wait for in-flight response inspections, then return what leaked. */
  async settle(): Promise<Leak[]> {
    await Promise.all(this.pending);
    return this.leaks;
  }
}
