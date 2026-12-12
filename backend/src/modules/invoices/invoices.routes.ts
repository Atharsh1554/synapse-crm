import { Router } from 'express';
import { db } from '../../config/db.js';

export const invoicesRouter = Router();

invoicesRouter.get('/', async (_req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM invoices ORDER BY created_at DESC');
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

invoicesRouter.post('/', async (req, res, next) => {
  try {
    const { customer_id, invoice_number, amount, currency = 'USD', status = 'draft', due_date } = req.body;
    const { rows } = await db.query(
      `INSERT INTO invoices (customer_id, invoice_number, amount, currency, status, due_date)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [customer_id, invoice_number, amount, currency, status, due_date],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});
