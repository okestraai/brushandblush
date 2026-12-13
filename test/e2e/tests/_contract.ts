/**
 * Values mirrored from @bb/contracts. The e2e package is outside the workspaces, so it can't import the
 * contracts directly without a build; keep these few constants in sync (a drift test lives in the vitest QA suite).
 */
export const AUTH_COOKIE_NAMES = ['bb_at', 'bb_rt'] as const;
