# Supabase backend foundation

## Browser authentication

Set the hosted project URL and browser-safe anon/publishable key in
`supabase-config.js`. Never put a service-role key or other secret in that
file. Public self-signup is disabled for the hosted project; staff accounts
are created by an owner, admin, manager, or supervisor from the Team page.
The `create-company-user` Edge Function sends an invitation and assigns the
selected company role. Owners and other authorized administrators can also
add an existing Supabase account to their company without sending a duplicate
invitation.
Company owners, admins, managers, and supervisors can change eligible active
members' roles from the Team page. Only the owner can assign or edit owner
accounts, and an owner may change their own role or remove their own workspace
access only when another active owner remains. The database prevents removing
or demoting the last active owner. Owners, admins, and IT support can assign
admin and IT support roles. The owner can restrict a member's visible pages
within that member's role; page restrictions do not grant database permissions
outside the role's existing row-level security policies. A changed work/login
email is stored as pending. The target user must sign in and request the
Supabase verification email; only confirmation changes the login email and
company membership. The owner can remove and restore non-owner workspace
access. This retains accounts and historical company records; inactive
memberships no longer authorize access.
The Advertising role receives a limited app view with a public website link and
share/copy controls. It does not grant workshop records, website editing, or
publishing access.
If the page-access migration is not yet applied, the app falls back to the
member's role permissions and hides per-user page controls until the database
is updated.

Owners, admins, and IT support can edit operational customers, vehicles, job
cards, inventory catalog details, open purchase orders, and inspection records.
Stock quantities remain ledger-controlled through inventory movements and
purchase-order receiving. Invoice/payment and payroll permissions are
unchanged; payroll remains restricted to owners and HR. IT support has access
to all workspace pages, but restricted finance pages explain their existing
role boundaries. The IT Support page manages shared app themes, fonts, and
published website content.

The public website reads only published marketing content from `site_content`.
The app and migration use this same table name. If the hosted project reports
that it cannot find `public.site_content`, apply
`20261204130000_add_it_support_site_management.sql`; the app can still load
the authenticated workshop workspace while website settings are unavailable.
IT support, owners, and admins can edit this content and upload public photos,
videos, and company logos to the `website-media` bucket. The editor supports
three layout presets, text and service editing, YouTube/Vimeo embeds, and MP4,
WebM, or Ogg uploads. Logo uploads accept JPEG, PNG, WebP, GIF, or AVIF up to
5 MB. Uploaded media is publicly readable; only publish material intended for
public viewing. The bundled public site also has original starter copy and
three sample vehicle/workshop photos in `website-assets/`; the Pages workflow
publishes those files with the website. Replace the sample content and add
confirmed business contact details before advertising the site.

Company account administration uses Supabase Auth invitations, role
assignments, and password-reset emails. Creating, editing, changing roles or
page access, and removing or restoring workspace access requires the acting
user's current password. The owner can access every workspace page, including
confidential HR & Payroll, Admin insights, and Website & IT. Payroll data
remains restricted to owners and HR through database row-level security.
Passwords, password hashes, and authentication tokens are not readable
through the app and must never be exposed to administrators or the public
website. Workspace controls do not disable the app's security policies.

Staff can start a support chat from the app sidebar. Owners, admins, managers,
supervisors, and IT support can review and reply to those chats from Admin
insights, log one ticket per conversation, and update its status. The requester
can see the linked ticket and status in the same chat. Apply
`20261207050000_add_support_chat_tickets.sql` before using this feature; row
level security limits conversations and tickets to their requester and
authorized company administrators.

Active company members can use the shared Team chat from the app sidebar.
Messages are visible only to active members of that same company and cannot be
edited or deleted through the app. Apply
`20261208170000_add_team_chat.sql` before using the feature; the migration
enables row-level security and adds the messages table to Supabase Realtime
when that publication is available.

The initial owner invitation was sent to the address provided by the company
owner. Its one-time bootstrap function and temporary secret were removed after
use. Invitees set a password from the invitation link. The local Auth config
targets
`https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/app.html` and
the project Pages path, with `http://localhost:3000/**` retained for local
development. Apply the config to hosted Supabase before relying on sign-in at
the published URL.

The migrations create the workshop database model, tenant-isolated row-level
security policies, inventory movement controls, invoice-total calculations,
payment-state constraints, and an invoice payment summary view. Purchase
orders are tenant-scoped and receiving updates stock through immutable
inventory movements. Inspections save a template, each checklist result, and
completion status. Job completion timestamps support average and per-job
turnaround reporting; older completed jobs are not backfilled with guessed
timestamps.

PayFast hosted checkout and server-verified ITN handling are implemented, but
remain disabled until a merchant account is configured. The browser never
collects or stores card details. Checkout is enabled only after the Edge
Functions are deployed, the required secrets below are saved in Supabase, and
`payfastCheckoutEnabled` is deliberately changed to `true` in
`supabase-config.js`. A browser return from PayFast is not proof of payment;
only a signature-checked and provider-validated ITN confirms an invoice.

## Apply locally

Install the Supabase CLI, then run:

```sh
supabase start
supabase db reset
```

`db reset` applies the migrations to the local Supabase database. The schema
expects Supabase's `auth` schema, `auth.users` table, `auth.uid()` function,
and `anon`/`authenticated` roles.

Run the database authorization and manual-payment policy tests with:

```sh
supabase test db
```

