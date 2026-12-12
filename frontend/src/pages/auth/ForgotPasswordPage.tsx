import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { AuthCard, ConfigWarning, friendlyAuthError, inputCls, primaryBtn } from './AuthCard';

export function ForgotPasswordPage() {
  const { resetPassword, configured } = useAuth();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await resetPassword(email);
    } catch (err) {
      const code = (err as { code?: string }).code;
      // Don't reveal whether an account exists.
      if (code !== 'auth/user-not-found') return setError(friendlyAuthError(err));
    }
    setMessage('If an account exists for that email, a reset link has been sent.');
  }

  return (
    <AuthCard title="Reset password">
      {!configured && <ConfigWarning />}
      <form onSubmit={onSubmit} className="space-y-4">
        <input className={inputCls} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        {message && <p className="text-sm text-emerald-400">{message}</p>}
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className={primaryBtn} disabled={!configured}>Send reset link</button>
      </form>
      <Link to="/login" className="text-sm text-slate-400 hover:text-white">Back to sign in</Link>
    </AuthCard>
  );
}
