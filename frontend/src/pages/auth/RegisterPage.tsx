import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { AuthCard, ConfigWarning, friendlyAuthError, inputCls, primaryBtn, secondaryBtn } from './AuthCard';

export function RegisterPage() {
  const { register, loginWithGoogle, configured } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<void>, to: string) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      navigate(to, { replace: true });
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    void run(() => register(name, email, password), '/verify-email');
  }

  return (
    <AuthCard title="Create your account" subtitle="You'll verify your email next">
      {!configured && <ConfigWarning />}
      <form onSubmit={onSubmit} className="space-y-4">
        <input className={inputCls} placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
        <input className={inputCls} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <input className={inputCls} type="password" placeholder="Password (min 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className={primaryBtn} disabled={busy || !configured}>Create account</button>
      </form>
      <button className={secondaryBtn} disabled={busy || !configured} onClick={() => void run(loginWithGoogle, '/')}>
        Sign up with Google
      </button>
      <p className="text-sm text-slate-400">
        Already have an account? <Link to="/login" className="text-indigo-400 hover:text-indigo-300">Sign in</Link>
      </p>
    </AuthCard>
  );
}
