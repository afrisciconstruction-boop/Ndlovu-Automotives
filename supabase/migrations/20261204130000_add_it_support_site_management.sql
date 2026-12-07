drop policy if exists "Company administrators can read memberships" on public.shop_memberships;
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

create table if not exists public.site_content (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  is_published boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.site_content enable row level security;

create policy "Public can read published site content"
on public.site_content
for select to anon, authenticated using (is_published);

create policy "IT and company admins can manage site content"
on public.site_content
for all to authenticated
using (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]))
with check (public.has_shop_role(shop_id, array['owner', 'admin', 'it_support']::public.workshop_role[]));

grant select on public.site_content to anon, authenticated;
grant insert, update on public.site_content to authenticated;
grant usage on schema public to anon;

create trigger site_content_set_updated_at
before update on public.site_content
for each row execute function public.set_updated_at();

insert into storage.buckets (id, name, public)
values ('website-media', 'website-media', true)
on conflict (id) do update set public = excluded.public;

create policy "Public can read website media"
on storage.objects
for select to anon, authenticated
using (bucket_id = 'website-media');

create policy "IT and company admins can upload website media"
on storage.objects
for insert to authenticated
with check (
  bucket_id = 'website-media'
  and public.has_shop_role(
    (storage.foldername(name))[1]::uuid,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  )
);

create policy "IT and company admins can update website media"
on storage.objects
for update to authenticated
using (
  bucket_id = 'website-media'
  and public.has_shop_role(
    (storage.foldername(name))[1]::uuid,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  )
)
with check (
  bucket_id = 'website-media'
  and public.has_shop_role(
    (storage.foldername(name))[1]::uuid,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  )
);

create policy "IT and company admins can delete website media"
on storage.objects
for delete to authenticated
using (
  bucket_id = 'website-media'
  and public.has_shop_role(
    (storage.foldername(name))[1]::uuid,
    array['owner', 'admin', 'it_support']::public.workshop_role[]
  )
);
