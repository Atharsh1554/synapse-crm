import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PageShell } from '../../components/PageShell';
import { useAuth } from '../../auth/AuthContext';
import { useOrg, type Role } from '../../organizations/OrgContext';
import { api, apiErrorMessage } from '../../services/api';

interface Member {
  uid: string;
  email: string;
  displayName: string | null;
  role: Role;
}

const RANK: Record<Role, number> = { owner: 4, admin: 3, manager: 2, employee: 1 };
const ALL: Role[] = ['admin', 'manager', 'employee'];

export function TeamPage() {
  const { active } = useOrg();
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('employee');
  const [error, setError] = useState<string | null>(null);

  const orgId = active?.organization.id;
  const myRole = active?.role ?? 'employee';
  // UI hints only; the backend enforces every rule.
  const assignable = ALL.filter((r) => RANK[r] < RANK[myRole]);
  const canManage = RANK[myRole] >= RANK.admin;

  const load = useCallback(async () => {
    if (!orgId) return;
    try {
      setMembers((await api.get<Member[]>(`/organizations/${orgId}/members`)).data);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }, [orgId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  function invite(e: FormEvent) {
    e.preventDefault();
    void act(async () => {
      await api.post(`/organizations/${orgId}/members`, { email, role });
      setEmail('');
    });
  }

  return (
    <PageShell title="Team Management" subtitle={`${active?.organization.name ?? ''} — you are ${myRole}`}>
      {error && <p role="alert" className="mb-4 text-sm text-red-400">{error}</p>}
      {canManage && (
        <form onSubmit={invite} className="mb-6 flex gap-2">
          <input className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" type="email" placeholder="Registered user's email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <select className="rounded-lg border border-slate-700 bg-slate-950 px-2 text-sm" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {assignable.map((r) => <option key={r}>{r}</option>)}
          </select>
          <button className="rounded-lg bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-500">Add</button>
        </form>
      )}
      <ul className="divide-y divide-slate-800">
        {members.map((m) => {
          const manageable = canManage && m.uid !== user?.uid && RANK[myRole] > RANK[m.role];
          return (
            <li key={m.uid} className="flex items-center justify-between py-3 text-sm">
              <div>
                <div className="font-medium text-white">{m.displayName ?? m.email}</div>
                <div className="text-slate-400">{m.email}</div>
              </div>
              <div className="flex items-center gap-2">
                {manageable ? (
                  <select
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                    value={m.role}
                    onChange={(e) => void act(() => api.patch(`/organizations/${orgId}/members/${m.uid}`, { role: e.target.value }))}
                  >
                    {[m.role, ...assignable.filter((r) => r !== m.role)].map((r) => <option key={r}>{r}</option>)}
                  </select>
                ) : (
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs uppercase text-slate-300">{m.role}</span>
                )}
                {(manageable || (m.uid === user?.uid && m.role !== 'owner')) && (
                  <button className="text-xs text-red-400 hover:text-red-300" onClick={() => void act(() => api.delete(`/organizations/${orgId}/members/${m.uid}`))}>
                    {m.uid === user?.uid ? 'Leave' : 'Remove'}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </PageShell>
  );
}
