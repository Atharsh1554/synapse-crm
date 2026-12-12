import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  Calendar,
  CheckSquare,
  FileText,
  LayoutDashboard,
  Link2,
  Mail,
  Menu,
  Moon,
  Sparkles,
  Sun,
  Target,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import type { OrgSummary } from '../organizations/OrgContext';
import { useTheme } from '../theme/ThemeContext';

export type PageKey =
  | 'dashboard'
  | 'customers'
  | 'leads'
  | 'emails'
  | 'invoices'
  | 'meetings'
  | 'tasks'
  | 'notifications'
  | 'ai'
  | 'automation'
  | 'analytics'
  | 'integrations'
  | 'team';

const NAV_GROUPS: {
  group: string;
  items: { key: PageKey; label: string; icon: typeof LayoutDashboard }[];
}[] = [
  {
    group: 'WORKSPACE',
    items: [
      { key: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { key: 'customers', label: 'Customers', icon: Users },
      { key: 'leads', label: 'Leads', icon: Target },
      { key: 'emails', label: 'Emails', icon: Mail },
      { key: 'invoices', label: 'Invoices', icon: FileText },
      { key: 'meetings', label: 'Meetings', icon: Calendar },
      { key: 'tasks', label: 'Tasks', icon: CheckSquare },
      { key: 'notifications', label: 'Notifications', icon: Bell },
    ],
  },
  {
    group: 'INTELLIGENCE',
    items: [
      { key: 'ai', label: 'AI Chief of Staff', icon: Sparkles },
      { key: 'automation', label: 'Automation Centre', icon: Workflow },
      { key: 'analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    group: 'SETTINGS',
    items: [
      { key: 'integrations', label: 'Integrations', icon: Link2 },
      { key: 'team', label: 'Team Management', icon: Users },
    ],
  },
];

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  children: ReactNode;
  chatbot: ReactNode;
  organizations?: OrgSummary[];
  activeOrgId?: string;
  onSelectOrg?: (orgId: string) => void;
  orgName?: string;
  userEmail?: string | null;
  onLogout?: () => void;
}

export function Layout({
  activePage,
  onNavigate,
  children,
  chatbot,
  organizations = [],
  activeOrgId,
  onSelectOrg,
  orgName,
  userEmail,
  onLogout,
}: LayoutProps) {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between px-2 py-3 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="font-semibold tracking-tight text-slate-900 dark:text-white">Synapse</div>
            <div className="text-xs text-slate-500 dark:text-slate-400">AI Chief of Staff</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="md:hidden text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {organizations.length > 1 && onSelectOrg && (
        <div className="mb-4 px-1">
          <select
            aria-label="Active organization"
            value={activeOrgId}
            onChange={(e) => onSelectOrg(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {organizations.map((o) => (
              <option key={o.organization.id} value={o.organization.id}>
                {o.organization.name} ({o.role})
              </option>
            ))}
          </select>
        </div>
      )}

      <nav className="space-y-5 flex-1 overflow-y-auto">
        {NAV_GROUPS.map(({ group, items }) => (
          <div key={group}>
            <div className="px-3 mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 dark:text-slate-500">
              {group}
            </div>
            <div className="space-y-0.5">
              {items.map(({ key, label, icon: Icon }) => {
                const active = activePage === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      onNavigate(key);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 dark:border-slate-800 pt-3 mt-3 text-xs text-slate-500 dark:text-slate-400 space-y-2">
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <span>{theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
          {theme === 'dark' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
        </button>
        <div>
          <div className="truncate font-medium text-slate-700 dark:text-slate-300">{orgName}</div>
          <div className="truncate">{userEmail}</div>
          <button
            type="button"
            onClick={onLogout}
            className="mt-1.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            Sign out
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Mobile Header */}
      <div className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 md:hidden dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation"
          className="text-slate-700 dark:text-slate-200"
        >
          <Menu className="h-5 w-5" />
        </button>
        <span className="text-sm font-semibold">SYNAPSE</span>
        <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className="text-slate-600 dark:text-slate-300">
          {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 bg-white dark:bg-slate-900 p-4 flex flex-col border-r border-slate-200 dark:border-slate-800">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60 p-4 flex-col">
        {sidebarContent}
      </aside>

      <main className="flex-1 p-4 pt-16 md:p-8 md:pt-8 overflow-y-auto">{children}</main>
      {chatbot}
    </div>
  );
}
