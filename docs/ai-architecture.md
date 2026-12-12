# SYNAPSE AI Architecture

## Overview
Phase 5 establishes the multi-provider AI foundation and LangGraph orchestration layer under `backend/src/ai/`:

- **Providers (`ai/providers/`)**: `AiProvider` interface with `GeminiProvider` (`@google/genai`) and `OpenAiProvider` (`openai`), normalizing responses, usage metrics, and retryable vs. non-retryable errors.
- **Router (`ai/router/`)**: `ProviderRegistry`, `ModelConfig`, and `ModelRouter` selecting models by task type with timeouts, exponential backoff retries, capability checks, and provider fallback.
- **LangGraph Orchestration (`ai/orchestration/`)**: `StateGraph` (`SynapseGraphAnnotation`) with `classifyIntent -> prepareContext -> generatePlan`, outputting validated `ManagerPlan` JSON.
- **Persistence & Usage (`ai/usage/`, `firebase/firestore.ai.repository.ts`, `firebase/firestore.usage.repository.ts`)**: Stores conversations, messages, agent runs, and daily token/cost usage in Firestore.

## Checkpointing Strategy
In-memory LangGraph `MemorySaver` is intentionally **not** used because Cloud Run instances are stateless and ephemeral. Conversation state and run logs are persisted directly to Firestore.
