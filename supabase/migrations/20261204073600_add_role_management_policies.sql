create policy "Company administrators can read memberships"
on public.shop_memberships
for select to authenticated using (
  public.has_shop_role(shop_id, array[
    'owner',
    'admin',
    'manager',
    'supervisor',
    'it_support'
  ]::public.workshop_role[])
);
