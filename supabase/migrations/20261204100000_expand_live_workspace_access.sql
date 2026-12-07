drop policy "Staff can add customers" on public.customers;
create policy "Staff can add customers" on public.customers
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Staff can update customers" on public.customers;
create policy "Staff can update customers" on public.customers
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Managers can delete customers" on public.customers;
create policy "Managers can delete customers" on public.customers
for delete to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);

drop policy "Staff can add vehicles" on public.vehicles;
create policy "Staff can add vehicles" on public.vehicles
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Staff can update vehicles" on public.vehicles;
create policy "Staff can update vehicles" on public.vehicles
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Managers can delete vehicles" on public.vehicles;
create policy "Managers can delete vehicles" on public.vehicles
for delete to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);

drop policy "Staff can create jobs" on public.job_cards;
create policy "Staff can create jobs" on public.job_cards
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Staff can update jobs" on public.job_cards;
create policy "Staff can update jobs" on public.job_cards
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);
drop policy "Managers can delete jobs" on public.job_cards;
create policy "Managers can delete jobs" on public.job_cards
for delete to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);

drop policy "Managers can add inventory" on public.inventory_items;
create policy "Managers can add inventory" on public.inventory_items
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);
drop policy "Managers can update inventory" on public.inventory_items;
create policy "Managers can update inventory" on public.inventory_items
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);
drop policy "Managers can delete inventory" on public.inventory_items;
create policy "Managers can delete inventory" on public.inventory_items
for delete to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);
drop policy "Staff can create inventory movements" on public.inventory_movements;
create policy "Staff can create inventory movements" on public.inventory_movements
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'technician']::public.workshop_role[])
);

drop policy "Accounts and managers can read invoices" on public.invoices;
create policy "Accounts and managers can read invoices" on public.invoices
for select to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Accounts and managers can create invoices" on public.invoices;
create policy "Accounts and managers can create invoices" on public.invoices
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Accounts and managers can update invoices" on public.invoices;
create policy "Accounts and managers can update invoices" on public.invoices
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Owners can delete draft invoices" on public.invoices;
create policy "Owners can delete draft invoices" on public.invoices
for delete to authenticated using (
  status = 'draft' and public.has_shop_role(shop_id, array['owner', 'admin']::public.workshop_role[])
);

drop policy "Accounts and managers can read invoice items" on public.invoice_items;
create policy "Accounts and managers can read invoice items" on public.invoice_items
for select to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Accounts and managers can add invoice items" on public.invoice_items;
create policy "Accounts and managers can add invoice items" on public.invoice_items
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Accounts and managers can update invoice items" on public.invoice_items;
create policy "Accounts and managers can update invoice items" on public.invoice_items
for update to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
)
with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
drop policy "Accounts and managers can delete invoice items" on public.invoice_items;
create policy "Accounts and managers can delete invoice items" on public.invoice_items
for delete to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);

drop policy "Accounts and managers can read payments" on public.payments;
create policy "Accounts and managers can read payments" on public.payments
for select to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
);
create policy "Accounts and managers can record payments" on public.payments
for insert to authenticated with check (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor', 'accounts']::public.workshop_role[])
  and (
    status = 'pending'
    or (status = 'confirmed' and provider = 'cash')
  )
);
grant insert on public.payments to authenticated;

drop policy "Managers can read audit log" on public.audit_log;
create policy "Managers can read audit log" on public.audit_log
for select to authenticated using (
  public.has_shop_role(shop_id, array['owner', 'admin', 'manager']::public.workshop_role[])
);
