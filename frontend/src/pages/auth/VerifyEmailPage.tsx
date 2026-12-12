import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { AuthCard, friendlyAuthError, primaryBtn, secondaryBtn } from './AuthCard';

export function VerifyEmailPage() {
  const { user, loading, resendVerification, refreshUser, logout } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.emailVerified) return <Navigate to="/" replace />;

  return (
    <AuthCard title="Verify your email" subtitle={`We sent a verification link to ${user.email}.`}>
      {message && <p className="text-sm text-emerald-400">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <button
        className={primaryBtn}
        onClick={async () => {
          setError(null);
          await refreshUser();
          navigate('/', { replace: true });
          setMessage('Still unverified? Open the link in your email, then try again.');
        }}
      >
        I've verified my email
      </button>
      <button
        className={secondaryBtn}
        onClick={() =>
          resendVerification().then(
            () => setMessage('Verification email sent.'),
            (e) => setError(friendlyAuthError(e)),
          )
        }
      >
        Resend email
      </button>
      <button className="text-sm text-slate-400 hover:text-white" onClick={() => void logout()}>
        Sign out
      </button>
    </AuthCard>
  );
}
