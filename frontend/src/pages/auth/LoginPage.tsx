import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { AuthCard, ConfigWarning, friendlyAuthError, inputCls, primaryBtn, secondaryBtn } from './AuthCard';

export function LoginPage() {
  const { user, login, loginWithGoogle, configured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: { pathname: string } } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={location.state?.from?.pathname ?? '/'} replace />;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      navigate(location.state?.from?.pathname ?? '/', { replace: true });
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void run(() => login(email, password));
  }

  return (
    <AuthCard title="Sign in" subtitle="Your AI Chief of Staff">
      {!configured && <ConfigWarning />}
      <form onSubmit={onSubmit} className="space-y-4">
        <input className={inputCls} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        <input className={inputCls} type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className={primaryBtn} disabled={busy || !configured}>Sign in</button>
      </form>
      <button className={secondaryBtn} disabled={busy || !configured} onClick={() => void run(loginWithGoogle)}>
        Continue with Google
      </button>
      <div className="flex justify-between text-sm text-slate-400">
        <Link to="/forgot-password" className="hover:text-white">Forgot password?</Link>
        <Link to="/register" className="hover:text-white">Create account</Link>
      </div>
    </AuthCard>
  );
}
