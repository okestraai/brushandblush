import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * Guest order access (ACC-3): `/order/:number?t=<token>` where the token is an HMAC of the order id. Nothing to
 * store or leak from the DB; compared in constant time. Download links use a separate signed token (downloads/).
 */
export function orderViewToken(secret: string, orderId: string): string {
  return createHmac('sha256', `${secret}:order-view`).update(orderId).digest('base64url').slice(0, 32);
}

export function verifyOrderViewToken(secret: string, orderId: string, token: string | undefined | null): boolean {
  if (!token) return false;
  const expected = Buffer.from(orderViewToken(secret, orderId));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newOrderNumber(): string {
  let s = 'BB-';
  for (let i = 0; i < 7; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}
