create function public.create_payfast_payment(target_shop_id uuid, target_invoice_id uuid)
returns table (payment_id uuid, payment_amount numeric(12,2), payment_currency char(3), customer_email text, customer_name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_invoice public.invoices%rowtype;
  confirmed_total numeric(12,2);
  new_payment_id uuid := extensions.gen_random_uuid();
begin
  if not public.has_shop_role(
    target_shop_id,
    array['owner', 'admin', 'manager', 'accounts']::public.workshop_role[]
  ) then
    raise exception 'You are not allowed to start checkout for this workshop'
      using errcode = '42501';
  end if;

  select * into target_invoice
  from public.invoices invoice
  where invoice.id = target_invoice_id
    and invoice.shop_id = target_shop_id
  for update;
  if not found or target_invoice.status not in ('issued', 'partially_paid') then
    raise exception 'Only issued invoices with a balance can be paid online';
  end if;
  if target_invoice.currency <> 'ZAR' then
    raise exception 'Online checkout currently supports ZAR invoices only';
  end if;

  if exists (
    select 1 from public.payments payment
    where payment.invoice_id = target_invoice_id
      and payment.shop_id = target_shop_id
      and payment.provider = 'payfast'
      and payment.status = 'pending'
  ) then
    raise exception 'A checkout is already in progress for this invoice';
  end if;

  select coalesce(sum(payment.amount), 0)::numeric(12,2) into confirmed_total
  from public.payments payment
  where payment.invoice_id = target_invoice_id and payment.status = 'confirmed';
  if confirmed_total >= target_invoice.total then
    raise exception 'This invoice has no remaining balance';
  end if;

  return query
  insert into public.payments (
    id, shop_id, invoice_id, provider, provider_reference, status, amount, currency
  )
  values (
    new_payment_id,
    target_shop_id,
    target_invoice_id,
    'payfast',
    new_payment_id::text,
    'pending',
    target_invoice.total - confirmed_total,
    target_invoice.currency
  )
  returning
    id,
    amount,
    currency,
    (select customer.email from public.customers customer
      where customer.id = target_invoice.customer_id and customer.shop_id = target_shop_id),
    (select customer.full_name from public.customers customer
      where customer.id = target_invoice.customer_id and customer.shop_id = target_shop_id);
end;
$$;

revoke all on function public.create_payfast_payment(uuid, uuid) from public;
grant execute on function public.create_payfast_payment(uuid, uuid) to authenticated;
