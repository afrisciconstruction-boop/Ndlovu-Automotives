create function public.guard_competing_payment_during_payfast_checkout()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'confirmed'
    and new.provider <> 'payfast'
    and exists (
      select 1
      from public.payments pending_payment
      where pending_payment.shop_id = new.shop_id
        and pending_payment.invoice_id = new.invoice_id
        and pending_payment.provider = 'payfast'
        and pending_payment.status = 'pending'
        and pending_payment.id <> new.id
    ) then
    raise exception 'An online checkout is in progress for this invoice';
  end if;
  return new;
end;
$$;

create trigger payments_checkout_reservation_guard
before insert or update of status on public.payments
for each row execute function public.guard_competing_payment_during_payfast_checkout();
