create table public.team_messages (
  id uuid primary key default extensions.gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  sender_user_id uuid not null,
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (shop_id, sender_user_id)
    references public.shop_memberships(shop_id, user_id) on delete cascade
);

create index team_messages_shop_created_idx
  on public.team_messages(shop_id, created_at desc);

alter table public.team_messages enable row level security;

create policy "Active company members can read team messages"
on public.team_messages for select to authenticated
using (public.is_shop_member(shop_id));

create policy "Active company members can send their own team messages"
on public.team_messages for insert to authenticated
with check (
  sender_user_id = (select auth.uid())
  and public.is_shop_member(shop_id)
);

revoke all on public.team_messages from public, anon, authenticated;
grant select, insert on public.team_messages to authenticated;

do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'team_messages'
  ) then
    execute 'alter publication supabase_realtime add table public.team_messages';
  end if;
end;
$$;
