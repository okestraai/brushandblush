import type { Request } from 'express';
import type { UserRole } from '@bb/contracts';

/** What a verified access cookie tells us. Anything that can change mid-session is read fresh from the DB. */
export interface AuthContext {
  userId: string;
  role: UserRole;
  /** Staff: TOTP passed in this session (ADM-11). Always false for customers. */
  mfa: boolean;
}

export interface AuthedRequest extends Request {
  auth?: AuthContext;
}
