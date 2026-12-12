import { Router } from 'express';
import { db } from '../../config/db.js';

export const customersRouter = Router();

customersRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM customers ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

customersRouter.post('/', async (req, res, next) => {
  try {
    const { name, email, company, phone, status = 'lead', notes } = req.body;
    const { rows } = await db.query(
      `INSERT INTO customers (name, email, company, phone, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [name, email, company ?? null, phone ?? null, status, notes ?? null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});
