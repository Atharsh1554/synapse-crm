import { Router } from 'express';
import { managerAgent } from '../agents/manager.agent.js';
import { db } from '../config/db.js';

export const orchestrationRouter = Router();

orchestrationRouter.post('/chat', async (req, res, next) => {
  try {
    const { prompt, context, sessionId = 'default' } = req.body as {
      prompt: string;
      context?: Record<string, unknown>;
      sessionId?: string;
    };

    if (!prompt) {
      res.status(400).json({ error: 'prompt is required' });
      return;
    }

    const result = await managerAgent.handle(prompt, context);

    await db.query(
      `INSERT INTO agent_runs (session_id, agent_name, user_prompt, result, status)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        sessionId,
        result.agent,
        prompt,
        JSON.stringify(result),
        result.requiresApproval ? 'awaiting_approval' : 'completed',
      ],
    ).catch((err) => {
      // Keep chat responsive if DB is not yet initialized locally
      console.warn('Skipping agent_runs log:', err.message);
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});
