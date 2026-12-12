import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../services/api';
import { useAuth } from '../auth/AuthContext';

export type Role = 'owner' | 'admin' | 'manager' | 'employee';
export interface OrgSummary {
  organization: { id: string; name: string };
  role: Role;
}

interface OrgContextValue {
  loading: boolean;
  organizations: OrgSummary[];
  active: OrgSummary | null;
  setActiveId(id: string): void;
  reload(): Promise<void>;
}

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [organizations, setOrganizations] = useState<OrgSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(localStorage.getItem('synapse.activeOrg'));
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!user) return;
    const res = await api.get<{ organizations: OrgSummary[] }>('/me');
    setOrganizations(res.data.organizations);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    reload().catch(() => setLoading(false));
  }, [reload]);

  const value = useMemo<OrgContextValue>(() => {
    const active = organizations.find((o) => o.organization.id === activeId) ?? organizations[0] ?? null;
    return {
      loading,
      organizations,
      active,
      setActiveId(id) {
        localStorage.setItem('synapse.activeOrg', id);
        setActiveId(id);
      },
      reload,
    };
  }, [organizations, activeId, loading, reload]);

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const ctx = useContext(OrgContext);
  if (!ctx) throw new Error('useOrg must be used inside OrgProvider');
  return ctx;
}
