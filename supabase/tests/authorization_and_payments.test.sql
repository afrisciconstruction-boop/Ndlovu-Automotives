begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(43);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) values
  ('00000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tech@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'accounts@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'admin@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'owner@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'inactive@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb);

insert into public.shops (id, name) values
  ('10000000-0000-4000-8000-000000000001', 'Test Workshop One'),
  ('10000000-0000-4000-8000-000000000002', 'Test Workshop Two');

insert into public.shop_memberships (shop_id, user_id, role, is_active) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'technician', true),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'accounts', true),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'admin', true),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'owner', true),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', 'technician', false);

insert into public.payroll_records (
  shop_id, employee_name, period_start, period_end, basic_salary, created_by
) values (
  '10000000-0000-4000-8000-000000000001', 'Test employee', '2026-01-01', '2026-01-31', 1000,
  '00000000-0000-4000-8000-000000000004'
);

insert into public.customers (id, shop_id, full_name) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Workshop One Customer'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Workshop Two Customer');

insert into public.inventory_items (id, shop_id, sku, name)
values (
  '50000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'FILTER-001',
  'Oil filter'
);

insert into public.invoices (
  id, shop_id, invoice_number, customer_id, status, currency, subtotal, total, issued_at
) values (
  '30000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  1,
  '20000000-0000-4000-8000-000000000001',
  'issued',
  'ZAR',
  100,
  100,
  now()
);

insert into public.site_content (shop_id, settings, is_published) values
  ('10000000-0000-4000-8000-000000000001', '{"brandName":"Test Workshop One"}', true),
  ('10000000-0000-4000-8000-000000000002', '{"brandName":"Hidden Workshop"}', false);

insert into public.support_conversations (id, shop_id, created_by_user_id, subject) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Support chat');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);

select is(
  (select count(*)::integer from public.support_conversations),
  1,
  'staff can read their own support conversation'
);
select lives_ok(
  $$insert into public.support_messages (shop_id, conversation_id, sender_user_id, body)
    values ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Please help')$$,
  'staff can send messages in their support conversation'
);

