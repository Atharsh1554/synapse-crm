import { Router } from 'express';
import { db } from '../../config/db.js';

export const tasksRouter = Router();

tasksRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM tasks ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

tasksRouter.post('/', async (req, res, next) => {
  try {
    const { customer_id, title, description, priority = 'medium', status = 'todo', due_date, assigned_agent } = req.body;
    const { rows } = await db.query(
      `INSERT INTO tasks (customer_id, title, description, priority, status, due_date, assigned_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [customer_id ?? null, title, description ?? null, priority, status, due_date ?? null, assigned_agent ?? null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});
