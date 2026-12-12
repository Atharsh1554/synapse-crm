-- Synapse AI CRM — Sample Seed Data

INSERT INTO customers (name, email, company, phone, status, lifetime_value, notes)
VALUES
    ('Elena Rostova', 'elena@novatech.io', 'NovaTech Systems', '+1-415-555-0142', 'vip', 48500.00, 'Enterprise renewal due Q4'),
    ('Marcus Vance', 'mvance@apexlogistics.com', 'Apex Logistics', '+1-312-555-0198', 'active', 19200.00, 'Interested in automated invoicing'),
    ('Priya Nair', 'priya@luminahealth.ai', 'Lumina Health', '+1-650-555-0115', 'lead', 0.00, 'Requested product demo next week')
ON CONFLICT (email) DO NOTHING;

INSERT INTO invoices (customer_id, invoice_number, amount, currency, status, due_date)
SELECT id, 'INV-2026-001', 12500.00, 'USD', 'paid', CURRENT_DATE - INTERVAL '10 days'
FROM customers WHERE email = 'elena@novatech.io'
ON CONFLICT (invoice_number) DO NOTHING;

INSERT INTO invoices (customer_id, invoice_number, amount, currency, status, due_date)
SELECT id, 'INV-2026-002', 4800.00, 'USD', 'overdue', CURRENT_DATE - INTERVAL '5 days'
FROM customers WHERE email = 'mvance@apexlogistics.com'
ON CONFLICT (invoice_number) DO NOTHING;

INSERT INTO tasks (customer_id, title, description, priority, status, assigned_agent)
SELECT id, 'Follow up on overdue invoice INV-2026-002', 'Draft polite payment reminder for Apex Logistics', 'high', 'todo', 'invoice.agent'
FROM customers WHERE email = 'mvance@apexlogistics.com';

INSERT INTO meetings (customer_id, title, description, start_time, end_time, status)
SELECT id, 'Lumina Health Discovery Call', 'Initial CRM & AI automation walkthrough', NOW() + INTERVAL '2 days', NOW() + INTERVAL '2 days 30 minutes', 'scheduled'
FROM customers WHERE email = 'priya@luminahealth.ai';
