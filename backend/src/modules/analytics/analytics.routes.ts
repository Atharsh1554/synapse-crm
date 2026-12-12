import { Router } from 'express';
import { db } from '../../config/db.js';

export const analyticsRouter = Router();

analyticsRouter.get('/summary', async (_req, res, next) => {
  try {
    const [customers, invoices, tasks, approvals] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS total FROM customers'),
      db.query("SELECT COALESCE(SUM(amount), 0)::float AS paid_revenue FROM invoices WHERE status = 'paid'"),
      db.query("SELECT COUNT(*)::int AS open_tasks FROM tasks WHERE status != 'done'"),
      db.query("SELECT COUNT(*)::int AS pending_approvals FROM approvals WHERE status = 'pending'"),
    ]);

    res.json({
      totalCustomers: customers.rows[0].total,
      paidRevenue: invoices.rows[0].paid_revenue,
      openTasks: tasks.rows[0].open_tasks,
      pendingApprovals: approvals.rows[0].pending_approvals,
    });
  } catch (err) {
    next(err);
  }
});
