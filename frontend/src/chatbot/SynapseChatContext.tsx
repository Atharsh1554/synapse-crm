import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useOrg } from '../organizations/OrgContext';
import { apiErrorMessage } from '../services/api';
import {
  aiApi,
  type AiStatusResponse,
  type AiUsageSummary,
  type ChatMessageItem,
  type ConversationSummary,
} from '../services/ai';

interface PendingSubmission {
  prompt: string;
  idempotencyKey: string;
}

interface SynapseChatContextValue {
  status: AiStatusResponse | null;
  usage: AiUsageSummary | null;
  conversations: ConversationSummary[];
  conversationsCursor: string | null;
  activeConversationId: string | null;
  messages: ChatMessageItem[];
  messagesCursor: string | null;
  loadingContext: boolean;
  loadingMessages: boolean;
  sending: boolean;
  error: string | null;
  pendingSubmission: PendingSubmission | null;
  refreshContext(): Promise<void>;
  loadMoreConversations(): Promise<void>;
  selectConversation(id: string): Promise<void>;
  loadMoreMessages(): Promise<void>;
  startNewConversation(): void;
  submitPrompt(prompt: string): Promise<void>;
  retryLastSubmission(): Promise<void>;
}

const SynapseChatContext = createContext<SynapseChatContextValue | null>(null);

export function SynapseChatProvider({ children }: { children: ReactNode }) {
  const { active } = useOrg();
  const orgId = active?.organization.id ?? null;

  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationsCursor, setConversationsCursor] = useState<string | null>(null);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [messagesCursor, setMessagesCursor] = useState<string | null>(null);

  const [loadingContext, setLoadingContext] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<PendingSubmission | null>(null);

  const sendingRef = useRef(false);

  const refreshContext = useCallback(async () => {
    if (!orgId) return;
    setLoadingContext(true);
    try {
      const [s, convPage, u] = await Promise.all([
        aiApi.getStatus(),
        aiApi.listConversations({ limit: 15 }),
        aiApi.getUsage(),
      ]);
      setStatus(s);
      setConversations(convPage.items);
      setConversationsCursor(convPage.nextCursor);
      setUsage(u);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoadingContext(false);
    }
  }, [orgId]);

  // Clear conversation state and reload when switching organizations
  useEffect(() => {
    setActiveConversationId(null);
    setMessages([]);
    setMessagesCursor(null);
    setConversations([]);
    setConversationsCursor(null);
    setPendingSubmission(null);
    setError(null);
    setUsage(null);
    if (orgId) {
      void refreshContext();
    }
  }, [orgId, refreshContext]);

  const loadMoreConversations = useCallback(async () => {
    if (!conversationsCursor) return;
    try {
      const page = await aiApi.listConversations({ limit: 15, cursor: conversationsCursor });
      setConversations((prev) => [...prev, ...page.items]);
      setConversationsCursor(page.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    }
  }, [conversationsCursor]);

  const selectConversation = useCallback(async (id: string) => {
    setActiveConversationId(id);
    setError(null);
    setPendingSubmission(null);
    setLoadingMessages(true);
    try {
      const res = await aiApi.getConversation(id, { limit: 30 });
      setMessages(res.messages.items);
      setMessagesCursor(res.messages.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const loadMoreMessages = useCallback(async () => {
    if (!activeConversationId || !messagesCursor) return;
    setLoadingMessages(true);
    try {
      const res = await aiApi.getConversation(activeConversationId, { limit: 30, cursor: messagesCursor });
      setMessages((prev) => [...prev, ...res.messages.items]);
      setMessagesCursor(res.messages.nextCursor);
    } catch (e) {
      setError(apiErrorMessage(e));
    } finally {
      setLoadingMessages(false);
    }
  }, [activeConversationId, messagesCursor]);

  const startNewConversation = useCallback(() => {
    setActiveConversationId(null);
    setMessages([]);
    setMessagesCursor(null);
    setPendingSubmission(null);
    setError(null);
  }, []);

  const executeSend = useCallback(
    async (prompt: string, idempotencyKey: string, isRetry: boolean) => {
      if (sendingRef.current) return;
      sendingRef.current = true;
      setSending(true);
      setError(null);

      if (!isRetry) {
        setMessages((prev) => [...prev, { role: 'user', content: prompt }]);
      }

      try {
        const data = await aiApi.sendMessage({
          prompt,
          conversationId: activeConversationId,
          idempotencyKey,
        });

        setPendingSubmission(null);
        setActiveConversationId(data.conversationId);
        setMessages((prev) => [
          ...prev,
          {
            ...data.assistantMessage,
            provider: data.metadata.provider,
            model: data.metadata.model,
            delegatedAgents: data.delegatedAgents,
            planSteps: data.plan?.planSteps,
            agentResults: data.agentResults,
            proposedApprovals: data.proposedApprovals,
          },
        ]);
        await refreshContext();
      } catch (e) {
        setPendingSubmission({ prompt, idempotencyKey });
        setError(apiErrorMessage(e));
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [activeConversationId, refreshContext],
  );

  const submitPrompt = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || sendingRef.current) return;
      const idempotencyKey = crypto.randomUUID();
      setPendingSubmission({ prompt, idempotencyKey });
      await executeSend(prompt, idempotencyKey, false);
    },
    [executeSend],
  );

  const retryLastSubmission = useCallback(async () => {
    if (!pendingSubmission || sendingRef.current) return;
    await executeSend(pendingSubmission.prompt, pendingSubmission.idempotencyKey, true);
  }, [pendingSubmission, executeSend]);

  const value = useMemo<SynapseChatContextValue>(
    () => ({
      status,
      usage,
      conversations,
      conversationsCursor,
      activeConversationId,
      messages,
      messagesCursor,
      loadingContext,
      loadingMessages,
      sending,
      error,
      pendingSubmission,
      refreshContext,
      loadMoreConversations,
      selectConversation,
      loadMoreMessages,
      startNewConversation,
      submitPrompt,
      retryLastSubmission,
    }),
    [
      status,
      usage,
      conversations,
      conversationsCursor,
      activeConversationId,
      messages,
      messagesCursor,
      loadingContext,
      loadingMessages,
      sending,
      error,
      pendingSubmission,
      refreshContext,
      loadMoreConversations,
      selectConversation,
      loadMoreMessages,
      startNewConversation,
      submitPrompt,
      retryLastSubmission,
    ],
  );

  return <SynapseChatContext.Provider value={value}>{children}</SynapseChatContext.Provider>;
}

export function useSynapseChat(): SynapseChatContextValue {
  const ctx = useContext(SynapseChatContext);
  if (!ctx) throw new Error('useSynapseChat must be used inside SynapseChatProvider');
  return ctx;
}
