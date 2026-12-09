alter table public.shop_memberships
  add column pending_work_email text;

create policy "IT support can add customers"
on public.customers for insert to authenticated
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can update customers"
on public.customers for update to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create policy "IT support can add vehicles"
on public.vehicles for insert to authenticated
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can update vehicles"
on public.vehicles for update to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create policy "IT support can add job cards"
on public.job_cards for insert to authenticated
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can update job cards"
on public.job_cards for update to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create policy "IT support can add inventory items"
on public.inventory_items for insert to authenticated
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can update inventory items"
on public.inventory_items for update to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can record inventory movements"
on public.inventory_movements for insert to authenticated
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create policy "Company admins can update purchase orders"
on public.purchase_orders for update to authenticated
using (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]));
create policy "Company admins can update purchase order items"
on public.purchase_order_items for update to authenticated
using (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]));
grant update on public.purchase_orders, public.purchase_order_items to authenticated;

create function public.update_purchase_order(
  target_shop_id uuid,
  target_order_id uuid,
  target_supplier_name text,
  target_notes text,
  requested_items jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_status text;
  requested_item jsonb;
  target_item_id uuid;
  target_quantity integer;
  target_unit_cost numeric;
  order_item public.purchase_order_items%rowtype;
  requested_count integer := 0;
  order_item_count integer;
begin
  if not public.has_shop_role(
    target_shop_id,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  ) then
    raise exception 'You are not allowed to edit purchase orders for this workshop'
      using errcode = '42501';
  end if;
  if length(trim(coalesce(target_supplier_name, ''))) not between 1 and 200 then
    raise exception 'Supplier name must be between 1 and 200 characters';
  end if;
  if jsonb_typeof(requested_items) is distinct from 'array' then
    raise exception 'Purchase order items must be provided as an array';
  end if;

  select purchase_order.status into target_status
  from public.purchase_orders purchase_order
  where purchase_order.id = target_order_id
    and purchase_order.shop_id = target_shop_id
  for update;
  if not found then
    raise exception 'Purchase order does not belong to this workshop';
  end if;
  if target_status in ('received', 'cancelled') then
    raise exception 'Received or cancelled purchase orders cannot be edited';
  end if;

  select count(*) into order_item_count
  from public.purchase_order_items item
  where item.purchase_order_id = target_order_id
    and item.shop_id = target_shop_id;
  if order_item_count = 0 or jsonb_array_length(requested_items) <> order_item_count then
    raise exception 'All existing purchase order items must be included';
  end if;
  if (
    select count(distinct value ->> 'item_id')
    from jsonb_array_elements(requested_items)
  ) <> order_item_count then
    raise exception 'Each purchase order item must be included exactly once';
  end if;

  for requested_item in select value from jsonb_array_elements(requested_items)
  loop
    target_item_id := (requested_item ->> 'item_id')::uuid;
    target_quantity := (requested_item ->> 'quantity')::integer;
    target_unit_cost := (requested_item ->> 'unit_cost')::numeric;
    select * into order_item
    from public.purchase_order_items item
    where item.id = target_item_id
      and item.purchase_order_id = target_order_id
      and item.shop_id = target_shop_id
    for update;
    if not found then
      raise exception 'A purchase order item does not belong to this order';
    end if;
    if target_quantity < order_item.quantity_received
      or target_quantity < 1
      or target_quantity > 1000000
      or target_unit_cost < 0 then
      raise exception 'Order quantities cannot be below received stock, and costs cannot be negative';
    end if;

    update public.purchase_order_items
    set quantity_ordered = target_quantity,
        unit_cost = target_unit_cost
    where id = target_item_id
      and shop_id = target_shop_id;
    requested_count := requested_count + 1;
  end loop;
  if requested_count <> order_item_count then
    raise exception 'All existing purchase order items must be included';
  end if;

  update public.purchase_orders
  set supplier_name = trim(target_supplier_name),
      notes = nullif(trim(target_notes), ''),
      status = case
        when not exists (
          select 1 from public.purchase_order_items item
          where item.purchase_order_id = target_order_id
            and item.shop_id = target_shop_id
            and item.quantity_received < item.quantity_ordered
        ) then 'received'
        when exists (
          select 1 from public.purchase_order_items item
          where item.purchase_order_id = target_order_id
            and item.shop_id = target_shop_id
            and item.quantity_received > 0
        ) then 'partially_received'
        else 'ordered'
      end
  where id = target_order_id
    and shop_id = target_shop_id;
end;
$$;

revoke all on function public.update_purchase_order(uuid, uuid, text, text, jsonb) from public;
grant execute on function public.update_purchase_order(uuid, uuid, text, text, jsonb) to authenticated;

create policy "Company admins can update inspection runs"
on public.inspection_runs for update to authenticated
using (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]));
create policy "Company admins can update inspection results"
on public.inspection_results for update to authenticated
using (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]));
create policy "Company admins can edit inspection templates"
on public.inspection_templates for update to authenticated
using (public.has_shop_role(shop_id, array['admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['admin', 'it_support']::public.workshop_role[]));
create policy "Company admins can edit inspection template items"
on public.inspection_template_items for update to authenticated
using (public.has_shop_role(shop_id, array['admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['admin', 'it_support']::public.workshop_role[]));

create function public.update_inspection_run(
  target_shop_id uuid,
  target_run_id uuid,
  inspection_notes text,
  result_items jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_template_id uuid;
  result_item jsonb;
  target_item_id uuid;
  target_result text;
  expected_item_count integer;
  updated_count integer := 0;
begin
  if not public.has_shop_role(
    target_shop_id,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  ) then
    raise exception 'You are not allowed to edit inspections for this workshop'
      using errcode = '42501';
  end if;
  if jsonb_typeof(result_items) is distinct from 'array' then
    raise exception 'Inspection results must be provided as an array';
  end if;

  select run.template_id into target_template_id
  from public.inspection_runs run
  where run.id = target_run_id
    and run.shop_id = target_shop_id
  for update;
  if not found then
    raise exception 'Inspection does not belong to this workshop';
  end if;
  select count(*) into expected_item_count
  from public.inspection_template_items item
  where item.template_id = target_template_id
    and item.shop_id = target_shop_id;
  if expected_item_count = 0 or jsonb_array_length(result_items) <> expected_item_count then
    raise exception 'Record a result for every inspection checklist item';
  end if;
  if (
    select count(distinct value ->> 'template_item_id')
    from jsonb_array_elements(result_items)
  ) <> expected_item_count then
    raise exception 'Each inspection checklist item must have exactly one result';
  end if;

  for result_item in select value from jsonb_array_elements(result_items)
  loop
    target_item_id := (result_item ->> 'template_item_id')::uuid;
    target_result := result_item ->> 'result';
    if target_result not in ('pass', 'attention', 'fail', 'not_applicable')
      or not exists (
        select 1 from public.inspection_template_items item
        where item.id = target_item_id
          and item.template_id = target_template_id
          and item.shop_id = target_shop_id
      ) then
      raise exception 'Inspection results must match the saved template';
    end if;

    update public.inspection_results
    set result = target_result,
        notes = nullif(trim(result_item ->> 'notes'), '')
    where inspection_run_id = target_run_id
      and template_item_id = target_item_id
      and shop_id = target_shop_id;
    if not found then
      raise exception 'A saved inspection result could not be found';
    end if;
    updated_count := updated_count + 1;
  end loop;
  if updated_count <> expected_item_count then
    raise exception 'Record a result for every inspection checklist item';
  end if;

  update public.inspection_runs
  set notes = nullif(trim(inspection_notes), '')
  where id = target_run_id
    and shop_id = target_shop_id;
end;
$$;

revoke all on function public.update_inspection_run(uuid, uuid, text, jsonb) from public;
grant execute on function public.update_inspection_run(uuid, uuid, text, jsonb) to authenticated;

create policy "IT support can read all support conversations"
on public.support_conversations for select to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));
create policy "IT support can read support messages"
on public.support_messages for select to authenticated
using (
  exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_messages.shop_id
      and conversation.id = support_messages.conversation_id
      and public.has_shop_role(conversation.shop_id, array['it_support']::public.workshop_role[])
  )
);
create policy "IT support can send support messages"
on public.support_messages for insert to authenticated
with check (
  sender_user_id = (select auth.uid())
  and exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_messages.shop_id
      and conversation.id = support_messages.conversation_id
      and conversation.status = 'open'
      and public.has_shop_role(conversation.shop_id, array['it_support']::public.workshop_role[])
  )
);
create policy "IT support can read support tickets"
on public.support_tickets for select to authenticated
using (
  exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_tickets.shop_id
      and conversation.id = support_tickets.conversation_id
      and public.has_shop_role(conversation.shop_id, array['it_support']::public.workshop_role[])
  )
);
create policy "IT support can log support tickets"
on public.support_tickets for insert to authenticated
with check (
  created_by_user_id = (select auth.uid())
  and public.has_shop_role(shop_id, array['it_support']::public.workshop_role[])
);
create policy "IT support can update support tickets"
on public.support_tickets for update to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create policy "IT support can read audit history"
on public.audit_log for select to authenticated
using (public.has_shop_role(shop_id, array['it_support']::public.workshop_role[]));

create or replace function public.sync_membership_email_after_auth_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email and new.email_confirmed_at is not null then
    update public.shop_memberships
    set work_email = new.email,
        pending_work_email = null
    where user_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_membership_email_after_auth_change() from public, anon, authenticated;
drop trigger if exists sync_membership_email_after_auth_change on auth.users;
create trigger sync_membership_email_after_auth_change
after update of email, email_confirmed_at on auth.users
for each row execute function public.sync_membership_email_after_auth_change();

update public.shop_memberships membership
set work_email = user_record.email
from auth.users user_record
where membership.user_id = user_record.id
  and membership.work_email is distinct from user_record.email;

create or replace function public.prevent_removing_last_active_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  other_active_owners integer;
begin
  if old.role = 'owner'
    and (tg_op = 'DELETE' or new.role <> 'owner' or not new.is_active) then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(old.shop_id::text, 0)
    );
    select count(*) into other_active_owners
    from public.shop_memberships membership
    where membership.shop_id = old.shop_id
      and membership.user_id <> old.user_id
      and membership.role = 'owner'
      and membership.is_active;
    if other_active_owners = 0 then
      raise exception 'The company must retain at least one active owner';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_removing_last_active_owner() from public, anon, authenticated;
create trigger prevent_removing_last_active_owner
before update of role, is_active or delete on public.shop_memberships
for each row execute function public.prevent_removing_last_active_owner();

