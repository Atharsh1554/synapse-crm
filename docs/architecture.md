# Synapse Architecture

## Overview
Synapse is a full-stack, multi-agent AI CRM built with:
- **Frontend**: React 18 + Vite + TypeScript + Tailwind CSS
- **Backend**: Node.js + Express + TypeScript
- **Database**: PostgreSQL

## Multi-Agent Orchestration
Requests from the frontend Chatbot or Automation triggers flow through the backend orchestration layer:

1. **Manager Agent (`manager.agent.ts`)**: Classifies user intent, decomposes complex requests, and routes tasks to specialized domain agents.
2. **Domain Agents**:
   - `email.agent.ts`: Drafts, summarizes, and queues outbound emails.
   - `invoice.agent.ts`: Generates invoices, tracks overdue balances, and prepares payment reminders.
   - `scheduler.agent.ts`: Books, reschedules, and checks availability for customer meetings.
   - `bi.agent.ts`: Queries analytics and summarizes revenue, pipeline, and customer metrics.
3. **Tools & Integrations (`tools/`, `integrations/`)**: Typed tool wrappers that agents invoke to read/write CRM data or call external providers (SMTP/SendGrid, Stripe, Google Calendar).
4. **Human-in-the-Loop Approvals (`approvals/`)**: Sensitive actions (e.g., sending external emails, issuing invoices) create an approval record instead of executing immediately, allowing a user to approve or reject from the UI.

## Module Layout
Each CRM domain (`customers`, `emails`, `invoices`, `meetings`, `tasks`, `analytics`) is organized as a self-contained backend module with routes, controller, and service layers, paired with dedicated frontend pages and shared API services.
