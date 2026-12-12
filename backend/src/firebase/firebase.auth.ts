import type { TokenVerifier, VerifiedUser } from '../auth/auth.middleware.js';
import type { UserDirectory } from '../organizations/organization.types.js';
import { adminAuth } from './admin.js';

export class FirebaseTokenVerifier implements TokenVerifier {
  async verify(idToken: string): Promise<VerifiedUser> {
    // checkRevoked=true: rejects tokens of disabled/revoked users.
    const decoded = await adminAuth().verifyIdToken(idToken, true);
    if (!decoded.email) throw new Error('Token has no email');
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified === true,
      displayName: typeof decoded.name === 'string' ? decoded.name : null,
    };
  }
}

export class FirebaseUserDirectory implements UserDirectory {
  async findByEmail(email: string) {
    try {
      const u = await adminAuth().getUserByEmail(email);
      return { uid: u.uid, email: u.email ?? email, displayName: u.displayName ?? null, emailVerified: u.emailVerified };
    } catch (e) {
      if ((e as { code?: string }).code === 'auth/user-not-found') return null;
      throw e;
    }
  }
}
