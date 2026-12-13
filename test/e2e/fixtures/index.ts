import { test as base, expect } from '@playwright/test';
import { createStaff, signUpCustomer, signInContext, type Account, type StaffRole } from './accounts';
import { createCanaries, type Canaries } from './canaries';
import { E2E } from './env';
import { LeakScanner } from './leak-scanner';

/**
 * Shared fixtures for every lane's flows (test-strategy §3):
 *  - `customerA` / `customerB`: real customers via the sign-up API (cookies captured), per test.
 *  - `signedInAs(account)`: put an account's session into the page's browser context.
 *  - `staff(role)`: staff account with TOTP enrolled through the API (per test).
 *  - `canaries`: draft / in-review / approved / scheduled / retired designs + customer A's custom design,
 *     each carrying a QACANARY token (per test; cleaned in global teardown).
 *  - `scanner`: LeakScanner attached to `page`; the test fails at the end if any forbidden token leaked.
 */
interface Fixtures {
  customerA: Account;
  customerB: Account;
  staff: (role: StaffRole) => Promise<Account & { totpSecret: string }>;
  signedInAs: (account: Account) => Promise<void>;
  canaries: Canaries;
  scanner: LeakScanner;
}

const firstParty = [E2E.webUrl, E2E.apiUrl, E2E.adminUrl, 'http://localhost:10010'].map((u) => new URL(u).host);

export const test = base.extend<Fixtures>({
  customerA: async ({ request }, use) => use(await signUpCustomer(request, 'cust-a')),
  customerB: async ({ request }, use) => use(await signUpCustomer(request, 'cust-b')),
  staff: async ({ playwright }, use) => {
    const ctx = await playwright.request.newContext();
    await use((role) => createStaff(ctx, role));
    await ctx.dispose();
  },
  signedInAs: async ({ context }, use) => use((account) => signInContext(context, account)),
  canaries: async ({ customerA }, use) => use(await createCanaries(customerA.id)),
  scanner: async ({ page }, use) => {
    const scanner = new LeakScanner(firstParty).attach(page);
    await use(scanner);
    const leaks = await scanner.settle();
    expect(leaks, `forbidden tokens leaked:\n${leaks.map((l) => `${l.where} ${l.url} (${l.token})`).join('\n')}`).toEqual([]);
  },
});

export { expect };
export { E2E };
