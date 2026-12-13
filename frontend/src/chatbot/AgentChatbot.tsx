import { useState, type FormEvent } from 'react';
import { Bot, Maximize2, Plus, RefreshCw, Send, X } from 'lucide-react';
import { useOrg } from '../organizations/OrgContext';
import { ChatMessageCard } from './ChatMessageCard';
import { useSynapseChat } from './SynapseChatContext';

interface AgentChatbotProps {
  hidden?: boolean;
  onOpenFullWorkspace?: () => void;
  onOpenApprovals?: () => void;
}

export function AgentChatbot({ hidden = false, onOpenFullWorkspace, onOpenApprovals }: AgentChatbotProps) {
  const { active } = useOrg();
  const {
    status,
    usage,
    conversations,
    activeConversationId,
    messages,
    sending,
    error,
    pendingSubmission,
    selectConversation,
    startNewConversation,
    submitPrompt,
    retryLastSubmission,
    refreshContext,
  } = useSynapseChat();

  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');

  if (hidden) return null;

  const isUnconfigured = status !== null && !status.ready;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || sending || isUnconfigured) return;
    setInput('');
    void submitPrompt(prompt);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-600 via-indigo-600 to-cyan-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 hover:scale-105 transition-all"
      >
        <Bot className="h-4 w-4" />
        Synapse AI
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 w-[calc(100vw-2rem)] sm:w-[26rem] rounded-2xl border border-slate-200 bg-white shadow-2xl flex flex-col overflow-hidden dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Bot className="h-4 w-4 text-indigo-500" />
            SYNAPSE AI
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Org: {active?.organization.name ?? 'None'}
            {usage ? ` • ${usage.userTokens.toLocaleString()} tokens today` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onOpenFullWorkspace && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenFullWorkspace();
              }}
              title="Open full workspace"
              className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={startNewConversation}
            title="New chat"
            className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {conversations.length > 0 && (
        <div className="border-b border-slate-200 px-3 py-1.5 flex items-center gap-2 overflow-x-auto text-xs dark:border-slate-800">
          {conversations.slice(0, 4).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void selectConversation(c.id)}
              className={`shrink-0 rounded px-2 py-0.5 ${
                c.id === activeConversationId
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {c.title.slice(0, 18)}
            </button>
          ))}
        </div>
      )}

      <div className="h-80 overflow-y-auto p-4 space-y-3 text-sm bg-slate-50/50 dark:bg-slate-950/30">
        {isUnconfigured && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            AI providers are not configured on the backend. Set <code>GEMINI_API_KEY</code> or <code>OPENAI_API_KEY</code> in <code>backend/.env</code>.
          </div>
        )}

        {messages.length === 0 && !isUnconfigured && (
          <div className="space-y-2.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Ask SYNAPSE (Free Gemini Agent) to analyze your business, summarize emails, check invoices, or schedule meetings:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Give me a quick business summary',
                'Which invoices are overdue?',
                'Show my top leads to follow up',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void submitPrompt(prompt)}
                  className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-2.5 py-1 text-[11px] font-medium text-violet-700 hover:bg-violet-500/20 dark:text-violet-300 transition text-left"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, idx) => (
          <ChatMessageCard
            key={msg.id ?? idx}
            message={msg}
            compact
            onOpenApprovals={onOpenApprovals}
          />
        ))}

        {sending && <div className="text-xs text-slate-500 dark:text-slate-400">Orchestrating agents…</div>}
        {error && (
          <div className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void (pendingSubmission ? retryLastSubmission() : refreshContext())}
              className="ml-2 flex items-center gap-1 hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {pendingSubmission ? 'Retry' : ''}
            </button>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={isUnconfigured ? 'Configure backend AI keys first...' : 'Ask SYNAPSE...'}
          disabled={isUnconfigured || sending}
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={sending || isUnconfigured || !input.trim()}
          className="rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 p-2 text-white hover:opacity-90 disabled:opacity-50 transition"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
