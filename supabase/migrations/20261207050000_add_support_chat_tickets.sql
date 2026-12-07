create table public.support_conversations (
  id uuid primary key default extensions.gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  created_by_user_id uuid not null,
  subject text not null check (length(trim(subject)) between 1 and 160),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, id),
  foreign key (shop_id, created_by_user_id)
    references public.shop_memberships(shop_id, user_id) on delete cascade
);

create table public.support_messages (
  id uuid primary key default extensions.gen_random_uuid(),
  shop_id uuid not null,
  conversation_id uuid not null,
  sender_user_id uuid not null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (shop_id, conversation_id)
    references public.support_conversations(shop_id, id) on delete cascade,
  foreign key (shop_id, sender_user_id)
    references public.shop_memberships(shop_id, user_id) on delete cascade
);

create table public.support_tickets (
  id uuid primary key default extensions.gen_random_uuid(),
  shop_id uuid not null,
  conversation_id uuid not null,
  title text not null check (length(trim(title)) between 1 and 160),
  description text not null check (length(trim(description)) between 1 and 4000),
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  created_by_user_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, conversation_id),
  foreign key (shop_id, conversation_id)
    references public.support_conversations(shop_id, id) on delete cascade,
  foreign key (shop_id, created_by_user_id)
    references public.shop_memberships(shop_id, user_id) on delete cascade
);

create index support_conversations_shop_created_idx
  on public.support_conversations(shop_id, created_at desc);
create index support_messages_conversation_created_idx
  on public.support_messages(shop_id, conversation_id, created_at);
create index support_tickets_shop_status_idx
  on public.support_tickets(shop_id, status, created_at desc);

alter table public.support_conversations enable row level security;
alter table public.support_messages enable row level security;
alter table public.support_tickets enable row level security;

create policy "Members can create support conversations"
on public.support_conversations for insert to authenticated
with check (
  created_by_user_id = (select auth.uid())
  and public.is_shop_member(shop_id)
);
create policy "Requesters and administrators can read support conversations"
on public.support_conversations for select to authenticated
using (
  (created_by_user_id = (select auth.uid()) and public.is_shop_member(shop_id))
  or public.has_shop_role(shop_id, array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[])
);

create policy "Conversation participants can read support messages"
on public.support_messages for select to authenticated
using (
  exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_messages.shop_id
      and conversation.id = support_messages.conversation_id
      and (
        conversation.created_by_user_id = (select auth.uid())
        or public.has_shop_role(
          conversation.shop_id,
          array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
        )
      )
  )
);
create policy "Participants can send support messages"
on public.support_messages for insert to authenticated
with check (
  sender_user_id = (select auth.uid())
  and exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_messages.shop_id
      and conversation.id = support_messages.conversation_id
      and conversation.status = 'open'
      and (
        conversation.created_by_user_id = (select auth.uid())
        or public.has_shop_role(
          conversation.shop_id,
          array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
        )
      )
  )
);

create policy "Requesters and administrators can read support tickets"
on public.support_tickets for select to authenticated
using (
  exists (
    select 1 from public.support_conversations conversation
    where conversation.shop_id = support_tickets.shop_id
      and conversation.id = support_tickets.conversation_id
      and (
        conversation.created_by_user_id = (select auth.uid())
        or public.has_shop_role(
          conversation.shop_id,
          array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
        )
      )
  )
);
create policy "Administrators can log support tickets"
on public.support_tickets for insert to authenticated
with check (
  created_by_user_id = (select auth.uid())
  and public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
  )
);
create policy "Administrators can update support ticket status"
on public.support_tickets for update to authenticated
using (
  public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
  )
)
with check (
  public.has_shop_role(
    shop_id,
    array['owner', 'admin', 'manager', 'supervisor']::public.workshop_role[]
  )
);

create trigger support_conversations_set_updated_at
before update on public.support_conversations
for each row execute function public.set_updated_at();
create trigger support_tickets_set_updated_at
before update on public.support_tickets
for each row execute function public.set_updated_at();

create function public.touch_support_conversation_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.support_conversations
  set updated_at = now()
  where shop_id = new.shop_id and id = new.conversation_id;
  return new;
end;
$$;
revoke all on function public.touch_support_conversation_updated_at() from public, anon, authenticated;
create trigger support_messages_touch_conversation
after insert on public.support_messages
for each row execute function public.touch_support_conversation_updated_at();

grant select, insert on public.support_conversations to authenticated;
grant select, insert on public.support_messages to authenticated;
grant select, insert on public.support_tickets to authenticated;
grant update (status) on public.support_tickets to authenticated;