select is(
  (select count(*)::integer from public.customers),
  1,
  'technicians can read customers in their own workshop'
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
select ok(
  not public.is_shop_member('10000000-0000-4000-8000-000000000001'),
  'inactive memberships no longer authorize workspace access'
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
select is(
  (select count(*)::integer from public.payroll_records),
  1,
  'owners can read confidential payroll records'
);
select lives_ok(
  $$insert into public.payroll_records (
    shop_id, employee_name, period_start, period_end, basic_salary
  ) values (
    '10000000-0000-4000-8000-000000000001', 'Owner-added employee', '2026-02-01', '2026-02-28', 1200
  )$$,
  'owners can create payroll records'
);
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.customers where shop_id = '10000000-0000-4000-8000-000000000002'),
  0,
  'technicians cannot read another workshop customer data'
);
select is(
  (select count(*)::integer from public.invoices),
  0,
  'technicians cannot read invoices'
);
select throws_ok(
  $$select public.create_purchase_order(
    '10000000-0000-4000-8000-000000000001',
    'Test supplier',
    '[{"inventory_item_id":"50000000-0000-4000-8000-000000000001","quantity":2,"unit_cost":10}]'::jsonb,
    null
  )$$,
  '42501',
  'You are not allowed to create purchase orders for this workshop',
  'technicians cannot create purchase orders'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
select is(
  (select count(*)::integer from public.support_conversations),
  0,
  'other staff cannot read a colleague support conversation'
);
select is(
  (select count(*)::integer from public.support_tickets),
  0,
  'other staff cannot read a colleague support ticket'
);
select is(
  (select count(*)::integer from public.invoices),
  1,
  'accounts users can read their workshop invoices'
);
select lives_ok(
  $$insert into public.customers (shop_id, full_name)
    values ('10000000-0000-4000-8000-000000000001', 'Accounts Customer')$$,
  'accounts users can create customers'
);
select lives_ok(
  $$insert into public.vehicles (shop_id, customer_id, make, model)
    values (
      '10000000-0000-4000-8000-000000000001',
      (select id from public.customers
       where shop_id = '10000000-0000-4000-8000-000000000001'
         and full_name = 'Accounts Customer'),
      'Toyota',
      'Corolla'
    )$$,
  'accounts users can create vehicles for their customers'
);
select lives_ok(
    $$insert into public.job_cards (shop_id, customer_id, summary, status, created_by)
      values (
        '10000000-0000-4000-8000-000000000001',
        (select id from public.customers
         where shop_id = '10000000-0000-4000-8000-000000000001'
           and full_name = 'Accounts Customer'),
        'Customer requested service',
        'open',
        '00000000-0000-4000-8000-000000000002'
      )$$,
    'accounts users can create job cards for their workshop'
);
select lives_ok(
  $$insert into public.payments (shop_id, invoice_id, provider, provider_reference, status, amount, currency)
    values ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'eft', 'test-eft-pending', 'pending', 10, 'ZAR')$$,
  'accounts users can record a pending EFT reference'
);
select throws_ok(
  $$insert into public.payments (shop_id, invoice_id, provider, provider_reference, status, amount, currency)
    values ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'eft', 'test-eft-confirmed', 'confirmed', 10, 'ZAR')$$,
  '42501',
  'new row violates row-level security policy for table "payments"',
  'accounts users cannot mark EFT payments confirmed'
);
select lives_ok(
  $$insert into public.payments (shop_id, invoice_id, provider, provider_reference, status, amount, currency)
    values ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'cash', 'test-cash-partial', 'confirmed', 40, 'ZAR')$$,
  'accounts users can record cash received'
);
select is(
  (select status::text from public.invoices where id = '30000000-0000-4000-8000-000000000001'),
  'partially_paid',
  'confirmed cash updates the invoice balance status'
);
select throws_ok(
  $$insert into public.payments (shop_id, invoice_id, provider, provider_reference, status, amount, currency)
    values ('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001', 'cash', 'test-cash-overpayment', 'confirmed', 61, 'ZAR')$$,
  'P0001',
  'Payment exceeds the invoice balance',
  'the database rejects cash payments that exceed the remaining invoice balance'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
select is(
  (select count(*)::integer from public.support_conversations),
  1,
  'administrators can read staff support conversations'
);
select lives_ok(
  $$insert into public.support_tickets (shop_id, conversation_id, title, description, created_by_user_id)
    values ('10000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'Support ticket', 'Linked chat history', '00000000-0000-4000-8000-000000000003')$$,
  'administrators can log a ticket linked to a support conversation'
);
select lives_ok(
  $$update public.support_tickets set status = 'in_progress'
    where conversation_id = '40000000-0000-4000-8000-000000000001'$$,
  'administrators can update support ticket status'
);
select lives_ok(
  $$select * from public.create_payfast_payment(
    '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001'
  )$$,
  'accounts can create a pending PayFast checkout for the remaining invoice balance'
);
select is(
  (select amount from public.payments
   where invoice_id = '30000000-0000-4000-8000-000000000001'
     and provider = 'payfast' and status = 'pending'),
  60::numeric(12,2),
  'PayFast checkout is limited to the remaining confirmed balance'
);
select throws_ok(
  $$select * from public.create_payfast_payment(
    '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001'
  )$$,
  'P0001',
  'A checkout is already in progress for this invoice',
  'a second active checkout cannot be started for the same invoice'
);
select throws_ok(
  $$insert into public.payments (
    shop_id, invoice_id, provider, provider_reference, status, amount, currency
  ) values (
    '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'cash',
    'cash-during-payfast-checkout',
    'confirmed',
    60,
    'ZAR'
  )$$,
  'P0001',
  'An online checkout is in progress for this invoice',
  'manual payment confirmation cannot race an active PayFast checkout'
);
select lives_ok(
  $$select public.ensure_default_inspection_templates('10000000-0000-4000-8000-000000000001')$$,
  'company members can safely seed default inspection templates'
);
select is(
  (select count(*)::integer from public.inspection_templates
   where shop_id = '10000000-0000-4000-8000-000000000001'),
  4,
  'default inspection templates are created once per workshop'
);
select lives_ok(
  $$select public.create_purchase_order(
    '10000000-0000-4000-8000-000000000001',
    'Test supplier',
    '[{"inventory_item_id":"50000000-0000-4000-8000-000000000001","quantity":3,"unit_cost":12.50}]'::jsonb,
    'Test order'
  )$$,
  'accounts can create a purchase order'
);
select lives_ok(
  $$select public.receive_purchase_order(
    '10000000-0000-4000-8000-000000000001',
    (select id from public.purchase_orders where supplier_name = 'Test supplier'),
    (select jsonb_agg(jsonb_build_object('item_id', id, 'quantity', quantity_ordered))
     from public.purchase_order_items)
  )$$,
  'accounts can receive a purchase order through the inventory ledger'
);
select is(
  (select quantity_on_hand from public.inventory_items
   where id = '50000000-0000-4000-8000-000000000001'),
  3,
  'receiving a purchase order updates stock through an inventory movement'
);
select is(
  (select status from public.purchase_orders where supplier_name = 'Test supplier'),
  'received',
  'a fully received purchase order is marked received'
);
select lives_ok(
  $$select public.create_inspection_run(
    '10000000-0000-4000-8000-000000000001',
    (select id from public.inspection_templates
     where shop_id = '10000000-0000-4000-8000-000000000001'
       and name = 'Vehicle health check'),
    '20000000-0000-4000-8000-000000000001',
    null,
    null,
    (select jsonb_agg(jsonb_build_object('item_id', item.id, 'result', 'pass'))
     from public.inspection_template_items item
     join public.inspection_templates template on template.id = item.template_id
     where template.shop_id = '10000000-0000-4000-8000-000000000001'
       and template.name = 'Vehicle health check'),
    'Inspection completed',
    true
  )$$,
  'staff can save a completed inspection with every checklist result'
);
select is(
  (select count(*)::integer
   from public.inspection_results result
   join public.inspection_runs run on run.id = result.inspection_run_id
   where run.shop_id = '10000000-0000-4000-8000-000000000001'),
  5,
  'inspection checklist results persist with the inspection run'
);
select is(
  (select status::text from public.inspection_runs
   where shop_id = '10000000-0000-4000-8000-000000000001'),
  'completed',
  'completed inspections persist their completion status'
);
select lives_ok(
  $$insert into public.job_cards (
    id, shop_id, customer_id, summary, status, created_by
  ) values (
    '60000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '20000000-0000-4000-8000-000000000001',
    'Turnaround test',
    'in_progress',
    '00000000-0000-4000-8000-000000000003'
  )$$,
  'staff can create a job for turnaround tracking'
);
select lives_ok(
  $$update public.job_cards set status = 'completed'
    where id = '60000000-0000-4000-8000-000000000001'$$,
  'staff can complete a job card'
);
select ok(
  (select completed_at is not null from public.job_cards
   where id = '60000000-0000-4000-8000-000000000001'),
  'completing a job card stores its completion timestamp'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
select is(
  (select count(*)::integer from public.support_tickets),
  1,
  'the requester can read a ticket linked to their conversation'
);
select is(
  (select status from public.support_tickets where conversation_id = '40000000-0000-4000-8000-000000000001'),
  'in_progress',
  'the requester can see the administrator ticket status update'
);

set local role anon;
select is(
  (select count(*)::integer from public.site_content),
  1,
  'anonymous visitors can read published marketing content only'
);
select throws_ok(
  $$select count(*) from public.customers$$,
  '42501',
  'permission denied for table customers',
  'anonymous visitors cannot read customer records'
);

select * from finish();
rollback;
