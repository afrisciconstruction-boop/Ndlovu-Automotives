alter table public.shop_memberships
  add column is_active boolean not null default true;

create or replace function public.is_shop_member(target_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_memberships membership
    where membership.shop_id = target_shop_id
      and membership.user_id = (select auth.uid())
      and membership.is_active
  );
$$;

create or replace function public.has_shop_role(
  target_shop_id uuid,
  allowed_roles public.workshop_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.shop_memberships membership
    where membership.shop_id = target_shop_id
      and membership.user_id = (select auth.uid())
      and membership.is_active
      and membership.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_shop_member(uuid) from public, anon, authenticated;
revoke all on function public.has_shop_role(uuid, public.workshop_role[]) from public, anon, authenticated;
grant execute on function public.is_shop_member(uuid) to authenticated;
grant execute on function public.has_shop_role(uuid, public.workshop_role[]) to authenticated;

drop policy if exists "HR can read payroll records" on public.payroll_records;
drop policy if exists "HR can create payroll records" on public.payroll_records;
drop policy if exists "HR can update payroll records" on public.payroll_records;
drop policy if exists "HR can delete payroll records" on public.payroll_records;

create policy "HR and owners can read payroll records" on public.payroll_records
for select to authenticated
using (public.has_shop_role(shop_id, array['hr', 'owner']::public.workshop_role[]));

create policy "HR and owners can create payroll records" on public.payroll_records
for insert to authenticated
with check (public.has_shop_role(shop_id, array['hr', 'owner']::public.workshop_role[]));

create policy "HR and owners can update payroll records" on public.payroll_records
for update to authenticated
using (public.has_shop_role(shop_id, array['hr', 'owner']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['hr', 'owner']::public.workshop_role[]));

create policy "HR and owners can delete payroll records" on public.payroll_records
for delete to authenticated
using (public.has_shop_role(shop_id, array['hr', 'owner']::public.workshop_role[]));
