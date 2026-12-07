create function public.create_issued_invoice(
  target_shop_id uuid,
  target_customer_id uuid,
  item_description text,
  item_quantity numeric,
  item_unit_price numeric,
  invoice_due_at timestamptz
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  created_invoice_id uuid;
begin
  if item_quantity <= 0 or item_unit_price <= 0 then
    raise exception 'Invoice quantity and unit price must be greater than zero';
  end if;
  if length(trim(item_description)) = 0 then
    raise exception 'Invoice line description is required';
  end if;

  insert into public.invoices (
    shop_id,
    customer_id,
    status,
    currency,
    due_at,
    created_by
  )
  values (
    target_shop_id,
    target_customer_id,
    'draft',
    'ZAR',
    invoice_due_at,
    (select auth.uid())
  )
  returning id into created_invoice_id;

  insert into public.invoice_items (
    shop_id,
    invoice_id,
    description,
    quantity,
    unit_price,
    tax_rate
  )
  values (
    target_shop_id,
    created_invoice_id,
    item_description,
    item_quantity,
    item_unit_price,
    0
  );

  update public.invoices
  set status = 'issued',
      issued_at = now()
  where id = created_invoice_id
    and shop_id = target_shop_id;

  return created_invoice_id;
end;
$$;

revoke all on function public.create_issued_invoice(uuid, uuid, text, numeric, numeric, timestamptz) from public;
grant execute on function public.create_issued_invoice(uuid, uuid, text, numeric, numeric, timestamptz) to authenticated;
