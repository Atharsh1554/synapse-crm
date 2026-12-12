import { useState, type FormEvent } from 'react';
import { api, apiErrorMessage } from '../../services/api';
import { useOrg } from '../../organizations/OrgContext';
import { useAuth } from '../../auth/AuthContext';
import { AuthCard, inputCls, primaryBtn, secondaryBtn } from '../auth/AuthCard';

export function OnboardingPage() {
  const { reload, setActiveId } = useOrg();
  const { logout } = useAuth();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ organization: { id: string } }>('/organizations', { name });
      setActiveId(res.data.organization.id);
      await reload();
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Create your organization" subtitle="You'll be the Owner. Invite your team afterwards.">
      <form onSubmit={onSubmit} className="space-y-4">
        <input className={inputCls} placeholder="Organization name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} />
        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
        <button className={primaryBtn} disabled={busy}>Create organization</button>
      </form>
      <button className={secondaryBtn} onClick={() => void logout()}>Sign out</button>
    </AuthCard>
  );
}
