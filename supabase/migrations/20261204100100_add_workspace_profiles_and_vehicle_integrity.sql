alter table public.shop_memberships
  add column if not exists display_name text,
  add column if not exists work_email text;

update public.shop_memberships membership
set display_name = coalesce(nullif(user_record.raw_user_meta_data ->> 'full_name', ''), user_record.email),
    work_email = user_record.email
from auth.users user_record
where user_record.id = membership.user_id
  and (membership.display_name is null or membership.work_email is null);

alter table public.vehicles
  add constraint vehicles_id_customer_shop_unique unique (id, customer_id, shop_id);

alter table public.job_cards
  add constraint job_cards_vehicle_customer_shop_fkey
  foreign key (vehicle_id, customer_id, shop_id)
  references public.vehicles (id, customer_id, shop_id);

drop policy "Company administrators can read memberships" on public.shop_memberships;
create policy "Company administrators can read memberships"
on public.shop_memberships
for select to authenticated using (
  public.has_shop_role(shop_id, array[
    'owner',
    'admin',
    'manager',
    'supervisor'
  ]::public.workshop_role[])
);
