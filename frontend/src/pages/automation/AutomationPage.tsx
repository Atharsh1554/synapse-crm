import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Activity, CheckCircle2, Clock, ShieldCheck, Sliders, XCircle } from 'lucide-react';
import { PageShell } from '../../components/PageShell';
import { useOrg } from '../../organizations/OrgContext';
import { apiErrorMessage } from '../../services/api';
import {
  automationApi,
  type AgentActionRecord,
  type AgentRunRecord,
  type AgentStatusEntry,
  type ApprovalRecord,
  type AutomationRuleRecord,
} from '../../services/automation';

type TabKey = 'approvals' | 'runs' | 'agents' | 'rules';

export function AutomationPage() {
  const { active } = useOrg();
  const role = active?.role ?? 'employee';
  const canView = role === 'owner' || role === 'admin' || role === 'manager';
  const canManageRules = role === 'owner' || role === 'admin';

  const [tab, setTab] = useState<TabKey>('approvals');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Approvals state
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [approvalsCursor, setApprovalsCursor] = useState<string | null>(null);
  const [approvalStatus, setApprovalStatus] = useState('PENDING');
  const [approvalSearch, setApprovalSearch] = useState('');
  const [selectedApproval, setSelectedApproval] = useState<ApprovalRecord | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<'approve' | 'reject' | null>(null);
  const [loadingApprovals, setLoadingApprovals] = useState(false);

  // Runs state
  const [runs, setRuns] = useState<AgentRunRecord[]>([]);
  const [runsCursor, setRunsCursor] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<{ run: AgentRunRecord; actions: AgentActionRecord[] } | null>(null);
  const [loadingRuns, setLoadingRuns] = useState(false);

  // Agent Status state
  const [agentStatuses, setAgentStatuses] = useState<AgentStatusEntry[]>([]);
  const [providers, setProviders] = useState<string[]>([]);

  // Rules state
  const [rules, setRules] = useState<AutomationRuleRecord[]>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleDesc, setRuleDesc] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState('invoice_overdue');
  const [ruleAction, setRuleAction] = useState('draft_payment_reminder');

  const loadApprovals = useCallback(
    async (cursor?: string) => {
      if (!canView) return;
      setLoadingApprovals(true);
      setError(null);
      try {
        const page = await automationApi.approvals.list({
          status: approvalStatus || undefined,
          cursor,
          limit: 20,
        });
        setApprovals((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setApprovalsCursor(page.nextCursor);
      } catch (e) {
        setError(apiErrorMessage(e));
      } finally {
        setLoadingApprovals(false);
      }
    },
    [canView, approvalStatus],
  );

  const loadRuns = useCallback(
    async (cursor?: string) => {
      if (!canView) return;
      setLoadingRuns(true);
      setError(null);
      try {
        const page = await automationApi.runs.list({ cursor, limit: 20 });
        setRuns((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setRunsCursor(page.nextCursor);
      } catch (e) {
        setError(apiErrorMessage(e));
      } finally {
        setLoadingRuns(false);
      }
    },
    [canView],
  );

  const loadAgentStatus = useCallback(async () => {
    if (!canView) return;
    try {
      const res = await automationApi.status.get();
      setAgentStatuses(res.agents);
      setProviders(res.aiProvidersConfigured);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }, [canView]);

  const loadRules = useCallback(async () => {
    if (!canView) return;
    try {
      const page = await automationApi.rules.list({ limit: 50 });
      setRules(page.items);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }, [canView]);

  useEffect(() => {
    setSelectedApproval(null);
    setConfirmDecision(null);
    setSelectedRun(null);
    if (!canView) return;
    if (tab === 'approvals') void loadApprovals();
    if (tab === 'runs') void loadRuns();
    if (tab === 'agents') void loadAgentStatus();
    if (tab === 'rules') void loadRules();
  }, [tab, canView, active?.organization.id, loadApprovals, loadRuns, loadAgentStatus, loadRules]);

  async function executeDecision() {
    if (!selectedApproval || !confirmDecision) return;
    setError(null);
    setNotice(null);
    try {
      const updated =
        confirmDecision === 'approve'
          ? await automationApi.approvals.approve(selectedApproval.id)
          : await automationApi.approvals.reject(selectedApproval.id);
      setSelectedApproval(updated);
      setConfirmDecision(null);
      setNotice(
        confirmDecision === 'approve'
          ? 'Approval executed and recorded.'
          : 'Approval request rejected.',
      );
      await loadApprovals();
    } catch (e) {
      setError(apiErrorMessage(e));
      setConfirmDecision(null);
    }
  }

  async function inspectRun(runId: string) {
    setError(null);
    try {
      const detail = await automationApi.runs.getWithActions(runId);
      setSelectedRun(detail);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onCreateRule(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await automationApi.rules.create({
        name: ruleName,
        description: ruleDesc,
        triggerType: ruleTrigger,
        actionType: ruleAction,
        enabled: false,
        requiresApproval: true,
      });
      setRuleName('');
      setRuleDesc('');
      setNotice('Automation rule created (disabled by default; requires human approval).');
      await loadRules();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onToggleRule(rule: AutomationRuleRecord) {
    try {
      await automationApi.rules.update(rule.id, { enabled: !rule.enabled });
      await loadRules();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  async function onDeleteRule(id: string) {
    try {
      await automationApi.rules.remove(id);
      setNotice('Rule deleted.');
      await loadRules();
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }

  if (!canView) {
    return (
      <PageShell title="Automation & Approval Centre" subtitle="Human-in-the-loop governance and AI monitoring">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manager, Admin, or Owner role is required to access the Automation Centre.
        </p>
      </PageShell>
    );
  }

  const filteredApprovals = approvals.filter((a) => {
    if (!approvalSearch.trim()) return true;
    const q = approvalSearch.toLowerCase();
    return (
      a.agentName.toLowerCase().includes(q) ||
      a.actionType.toLowerCase().includes(q) ||
      a.reason.toLowerCase().includes(q)
    );
  });

  return (
    <PageShell
      title="Automation & Approval Centre"
      subtitle="Review proposed AI actions, inspect execution runs, monitor agents, and manage automation rules"
    >
      {/* Tabs */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        {[
          { key: 'approvals' as const, label: 'Approval Queue', icon: ShieldCheck },
          { key: 'runs' as const, label: 'Execution History', icon: Clock },
          { key: 'agents' as const, label: 'Agent Status', icon: Activity },
          { key: 'rules' as const, label: 'Automation Rules', icon: Sliders },
        ].map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              tab === key
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="mb-4 text-sm text-red-500 dark:text-red-400">{error}</p>}
      {notice && <p className="mb-4 text-sm text-emerald-600 dark:text-emerald-400">{notice}</p>}

      {/* TAB 1: APPROVAL QUEUE + PAYLOAD INSPECTOR */}
      {tab === 'approvals' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div>
            <div className="mb-4 flex flex-wrap gap-2">
              <input
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                placeholder="Search agent, action, reason..."
                value={approvalSearch}
                onChange={(e) => setApprovalSearch(e.target.value)}
              />
              <select
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                value={approvalStatus}
                onChange={(e) => setApprovalStatus(e.target.value)}
              >
                <option value="PENDING">Pending</option>
                <option value="COMPLETED">Completed</option>
                <option value="REJECTED">Rejected</option>
                <option value="FAILED">Failed</option>
                <option value="EXPIRED">Expired</option>
                <option value="">All</option>
              </select>
            </div>

            {loadingApprovals && approvals.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Loading approvals…</p>
            ) : filteredApprovals.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No approval requests match this filter.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredApprovals.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedApproval(item);
                        setConfirmDecision(null);
                      }}
                      className={`w-full text-left py-3 px-2 rounded transition flex items-start justify-between gap-3 ${
                        selectedApproval?.id === item.id
                          ? 'bg-indigo-50 dark:bg-indigo-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          {item.agentName} — <code>{item.actionType}</code>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{item.reason}</div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {item.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {approvalsCursor && (
              <button
                type="button"
                onClick={() => void loadApprovals(approvalsCursor)}
                className="mt-3 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Load more approvals
              </button>
            )}
          </div>

          {/* Payload Inspector */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Approval Payload Inspector</h2>
            {!selectedApproval ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select an approval from the queue to inspect its payload, metadata, and execution history. Opening details never executes an action.
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500">Agent:</span> {selectedApproval.agentName}</div>
                  <div><span className="text-slate-500">Action:</span> <code>{selectedApproval.actionType}</code></div>
                  <div><span className="text-slate-500">Requester UID:</span> {selectedApproval.createdBy}</div>
                  <div><span className="text-slate-500">Status:</span> {selectedApproval.status}</div>
                  <div><span className="text-slate-500">Created:</span> {new Date(selectedApproval.createdAt).toLocaleString()}</div>
                  <div><span className="text-slate-500">Expires:</span> {new Date(selectedApproval.expiresAt).toLocaleString()}</div>
                  {selectedApproval.runId && (
                    <div className="col-span-2"><span className="text-slate-500">Linked Run:</span> <code>{selectedApproval.runId}</code></div>
                  )}
                  {selectedApproval.reviewedBy && (
                    <div className="col-span-2">
                      <span className="text-slate-500">Reviewed by:</span> {selectedApproval.reviewedBy} at {selectedApproval.reviewedAt ? new Date(selectedApproval.reviewedAt).toLocaleString() : ''}
                    </div>
                  )}
                  {selectedApproval.executionError && (
                    <div className="col-span-2 text-red-500">Error: {selectedApproval.executionError}</div>
                  )}
                </div>

                <div>
                  <div className="text-slate-500 mb-1">Payload:</div>
                  <pre className="max-h-48 overflow-auto rounded border border-slate-200 bg-white p-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-900">
                    {JSON.stringify(selectedApproval.payload, null, 2)}
                  </pre>
                </div>

                {(selectedApproval.status === 'PENDING' || selectedApproval.status === 'FAILED') && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    {!confirmDecision ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDecision('approve')}
                          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve & Execute
                        </button>
                        {selectedApproval.status === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => setConfirmDecision('reject')}
                            className="flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-50 p-3 dark:bg-amber-500/10">
                        <div className="font-medium text-amber-900 dark:text-amber-200 mb-2">
                          Confirm {confirmDecision === 'approve' ? 'execution of this action' : 'rejection'}?
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void executeDecision()}
                            className="rounded bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDecision(null)}
                            className="rounded border border-slate-300 px-3 py-1 text-xs dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EXECUTION HISTORY */}
      {tab === 'runs' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div>
            {loadingRuns && runs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Loading execution history…</p>
            ) : runs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">No agent runs recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {runs.map((run) => (
                  <li key={run.id}>
                    <button
                      type="button"
                      onClick={() => void inspectRun(run.id)}
                      className="w-full text-left py-3 px-2 rounded hover:bg-slate-50 dark:hover:bg-slate-800/50 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
                          {run.userPrompt}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Run <code>{run.id}</code> • {new Date(run.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {run.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {runsCursor && (
              <button
                type="button"
                onClick={() => void loadRuns(runsCursor)}
                className="mt-3 text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Load more runs
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">Execution Details</h2>
            {!selectedRun ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Select a run to view its tool actions and timings.</p>
            ) : (
              <div className="space-y-3 text-xs">
                <div><span className="text-slate-500">Status:</span> {selectedRun.run.status}</div>
                <div><span className="text-slate-500">Started:</span> {new Date(selectedRun.run.createdAt).toLocaleString()}</div>
                <div><span className="text-slate-500">Updated:</span> {new Date(selectedRun.run.updatedAt).toLocaleString()}</div>
                {selectedRun.run.conversationId && (
                  <div><span className="text-slate-500">Conversation:</span> <code>{selectedRun.run.conversationId}</code></div>
                )}
                {selectedRun.run.errorMessage && (
                  <div className="text-red-500">Error: {selectedRun.run.errorMessage}</div>
                )}
                <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                  <div className="font-medium mb-1">Tool Actions ({selectedRun.actions.length})</div>
                  {selectedRun.actions.length === 0 ? (
                    <p className="text-slate-500">No tool invocations recorded for this run.</p>
                  ) : (
                    <ul className="space-y-2">
                      {selectedRun.actions.map((a) => (
                        <li key={a.id} className="rounded border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                          <div className="font-medium">{a.agentName} → <code>{a.toolName}</code> ({a.status})</div>
                          <div className="text-[11px] text-slate-500">{new Date(a.createdAt).toLocaleString()}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: AGENT STATUS DASHBOARD */}
      {tab === 'agents' && (
        <div className="space-y-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Configured AI Providers: {providers.length > 0 ? providers.join(', ') : 'None configured'}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {agentStatuses.map((a) => (
              <div key={a.agentName} className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{a.label}</div>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {a.status}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-1 text-xs text-slate-600 dark:text-slate-400">
                  <div>Recent Runs: {a.recentExecutions}</div>
                  <div>Succeeded: {a.successfulExecutions}</div>
                  <div>Failed: {a.failedExecutions}</div>
                  <div>Pending Approvals: {a.pendingApprovals}</div>
                </div>
                {a.integrationNote && (
                  <div className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">{a.integrationNote}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: AUTOMATION RULES */}
      {tab === 'rules' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            Automation rules are stored for governance and planning. Background auto-execution is disabled; consequential actions always require human approval.
          </div>

          {canManageRules && (
            <form onSubmit={onCreateRule} className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              <input
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                placeholder="Rule name"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                required
              />
              <input
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                placeholder="Description"
                value={ruleDesc}
                onChange={(e) => setRuleDesc(e.target.value)}
              />
              <select
                className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                value={ruleTrigger}
                onChange={(e) => setRuleTrigger(e.target.value)}
              >
                <option value="invoice_overdue">Invoice Overdue</option>
                <option value="lead_inactive">Lead Inactive</option>
                <option value="meeting_upcoming">Meeting Upcoming</option>
                <option value="email_received">Email Received</option>
                <option value="manual">Manual</option>
              </select>
              <select
                className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                value={ruleAction}
                onChange={(e) => setRuleAction(e.target.value)}
              >
                <option value="draft_payment_reminder">Draft Payment Reminder</option>
                <option value="draft_follow_up_email">Draft Follow-up Email</option>
                <option value="create_task">Create Task</option>
                <option value="propose_meeting">Propose Meeting</option>
                <option value="notify_manager">Notify Manager</option>
              </select>
              <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
                Create Rule
              </button>
            </form>
          )}

          {rules.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No automation rules configured.</p>
          ) : (
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {rules.map((r) => (
                <li key={r.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white">{r.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      Trigger: <code>{r.triggerType}</code> → Action: <code>{r.actionType}</code> • Approval required: {r.requiresApproval ? 'Yes' : 'No'}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs dark:bg-slate-800">
                      {r.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    {canManageRules && (
                      <>
                        <button type="button" onClick={() => void onToggleRule(r)} className="text-xs text-indigo-600 dark:text-indigo-400">
                          {r.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" onClick={() => void onDeleteRule(r.id)} className="text-xs text-red-500">
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </PageShell>
  );
}
