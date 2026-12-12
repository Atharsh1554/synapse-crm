import { Router } from 'express';
import { db } from '../../config/db.js';

export const emailsRouter = Router();

emailsRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM emails ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

emailsRouter.post('/', async (req, res, next) => {
  try {
    const { customer_id, direction = 'outbound', subject, body, status = 'draft', ai_drafted = false } = req.body;
    const { rows } = await db.query(
      `INSERT INTO emails (customer_id, direction, subject, body, status, ai_drafted)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [customer_id ?? null, direction, subject, body, status, ai_drafted],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});
