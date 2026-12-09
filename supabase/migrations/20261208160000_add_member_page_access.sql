alter table public.shop_memberships
  add column allowed_pages text[];

alter table public.shop_memberships
  add constraint shop_memberships_allowed_pages_valid
  check (
    allowed_pages is null
    or (
      cardinality(allowed_pages) > 0
      and 'overview' = any(allowed_pages)
      and allowed_pages <@ array[
        'overview', 'jobs', 'customers', 'inventory', 'invoices', 'team',
        'inspections', 'reports', 'hr', 'admin', 'it-support'
      ]::text[]
    )
  );
