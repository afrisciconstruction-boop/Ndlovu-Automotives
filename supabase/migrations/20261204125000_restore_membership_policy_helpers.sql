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
      and membership.role = any(allowed_roles)
  );
$$;

revoke all on function public.is_shop_member(uuid) from public, anon, authenticated;
revoke all on function public.has_shop_role(uuid, public.workshop_role[]) from public, anon, authenticated;
grant execute on function public.is_shop_member(uuid) to authenticated;
grant execute on function public.has_shop_role(uuid, public.workshop_role[]) to authenticated;
