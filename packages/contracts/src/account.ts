import { z } from 'zod';

/**
 * ACC-4 account deletion (platform-engineer, M1-F02/F03). `POST /api/account/delete` (signed in, customers only).
 * The customer confirms explicitly; the API ends every session and clears the cookies.
 * 409 `open_orders` while an order is still being made or shipped (EC-ACC-01: deletion waits for delivery).
 * 403 `staff_account` for staff (the store owner disables staff accounts instead).
 */
export const AccountDeleteRequest = z.object({ confirm: z.literal(true) });
export type AccountDeleteRequest = z.infer<typeof AccountDeleteRequest>;

export const AccountDeleteResponse = z.object({ status: z.literal('deleted') });
export type AccountDeleteResponse = z.infer<typeof AccountDeleteResponse>;

export const ACCOUNT_ROUTES = { delete: '/api/account/delete' } as const;
