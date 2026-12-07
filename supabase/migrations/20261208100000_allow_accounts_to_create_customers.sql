drop policy "Staff can add customers" on public.customers;
create policy "Staff can add customers" on public.customers
for insert to authenticated with check (
  public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor', 'technician', 'accounts']::public.workshop_role[]
  )
);

drop policy "Staff can add vehicles" on public.vehicles;
create policy "Staff can add vehicles" on public.vehicles
for insert to authenticated with check (
  public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor', 'technician', 'accounts']::public.workshop_role[]
  )
);
