alter type public.workshop_role add value if not exists 'hr';

create table public.payroll_records (
  id uuid primary key default extensions.gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  employee_name text not null check (length(trim(employee_name)) between 1 and 120),
  period_start date not null,
  period_end date not null check (period_end >= period_start),
  basic_salary numeric(12,2) not null check (basic_salary >= 0),
  allowances numeric(12,2) not null default 0 check (allowances >= 0),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  net_salary numeric(12,2) generated always as (basic_salary + allowances - deductions) stored,
  status text not null default 'draft' check (status in ('draft', 'paid')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index payroll_records_shop_period_idx
  on public.payroll_records(shop_id, period_end desc);

alter table public.payroll_records enable row level security;

create policy "HR can read payroll records" on public.payroll_records
for select to authenticated
using (public.has_shop_role(shop_id, array['hr']::public.workshop_role[]));

create policy "HR can create payroll records" on public.payroll_records
for insert to authenticated
with check (public.has_shop_role(shop_id, array['hr']::public.workshop_role[]));

create policy "HR can update payroll records" on public.payroll_records
for update to authenticated
using (public.has_shop_role(shop_id, array['hr']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['hr']::public.workshop_role[]));

create policy "HR can delete payroll records" on public.payroll_records
for delete to authenticated
using (public.has_shop_role(shop_id, array['hr']::public.workshop_role[]));

grant select, insert, update, delete on public.payroll_records to authenticated;