These tests cover tenant isolation, role-based invoice access, public content
visibility, operational admin/IT edits, verified-email synchronization,
purchase-order receiving/editing, persisted inspection results, job completion
timestamps, pending EFT references, cash confirmation, PayFast checkout
reservation, and payment overage rejection. They do not contact PayFast or
exercise live merchant credentials.

Run the local Edge Function role checks in separate terminals after starting
Supabase locally and serving its functions:

```sh
supabase functions serve --no-verify-jwt
node --test supabase/tests/edge_authorization.integration.mjs
```

The integration test creates disposable local accounts and removes them after
the test. It refuses to run unless the Supabase API URL is localhost.

## Publish on GitHub Pages

The GitHub Actions workflow at `.github/workflows/deploy-pages.yml` publishes
the app and public website as static files when changes are pushed to `main`.
It intentionally packages only browser app files; Supabase migrations, local
project metadata, and other repository files are not included.

After deployment, the public website is
[`https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/`](https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/)
and the staff business app is
[`https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/app.html`](https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/app.html).
The [`links.html` page](https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/links.html)
shows both links. The Pages workflow must copy every browser script referenced
by the HTML; Edge Functions such as `create-company-user` must be deployed
separately to Supabase.

1. Push this project to a GitHub repository on the `main` branch.
2. In repository settings, enable Pages and select GitHub Actions as the
   deployment source.
3. This checkout is configured for
   `https://afrisciconstruction-boop.github.io/Ndlovu-Automotives/app.html`
   and its project Pages path, plus `http://localhost:3000/**` for local work.
   The public repository exists, but Pages is not live until this project is
   pushed to `main` and Pages is enabled. Apply the local Auth config to
   Supabase before inviting staff. Recheck the URLs if the repository owner or
   name changes.
4. Confirm `supabase-config.js` contains only the Supabase project URL and
   browser-safe publishable key. Never add a service-role key there.
5. Apply all database migrations to the production Supabase project before
   staff use the hosted app.

The workflow prepares publication but the site is not live until the
repository is pushed and GitHub Pages is enabled. A custom domain can be
configured in GitHub Pages later.

## Apply to a Supabase project

1. Create a Supabase project and set the Auth Site URL and allowed redirects
   to the deployed app origin.
2. Link this checkout and apply the migrations:

   ```sh
   supabase login
   supabase link --project-ref <project-ref>
   supabase db push --remote
   ```

3. Apply all database migrations, including support chat, website media,
purchase orders, inspections, turnaround tracking, checkout reservation,
`20261208150000_admin_it_operational_edits.sql`,
`20261208160000_add_member_page_access.sql`, and
`20261208170000_add_team_chat.sql`, and
`20261209100000_add_advertising_role.sql`. Deploy the account and role management
functions:

   ```sh
   supabase functions deploy create-company-user --remote
   supabase functions deploy update-company-user-role --remote
   supabase functions deploy set-company-user-access --remote
   ```

4. Create the first shop and owner membership from a trusted server-side
   administrative context. Do not expose the service-role key in the browser.
5. Confirm the migrations ran successfully and the `website-media` bucket
   exists before using the Website & IT editor.

Never put a Supabase service-role key, database password, or PayFast secret in
browser code or commit it to source control.

## Enable PayFast sandbox checkout

1. Create a PayFast merchant account and use sandbox credentials first.
2. In the Supabase Dashboard, add these Edge Function secrets; never put
   merchant credentials or the passphrase in browser code, this repository,
   or chat:
   - `PAYFAST_MERCHANT_ID`
   - `PAYFAST_MERCHANT_KEY`
   - `PAYFAST_PASSPHRASE`
   - `PAYFAST_SANDBOX=true`
   - `PAYFAST_RETURN_URL=https://<owner>.github.io/<repository>/app.html`
   - `PAYFAST_CANCEL_URL=https://<owner>.github.io/<repository>/app.html`
   - `PAYFAST_NOTIFY_URL=https://yhsucorpvbsmyrbsolat.supabase.co/functions/v1/payfast-itn`
3. Deploy `payfast-checkout` and `payfast-itn`. The ITN endpoint is public by
   design and verifies both the PayFast signature and its server-side
   validation response before confirming payments.
4. Test sandbox transactions and confirm invoice balances update only after a
   verified notification. Then set `payfastCheckoutEnabled` to `true` in
   `supabase-config.js` and redeploy the app.
5. Before live use, replace sandbox settings with the merchant's production
   credentials and re-test the full notification and reconciliation flow.

Pending checkouts remain reserved until PayFast reports a terminal result. If
the customer closes the provider page without a notification, reconcile that
transaction with PayFast before starting another checkout for the invoice.

The starter workshop photos were downloaded from Unsplash:
`photo-1486262715619-67b85e0b08d3`,
`photo-1487754180451-c456f719a1fc`, and
`photo-1492144534655-ae79c964c9d7`. They are illustrative only; review the
Unsplash license and replace them with company-owned images where appropriate.

## Production controls still required

- Confirm the configured GitHub Pages URL matches the repository that is
  actually published, then validate sign-in, session expiry, and account
  recovery. Email sign-in is enabled and self-signup remains disabled.
- Select the Supabase backup/PITR plan that meets the business recovery
  requirements, and perform a restore test before launch.
- Confirm VAT and invoice rules before configuring tax rates; the schema does
  not assume a rate.
- Configure and verify PayFast sandbox credentials and URLs before enabling
  online checkout. Leaked-password protection remains unavailable on the
  current plan and must not be bypassed.
- Run the business workflow and access-control tests against a staging
  Supabase project before migrating or entering real records.
