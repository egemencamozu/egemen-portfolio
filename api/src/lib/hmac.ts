import { createHmac, timingSafeEqual } from 'node:crypto';

/** Signature the Lambda sends: hex HMAC-SHA256 of `${timestamp}.${body}`. */
export const sign = (secret: string, timestamp: string, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

export function verify(secret: string, timestamp: string | null, body: string, signature: string | null, now = Date.now()): boolean {
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > 5 * 60_000) return false; // replay window
  const expected = Buffer.from(sign(secret, timestamp, body), 'hex');
  const given = Buffer.from(signature, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}
