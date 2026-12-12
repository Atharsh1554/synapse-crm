import { useState } from 'react';
import { Layout, type PageKey } from './components/Layout';
import { AgentChatbot } from './chatbot/AgentChatbot';
import { SynapseChatProvider } from './chatbot/SynapseChatContext';
import { useAuth } from './auth/AuthContext';
import { useOrg } from './organizations/OrgContext';
import { OnboardingPage } from './pages/onboarding/OnboardingPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { CustomersPage } from './pages/customers/CustomersPage';
import { LeadsPage } from './pages/leads/LeadsPage';
import { EmailsPage } from './pages/emails/EmailsPage';
import { InvoicesPage } from './pages/invoices/InvoicesPage';
import { MeetingsPage } from './pages/meetings/MeetingsPage';
import { TasksPage } from './pages/tasks/TasksPage';
import { NotificationsPage } from './pages/notifications/NotificationsPage';
import { AiChiefOfStaffPage } from './pages/ai/AiChiefOfStaffPage';
import { AnalyticsPage } from './pages/analytics/AnalyticsPage';
import { AutomationPage } from './pages/automation/AutomationPage';
import { IntegrationsPage } from './pages/settings/IntegrationsPage';
import { TeamPage } from './pages/team/TeamPage';

export function App() {
  const { user, logout } = useAuth();
  const { loading, organizations, active, setActiveId } = useOrg();
  const [activePage, setActivePage] = useState<PageKey>('dashboard');

  if (loading) return <div className="p-8 text-slate-500 dark:text-slate-400">Loading workspace…</div>;
  if (!active) return <OnboardingPage />;

  function renderPage() {
    switch (activePage) {
      case 'dashboard':
        return <DashboardPage />;
      case 'customers':
        return <CustomersPage />;
      case 'leads':
        return <LeadsPage />;
      case 'emails':
        return <EmailsPage />;
      case 'invoices':
        return <InvoicesPage />;
      case 'meetings':
        return <MeetingsPage />;
      case 'tasks':
        return <TasksPage />;
      case 'notifications':
        return <NotificationsPage />;
      case 'ai':
        return <AiChiefOfStaffPage onOpenApprovals={() => setActivePage('automation')} />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'automation':
        return <AutomationPage />;
      case 'integrations':
        return <IntegrationsPage />;
      case 'team':
        return <TeamPage />;
    }
  }

  return (
    <SynapseChatProvider>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        organizations={organizations}
        activeOrgId={active.organization.id}
        onSelectOrg={setActiveId}
        orgName={active.organization.name}
        userEmail={user?.email}
        onLogout={() => void logout()}
        chatbot={
          <AgentChatbot
            hidden={activePage === 'ai'}
            onOpenFullWorkspace={() => setActivePage('ai')}
            onOpenApprovals={() => setActivePage('automation')}
          />
        }
      >
        {renderPage()}
      </Layout>
    </SynapseChatProvider>
  );
}
