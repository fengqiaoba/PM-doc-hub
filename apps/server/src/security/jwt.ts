import { SignJWT, jwtVerify } from 'jose';

export const SESSION_COOKIE_NAME = 'pmh_session';
export const SHARE_COOKIE_PREFIX = 'pmh_share_';
export const DOC_SHARE_COOKIE_PREFIX = 'pmh_doc_share_';

export interface SessionJwtPayload {
  sub: string;
  username: string;
  role: string;
}

export interface ShareUnlockPayload {
  projectId: string;
  shareVersion: number;
}

export interface DocShareUnlockPayload {
  documentId: string;
  shareVersion: number;
}

export interface CaptchaTokenPayload {
  digest: string;
}

export type PrototypeGrantPayload =
  | {
      kind: 'project';
      projectId: string;
      userId: string | null;
    }
  | {
      kind: 'revision';
      projectId: string;
      revisionId: string;
      userId: string | null;
    }
  | {
      kind: 'share';
      projectId: string;
      shareCode: string;
      shareVersion: number;
    };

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

export async function signDocShareUnlockToken(
  payload: DocShareUnlockPayload,
  secret: string,
): Promise<string> {
  return new SignJWT({ documentId: payload.documentId, shareVersion: payload.shareVersion })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(secretKey(secret));
}

export async function verifyDocShareUnlockToken(
  token: string,
  secret: string,
): Promise<DocShareUnlockPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret));
    if (typeof payload.documentId !== 'string' || typeof payload.shareVersion !== 'number') {
      return null;
    }
    return {
      documentId: payload.documentId,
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

export async function signPrototypeGrantToken(
  payload: PrototypeGrantPayload,
  secret: string,
  expiresIn = '2h',
): Promise<string> {
  return new SignJWT({
    purpose: 'prototype_grant',
    ...payload,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey(secret));
}

export async function verifyPrototypeGrantToken(
  token: string,
  secret: string,
): Promise<PrototypeGrantPayload | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret));
    if (payload.purpose !== 'prototype_grant') return null;
    if (typeof payload.projectId !== 'string') return null;

    if (payload.kind === 'project') {
      const userId = typeof payload.userId === 'string' ? payload.userId : null;
      return { kind: 'project', projectId: payload.projectId, userId };
    }
    if (payload.kind === 'revision') {
      if (typeof payload.revisionId !== 'string') return null;
      const userId = typeof payload.userId === 'string' ? payload.userId : null;
      return {
        kind: 'revision',
        projectId: payload.projectId,
        revisionId: payload.revisionId,
        userId,
      };
    }
    if (payload.kind === 'share') {
      if (typeof payload.shareCode !== 'string' || typeof payload.shareVersion !== 'number') {
        return null;
      }
      return {
        kind: 'share',
        projectId: payload.projectId,
        shareCode: payload.shareCode,
        shareVersion: payload.shareVersion,
      };
    }
    return null;
  } catch {
    return null;
  }
}
