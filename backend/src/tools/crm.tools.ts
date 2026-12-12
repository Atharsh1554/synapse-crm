import { db } from '../config/db.js';

export const crmTools = {
  async getAnalyticsSummary() {
    try {
      const [customers, invoices, tasks] = await Promise.all([
        db.query('SELECT COUNT(*)::int AS total FROM customers'),
        db.query("SELECT COALESCE(SUM(amount), 0)::float AS paid_revenue FROM invoices WHERE status = 'paid'"),
        db.query("SELECT COUNT(*)::int AS open_tasks FROM tasks WHERE status != 'done'"),
      ]);
      return {
        totalCustomers: customers.rows[0].total,
        paidRevenue: invoices.rows[0].paid_revenue,
        openTasks: tasks.rows[0].open_tasks,
      };
    } catch {
      return {
        totalCustomers: 0,
        paidRevenue: 0,
        openTasks: 0,
      };
    }
  },
};
