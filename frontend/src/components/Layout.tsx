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
  LogOut,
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
      <div className="flex items-center justify-between px-2 py-2.5 mb-5">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-3 text-left group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-cyan-500 text-white shadow-md shadow-indigo-500/25 group-hover:scale-105 transition-transform">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">Synapse</div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">AI Chief of Staff</div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="md:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-500/40 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
          >
            {organizations.map((o) => (
              <option key={o.organization.id} value={o.organization.id}>
                {o.organization.name} ({o.role})
              </option>
            ))}
          </select>
        </div>
      )}

      <nav className="space-y-5 flex-1 overflow-y-auto pr-1">
        {NAV_GROUPS.map(({ group, items }) => (
          <div key={group}>
            <div className="px-3 mb-1.5 text-[10px] font-bold tracking-widest text-slate-400 dark:text-slate-500">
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
                    className={`w-full flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all ${
                      active
                        ? 'bg-gradient-to-r from-violet-600/12 to-indigo-500/10 text-violet-700 border border-violet-500/25 shadow-xs dark:from-violet-500/20 dark:to-cyan-500/10 dark:text-white dark:border-violet-500/30'
                        : 'text-slate-600 border border-transparent hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                    }`}
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-violet-600 dark:text-violet-400' : ''}`} />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200/80 dark:border-slate-800/80 pt-3 mt-3 text-xs text-slate-500 dark:text-slate-400 space-y-2.5">
        <button
          type="button"
          onClick={toggleTheme}
          className="w-full flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800/80 transition"
        >
          <span>{theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
          {theme === 'dark' ? <Moon className="h-3.5 w-3.5 text-violet-400" /> : <Sun className="h-3.5 w-3.5 text-amber-500" />}
        </button>

        <div className="rounded-xl border border-slate-200/70 bg-slate-50/60 p-2.5 dark:border-slate-800/70 dark:bg-slate-950/50">
          <div className="truncate font-semibold text-slate-800 dark:text-slate-200">{orgName || 'Workspace'}</div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{userEmail}</div>
          <button
            type="button"
            onClick={onLogout}
            className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition"
          >
            <LogOut className="h-3 w-3" />
            Sign out
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-[#07090f] dark:text-slate-100">
      {/* Subtle ambient top glow in dark mode */}
      <div className="pointer-events-none fixed inset-x-0 top-0 h-64 bg-gradient-to-b from-violet-600/8 via-cyan-500/4 to-transparent dark:from-violet-600/12 dark:via-indigo-500/5 dark:to-transparent" />

      {/* Mobile Header */}
      <div className="fixed top-0 left-0 right-0 z-30 flex items-center justify-between border-b border-slate-200/80 bg-white/90 backdrop-blur-md px-4 py-2.5 md:hidden dark:border-slate-800/80 dark:bg-slate-950/90">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation"
          className="rounded-lg p-1 text-slate-700 dark:text-slate-200"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-violet-600 to-cyan-500 text-white">
            <Bot className="h-3.5 w-3.5" />
          </div>
          <span className="text-sm font-bold tracking-tight">SYNAPSE</span>
        </div>
        <button type="button" onClick={toggleTheme} aria-label="Toggle theme" className="rounded-lg p-1 text-slate-600 dark:text-slate-300">
          {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 bg-white dark:bg-[#0b0e17] p-4 flex flex-col border-r border-slate-200 dark:border-slate-800">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 border-r border-slate-200/80 bg-white/80 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0b0e17]/90 p-4 flex-col relative z-10">
        {sidebarContent}
      </aside>

      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        {/* Desktop Top Utility Bar */}
        <header className="hidden md:flex items-center justify-between border-b border-slate-200/70 bg-white/60 backdrop-blur-md px-8 py-3 dark:border-slate-800/70 dark:bg-[#07090f]/70">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="font-medium text-slate-700 dark:text-slate-300">{orgName || 'Synapse Workspace'}</span>
            <span>•</span>
            <span>Live CRM & AI Operations</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('ai')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-500/20 dark:text-violet-300 transition"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask AI Chief of Staff
            </button>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label="Notifications"
              className="rounded-xl border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 transition"
            >
              <Bell className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 pt-16 md:p-8 md:pt-6 overflow-y-auto">{children}</main>
      </div>
      {chatbot}
    </div>
  );
}
