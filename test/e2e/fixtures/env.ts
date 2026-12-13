/** Where the e2e suite points. Override with env vars when the stack runs elsewhere. */
export const E2E = {
  webUrl: process.env.E2E_WEB_URL ?? 'http://localhost:5180',
  apiUrl: process.env.E2E_API_URL ?? 'http://localhost:4100',
  adminUrl: process.env.E2E_ADMIN_URL ?? 'http://localhost:5181',
  /** The compose dev database (host port). E2E-created rows carry the run ID and are removed in teardown. */
  databaseUrl: process.env.E2E_DATABASE_URL ?? 'postgresql://bb:bb_dev_password@localhost:5544/brushblush?schema=public',
} as const;
