# Synapse — AI-Powered Multi-Agent CRM

Synapse is a modern CRM featuring specialized AI agents for email drafting, invoicing, meeting scheduling, and business intelligence, backed by a human-in-the-loop approval workflow.

## Project Structure

- `frontend/` — React + Vite + TypeScript + Tailwind CSS web application
- `backend/` — Node.js + Express + TypeScript REST API & multi-agent orchestrator
- `database/` — PostgreSQL schema, migrations, and seed data
- `docs/` — System architecture and design documentation

## Quick Start

### 1. Database
```bash
psql -U postgres -d synapse -f database/schema.sql
psql -U postgres -d synapse -f database/seed.sql
```

### 2. Backend
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev
```
