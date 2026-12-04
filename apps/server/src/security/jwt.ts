import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE_NAME = 'pmh_session';
export const SHARE_COOKIE_PREFIX = 'pmh_share_';

export interface SessionJwtPayload {
  sub: string;
  username: string;
  role: string;
}

export interface ShareUnlockPayload {
  projectId: string;
  shareVersion: number;
}

export interface CaptchaTokenPayload {
  digest: string;
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(
  payload: SessionJwtPayload,
  secret: string,
  expiresIn = '7d',
): Promise<string> {
  return new SignJWT({ username: payload.username, role: payload.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey(secret));
}

export async function verifySessionToken(
  token: string,
  secret: string,
): Promise<SessionJwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret));
    if (!payload.sub || typeof payload.username !== 'string' || typeof payload.role !== 'string') {
      return null;
    }
    return {
      sub: payload.sub,
      username: payload.username,
      role: payload.role,
    };
  } catch {
    return null;
  }
}

export async function signShareUnlockToken(
  payload: ShareUnlockPayload,
  secret: string,
): Promise<string> {
  return new SignJWT({ projectId: payload.projectId, shareVersion: payload.shareVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(secretKey(secret));
}

export async function verifyShareUnlockToken(
  token: string,
  secret: string,
): Promise<ShareUnlockPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret));
    if (typeof payload.projectId !== 'string' || typeof payload.shareVersion !== 'number') {
      return null;
    }
    return {
      projectId: payload.projectId,
      shareVersion: payload.shareVersion,
    };
  } catch {
    return null;
  }
}

export async function signCaptchaToken(digest: string, secret: string): Promise<string> {
  return new SignJWT({ digest })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(secretKey(secret));
}

export async function verifyCaptchaToken(
  token: string,
  secret: string,
): Promise<CaptchaTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret));
    if (typeof payload.digest !== 'string') return null;
    return { digest: payload.digest };
  } catch {
    return null;
  }
}
