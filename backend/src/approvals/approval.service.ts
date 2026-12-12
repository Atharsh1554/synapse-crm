import { Router } from 'express';
import { db } from '../config/db.js';

export interface ApprovalInput {
  agentName: string;
  actionType: string;
  payload: Record<string, unknown>;
  reason: string;
}

export async function createApprovalRequest(input: ApprovalInput): Promise<{ id: string }> {
  try {
    const { rows } = await db.query(
      `INSERT INTO approvals (agent_name, action_type, payload, reason)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [input.agentName, input.actionType, JSON.stringify(input.payload), input.reason],
    );
    return rows[0];
  } catch {
    return { id: `local-approval-${Date.now()}` };
  }
}

export const approvalsRouter = Router();

approvalsRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM approvals ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

approvalsRouter.post('/:id/decision', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status, reviewedBy = 'admin' } = req.body as {
      status: 'approved' | 'rejected';
      reviewedBy?: string;
    };

    const { rows } = await db.query(
      `UPDATE approvals
       SET status = $1, reviewed_by = $2, reviewed_at = NOW()
       WHERE id = $3 RETURNING *`,
      [status, reviewedBy, id],
    );
    res.json(rows[0] ?? null);
  } catch (err) {
    next(err);
  }
});
