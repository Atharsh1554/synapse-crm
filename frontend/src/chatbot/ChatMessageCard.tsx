import { Database, ShieldAlert } from 'lucide-react';
import type { ChatMessageItem } from '../services/ai';

interface ChatMessageCardProps {
  message: ChatMessageItem;
  compact?: boolean;
  onOpenApprovals?: () => void;
}

export function ChatMessageCard({ message, compact = false, onOpenApprovals }: ChatMessageCardProps) {
  const isUser = message.role === 'user';

  return (
    <div
      className={`rounded-xl px-3.5 py-2.5 text-sm ${
        isUser
          ? 'ml-auto max-w-[85%] bg-indigo-600 text-white'
          : 'mr-auto max-w-[92%] border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-100'
      }`}
    >
      {!isUser && (message.agentName || message.model || (message.delegatedAgents && message.delegatedAgents.length > 0)) && (
        <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
          {[message.delegatedAgents?.join(', ') || message.agentName, message.provider, message.model]
            .filter(Boolean)
            .join(' • ')}
        </div>
      )}

      <div className="whitespace-pre-wrap leading-relaxed">{message.content}</div>

      {message.planSteps && message.planSteps.length > 0 && (
        <ul className="mt-2 border-t border-slate-200 pt-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300 list-disc pl-4 space-y-0.5">
          {message.planSteps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ul>
      )}

      {!compact && message.agentResults && message.agentResults.length > 0 && (
        <div className="mt-3 space-y-2">
          {message.agentResults.map((res, idx) => (
            <div
              key={`${res.agent}-${idx}`}
              className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900/80"
            >
              <div className="flex items-center justify-between gap-2 font-medium text-slate-700 dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <Database className="h-3.5 w-3.5 text-indigo-500" />
                  {res.agent} — Retrieved Data
                </span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  Source: {String(res.retrievedSummary.source ?? 'Firestore CRM')}
                </span>
              </div>
              <pre className="mt-1.5 max-h-40 overflow-auto rounded bg-slate-100 p-2 text-[11px] text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                {JSON.stringify(res.retrievedSummary, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      )}

      {message.proposedApprovals && message.proposedApprovals.length > 0 && (
        <div className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-50 p-2.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2 font-medium">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5" />
              Approval Required ({message.proposedApprovals.length})
            </span>
            {onOpenApprovals && (
              <button
                type="button"
                onClick={onOpenApprovals}
                className="underline hover:no-underline"
              >
                Open Automation Centre
              </button>
            )}
          </div>
          {message.proposedApprovals.map((a) => (
            <div key={a.id} className="mt-1 text-[11px]">
              <code>{a.actionType}</code> • {a.status} — {a.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
