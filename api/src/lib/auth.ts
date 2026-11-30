import type { HttpRequest } from '@azure/functions';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config } from './config.js';
import { HttpError } from './http.js';

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

/**
 * Validates a Microsoft Entra ID access token issued for this API:
 * signature (tenant JWKS), issuer, audience (our client id), scope and the Admin app role.
 */
export async function requireAdmin(req: HttpRequest): Promise<JWTPayload> {
  const header = req.headers.get('authorization') ?? '';
  if (!header.startsWith('Bearer ')) throw new HttpError(401, 'Sign in first.');

  jwks ??= createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${config.tenantId}/discovery/v2.0/keys`));

  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(header.slice(7), jwks, {
      issuer: `https://login.microsoftonline.com/${config.tenantId}/v2.0`,
      audience: config.clientId,
      clockTolerance: 60,
    }));
  } catch {
    throw new HttpError(401, 'Your session is invalid or has expired. Sign in again.');
  }

  const scopes = String(payload.scp ?? '').split(' ');
  const roles = Array.isArray(payload.roles) ? (payload.roles as string[]) : [];
  if (!scopes.includes('access_as_admin') || !roles.includes('Admin')) {
    throw new HttpError(403, 'This account is not allowed to manage the site.');
  }
  return payload;
}
