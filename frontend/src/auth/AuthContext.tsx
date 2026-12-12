import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { firebaseConfigured, getFirebaseAuth } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  configured: boolean;
  register(name: string, email: string, password: string): Promise<void>;
  login(email: string, password: string): Promise<void>;
  loginWithGoogle(): Promise<void>;
  logout(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  resendVerification(): Promise<void>;
  refreshUser(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(firebaseConfigured);

  useEffect(() => {
    if (!firebaseConfigured) return;
    // Firebase persists the session (IndexedDB) by default.
    return onAuthStateChanged(getFirebaseAuth(), (u) => {
      setUser(u);
      setLoading(false);
    });
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      configured: firebaseConfigured,
      async register(name, email, password) {
        const cred = await createUserWithEmailAndPassword(getFirebaseAuth(), email, password);
        await updateProfile(cred.user, { displayName: name });
        await sendEmailVerification(cred.user);
      },
      async login(email, password) {
        await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
      },
      async loginWithGoogle() {
        await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
      },
      logout: () => signOut(getFirebaseAuth()),
      resetPassword: (email) => sendPasswordResetEmail(getFirebaseAuth(), email),
      async resendVerification() {
        const u = getFirebaseAuth().currentUser;
        if (u) await sendEmailVerification(u);
      },
      async refreshUser() {
        const u = getFirebaseAuth().currentUser;
        if (u) {
          await u.reload();
          await u.getIdToken(true); // pick up email_verified claim
          setUser(Object.assign(Object.create(Object.getPrototypeOf(u)), u));
        }
      },
    }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
