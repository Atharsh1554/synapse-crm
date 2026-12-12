import { useState, type FormEvent } from 'react';
import { Bot, History, Plus, RefreshCw, Send, Sparkles } from 'lucide-react';
import { ChatMessageCard } from '../../chatbot/ChatMessageCard';
import { useSynapseChat } from '../../chatbot/SynapseChatContext';
import { useOrg } from '../../organizations/OrgContext';

const SUGGESTED_PROMPTS = [
  'Show me all overdue invoices and outstanding balances.',
  'Summarize my unanswered or high-priority emails.',
  'Check meeting availability and suggest slots for tomorrow.',
  'Generate today’s business intelligence report.',
];

interface AiChiefOfStaffPageProps {
  onOpenApprovals: () => void;
}

export function AiChiefOfStaffPage({ onOpenApprovals }: AiChiefOfStaffPageProps) {
  const { active } = useOrg();
  const {
    status,
    usage,
    conversations,
    conversationsCursor,
    activeConversationId,
    messages,
    messagesCursor,
    loadingMessages,
    sending,
    error,
    pendingSubmission,
    loadMoreConversations,
    selectConversation,
    loadMoreMessages,
    startNewConversation,
    submitPrompt,
    retryLastSubmission,
    refreshContext,
  } = useSynapseChat();

  const [input, setInput] = useState('');
  const [showHistoryMobile, setShowHistoryMobile] = useState(false);

  const isUnconfigured = status !== null && !status.ready;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || sending || isUnconfigured) return;
    setInput('');
    void submitPrompt(prompt);
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-4 lg:flex-row">
      {/* Conversation History Sidebar */}
      <aside
        className={`${
          showHistoryMobile ? 'block' : 'hidden'
        } lg:block lg:w-72 shrink-0 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/60 flex flex-col`}
      >
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Conversations</h2>
          <button
            type="button"
            onClick={() => {
              startNewConversation();
              setShowHistoryMobile(false);
            }}
            className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">No conversations yet.</p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  void selectConversation(c.id);
                  setShowHistoryMobile(false);
                }}
                className={`w-full text-left rounded-lg px-3 py-2 text-xs transition truncate ${
                  c.id === activeConversationId
                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70'
                }`}
              >
                {c.title}
              </button>
            ))
          )}
        </div>

        {conversationsCursor && (
          <button
            type="button"
            onClick={() => void loadMoreConversations()}
            className="mt-2 text-xs text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
          >
            Load more conversations
          </button>
        )}
      </aside>

      {/* Main Conversational Workspace */}
      <section className="flex flex-1 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/50 overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-slate-900 dark:text-white">
                SYNAPSE — AI Chief of Staff
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Org: {active?.organization.name ?? 'None'}
                {usage ? ` • ${usage.userTokens.toLocaleString()} tokens today ($${usage.orgCostUsd.toFixed(4)} org)` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {status && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {status.ready ? `Providers: ${status.configuredProviders.join(', ')}` : 'Providers: Not configured'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowHistoryMobile((v) => !v)}
              className="lg:hidden rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-300"
            >
              <History className="h-3.5 w-3.5 inline mr-1" />
              History
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {isUnconfigured && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <div className="font-medium">AI Providers Not Configured</div>
              <p className="mt-1 text-xs opacity-90">
                Set <code>GEMINI_API_KEY</code> or <code>OPENAI_API_KEY</code> in <code>backend/.env</code> to enable live AI responses.
              </p>
            </div>
          )}

          {messagesCursor && (
            <div className="text-center">
              <button
                type="button"
                onClick={() => void loadMoreMessages()}
                className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Load earlier messages
              </button>
            </div>
          )}

          {loadingMessages ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Loading conversation…</p>
          ) : messages.length === 0 && !isUnconfigured ? (
            <div className="py-8 max-w-xl mx-auto text-center space-y-4">
              <Sparkles className="h-8 w-8 text-indigo-500 mx-auto" />
              <div>
                <h2 className="text-base font-medium text-slate-900 dark:text-white">
                  How can SYNAPSE assist {active?.organization.name ?? 'your team'} today?
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Requests are routed to specialized Email, Invoice, Scheduler, and BI agents using authorized Firestore data.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                {SUGGESTED_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    disabled={sending}
                    onClick={() => void submitPrompt(p)}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-indigo-500/50"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <ChatMessageCard key={msg.id ?? idx} message={msg} onOpenApprovals={onOpenApprovals} />
            ))
          )}

          {sending && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Manager Agent orchestrating specialized agents…
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-300"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void (pendingSubmission ? retryLastSubmission() : refreshContext())}
                className="ml-3 flex items-center gap-1 font-medium underline hover:no-underline"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {pendingSubmission ? 'Retry' : 'Refresh'}
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-slate-200 p-4 dark:border-slate-800">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={isUnconfigured ? 'Configure backend AI keys first...' : 'Instruct SYNAPSE in natural language...'}
            disabled={isUnconfigured || sending}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950 dark:text-white dark:placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={sending || isUnconfigured || !input.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50 flex items-center gap-1.5"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </section>
    </div>
  );
}
