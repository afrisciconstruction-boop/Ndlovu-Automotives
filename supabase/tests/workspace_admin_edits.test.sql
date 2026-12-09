begin;

create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at, raw_app_meta_data, raw_user_meta_data
) values
  ('00000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'it@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'tech@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('00000000-0000-4000-8000-000000000013', 'authenticated', 'authenticated', 'owner@test.invalid', '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb);

insert into public.shops (id, name)
values ('10000000-0000-4000-8000-000000000011', 'Workspace Edit Test');

insert into public.shop_memberships (shop_id, user_id, role, is_active, work_email)
values
  ('10000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000011', 'it_support', true, 'it@test.invalid'),
  ('10000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012', 'technician', true, 'tech@test.invalid'),
  ('10000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000013', 'owner', true, 'owner@test.invalid');

insert into public.customers (id, shop_id, full_name)
values ('20000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'Original customer');

insert into public.inventory_items (id, shop_id, sku, name, quantity_on_hand, unit_price)
values ('50000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'EDIT-001', 'Original part', 0, 10);

insert into public.purchase_orders (id, shop_id, supplier_name, status)
values ('70000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'Original supplier', 'ordered');

insert into public.purchase_order_items (id, shop_id, purchase_order_id, inventory_item_id, quantity_ordered, unit_cost)
values ('70000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000011', '70000000-0000-4000-8000-000000000011', '50000000-0000-4000-8000-000000000011', 2, 8);

insert into public.inspection_templates (id, shop_id, name, vehicle_type)
values ('80000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', 'Edit test checklist', 'Car');

insert into public.inspection_template_items (id, shop_id, template_id, label, sort_order)
values ('80000000-0000-4000-8000-000000000012', '10000000-0000-4000-8000-000000000011', '80000000-0000-4000-8000-000000000011', 'Brakes', 1);

insert into public.inspection_runs (id, shop_id, template_id, customer_id, status, notes)
values ('80000000-0000-4000-8000-000000000013', '10000000-0000-4000-8000-000000000011', '80000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000011', 'in_progress', 'Before edit');

insert into public.inspection_results (shop_id, inspection_run_id, template_item_id, result)
values ('10000000-0000-4000-8000-000000000011', '80000000-0000-4000-8000-000000000013', '80000000-0000-4000-8000-000000000012', 'pass');

insert into public.invoices (shop_id, invoice_number, customer_id, status, currency, total)
values ('10000000-0000-4000-8000-000000000011', 99, '20000000-0000-4000-8000-000000000011', 'issued', 'ZAR', 100);

insert into public.payroll_records (shop_id, employee_name, period_start, period_end, basic_salary)
values ('10000000-0000-4000-8000-000000000011', 'Confidential staff', '2026-01-01', '2026-01-31', 1000);

insert into public.support_conversations (id, shop_id, created_by_user_id, subject)
values ('90000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000012', 'IT access test');

update public.shop_memberships
set pending_work_email = 'it-updated@test.invalid'
where user_id = '00000000-0000-4000-8000-000000000011';

update auth.users
set email = 'it-updated@test.invalid'
where id = '00000000-0000-4000-8000-000000000011';

select is(
  (select work_email || ':' || coalesce(pending_work_email, '')
   from public.shop_memberships where user_id = '00000000-0000-4000-8000-000000000011'),
  'it-updated@test.invalid:',
  'verified authentication email synchronizes and clears the pending address'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);

select lives_ok(
  $$update public.customers set full_name = 'Updated customer'
    where id = '20000000-0000-4000-8000-000000000011'$$,
  'IT support can update operational customer records'
);
select lives_ok(
  $$update public.inventory_items set name = 'Updated part'
    where id = '50000000-0000-4000-8000-000000000011'$$,
  'IT support can update inventory catalog records'
);
select is(
  (select count(*)::integer from public.invoices),
  0,
  'IT support invoice access remains unchanged'
);
select is(
  (select count(*)::integer from public.payroll_records),
  0,
  'IT support payroll access remains restricted'
);
select lives_ok(
  $$select public.update_purchase_order(
    '10000000-0000-4000-8000-000000000011',
    '70000000-0000-4000-8000-000000000011',
    'Updated supplier',
    'Updated notes',
    '[{"item_id":"70000000-0000-4000-8000-000000000012","quantity":4,"unit_cost":9.50}]'::jsonb
  )$$,
  'IT support can edit open purchase orders through the validated workflow'
);
select is(
  (select supplier_name from public.purchase_orders where id = '70000000-0000-4000-8000-000000000011'),
  'Updated supplier',
  'purchase order header changes persist'
);
select lives_ok(
  $$select public.update_inspection_run(
    '10000000-0000-4000-8000-000000000011',
    '80000000-0000-4000-8000-000000000013',
    'Updated inspection notes',
    '[{"template_item_id":"80000000-0000-4000-8000-000000000012","result":"attention","notes":"Needs follow-up"}]'::jsonb
  )$$,
  'IT support can update inspection notes and results'
);
select is(
  (select result from public.inspection_results where inspection_run_id = '80000000-0000-4000-8000-000000000013'),
  'attention',
  'inspection checklist result changes persist'
);
select is(
  (select count(*)::integer from public.support_conversations),
  1,
  'IT support can review workspace support conversations'
);
select lives_ok(
  $$insert into public.team_messages (shop_id, sender_user_id, body)
    values ('10000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000011', 'Team update')$$,
  'an active IT support member can send a team message'
);

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
select is(
  (select count(*)::integer from public.team_messages),
  1,
  'active company members can read team messages'
);

set local role postgres;
update public.shop_memberships
set is_active = false
where shop_id = '10000000-0000-4000-8000-000000000011'
  and user_id = '00000000-0000-4000-8000-000000000012';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
select is(
  (select count(*)::integer from public.team_messages),
  0,
  'inactive members cannot read team messages'
);
select throws_ok(
  $$insert into public.team_messages (shop_id, sender_user_id, body)
    values ('10000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000012', 'Should be rejected')$$,
  '42501',
  'new row violates row-level security policy for table "team_messages"',
  'inactive members cannot send team messages'
);

set local role postgres;
select throws_ok(
  $$update public.shop_memberships set role = 'admin'
    where shop_id = '10000000-0000-4000-8000-000000000011'
      and user_id = '00000000-0000-4000-8000-000000000013'$$,
  'P0001',
  'The company must retain at least one active owner',
  'the database prevents demoting the last active owner'
);

set local role anon;
select * from finish();
rollback;
