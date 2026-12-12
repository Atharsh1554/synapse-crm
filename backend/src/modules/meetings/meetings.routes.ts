import { Router } from 'express';
import { db } from '../../config/db.js';

export const meetingsRouter = Router();

meetingsRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM meetings ORDER BY start_time ASC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

meetingsRouter.post('/', async (req, res, next) => {
  try {
    const { customer_id, title, description, start_time, end_time, meeting_link } = req.body;
    const { rows } = await db.query(
      `INSERT INTO meetings (customer_id, title, description, start_time, end_time, meeting_link)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [customer_id ?? null, title, description ?? null, start_time, end_time, meeting_link ?? null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});
