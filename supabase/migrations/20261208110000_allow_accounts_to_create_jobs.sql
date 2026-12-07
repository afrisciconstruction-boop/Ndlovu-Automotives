drop policy "Staff can create jobs" on public.job_cards;
create policy "Staff can create jobs" on public.job_cards
for insert to authenticated with check (
  public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor', 'technician', 'accounts']::public.workshop_role[]
  )
);
