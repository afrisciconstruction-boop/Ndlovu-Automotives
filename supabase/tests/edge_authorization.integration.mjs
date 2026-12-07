import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";

const local = JSON.parse(execFileSync("npx", [
  "--yes",
  "supabase@3.5.0",
  "status",
  "--output",
  "json",
], { encoding: "utf8" }));

if (!/^https?:\/\/(127\.0\.0\.1|localhost):/.test(local.API_URL)) {
  throw new Error("Authorization integration tests must run against the local Supabase stack.");
}

const databaseContainer = "supabase_db_ndlovu-automotives";
const shopId = randomUUID();
const password = `Local-Test-${randomUUID()}!`;
const users = [];

async function createUser(label) {
  const email = `test-${label}-${randomUUID()}@example.test`;
  const response = await fetch(`${local.API_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: local.SERVICE_ROLE_KEY,
      Authorization: `Bearer ${local.SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  const result = await response.json();
  assert.equal(response.ok, true, `Could not create local ${label} test user.`);
  const user = { id: result.id, email };
  assert.match(user.id, /^[0-9a-f-]{36}$/i);
  users.push(user);
  return user;
}

function signIn(user) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({
    aud: "authenticated",
    role: "authenticated",
    sub: user.id,
    email: user.email,
    iat: issuedAt,
    exp: issuedAt + 3600,
    iss: "supabase-demo",
  });
  const signature = createHmac("sha256", local.JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

async function invokeFunction(name, token, body) {
  const response = await fetch(`${local.API_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      apikey: local.ANON_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function runSql(sql) {
  execFileSync("docker", [
    "exec",
    databaseContainer,
    "psql",
    "-X",
    "-q",
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    sql,
  ], { stdio: "ignore" });
}

test("company user functions enforce the role authority matrix", async (t) => {
  t.after(async () => {
    runSql(`delete from public.shops where id = '${shopId}'`);
    for (const user of users) {
      await fetch(`${local.API_URL}/auth/v1/admin/users/${user.id}`, {
        method: "DELETE",
        headers: {
          apikey: local.SERVICE_ROLE_KEY,
          Authorization: `Bearer ${local.SERVICE_ROLE_KEY}`,
        },
      });
    }
  });

  const owner = await createUser("owner");
  const it = await createUser("it");
  const technician = await createUser("technician");
  const target = await createUser("target");
  const ownerTarget = await createUser("owner-target");
  const existing = await createUser("existing");
  const unattached = await createUser("unattached");

  runSql(`
    insert into public.shops (id, name) values ('${shopId}', 'Authorization Test Workshop');
    insert into public.shop_memberships (shop_id, user_id, role) values
      ('${shopId}', '${owner.id}', 'owner'),
      ('${shopId}', '${it.id}', 'it_support'),
      ('${shopId}', '${technician.id}', 'technician'),
      ('${shopId}', '${target.id}', 'technician'),
      ('${shopId}', '${ownerTarget.id}', 'owner');
  `);

  const ownerToken = await signIn(owner);
  const itToken = await signIn(it);
  const technicianToken = await signIn(technician);
  const unattachedToken = await signIn(unattached);

  const created = await invokeFunction("create-company-user", itToken, {
    shopId,
    fullName: "Updated Test Member",
    email: existing.email,
    role: "supervisor",
    redirectTo: local.API_URL,
  });
  assert.equal(created.status, 200, `User creation failed: ${JSON.stringify(created.body)}`);
  assert.equal(created.body.userId, existing.id);

  const itCannotCreateOwner = await invokeFunction("create-company-user", itToken, {
    shopId,
    fullName: "Unattached Test User",
    email: unattached.email,
    role: "owner",
  });
  assert.equal(itCannotCreateOwner.status, 400);

  const technicianCannotCreate = await invokeFunction("create-company-user", technicianToken, {
    shopId,
    fullName: "Unattached Test User",
    email: unattached.email,
    role: "technician",
  });
  assert.equal(technicianCannotCreate.status, 400);

  const itCanEditNonOwner = await invokeFunction("update-company-user-role", itToken, {
    shopId,
    userId: target.id,
    fullName: "Updated Test Member",
    role: "admin",
  });
  assert.equal(itCanEditNonOwner.status, 200);

  const itCannotAssignOwner = await invokeFunction("update-company-user-role", itToken, {
    shopId,
    userId: target.id,
    role: "owner",
  });
  assert.equal(itCannotAssignOwner.status, 400);

  const itCannotEditOwner = await invokeFunction("update-company-user-role", itToken, {
    shopId,
    userId: ownerTarget.id,
    role: "technician",
  });
  assert.equal(itCannotEditOwner.status, 400);

  const itCannotChangeOwnRole = await invokeFunction("update-company-user-role", itToken, {
    shopId,
    userId: it.id,
    role: "technician",
  });
  assert.equal(itCannotChangeOwnRole.status, 400);

  const technicianCannotEdit = await invokeFunction("update-company-user-role", technicianToken, {
    shopId,
    userId: target.id,
    role: "manager",
  });
  assert.equal(technicianCannotEdit.status, 400);

  const nonMemberCannotEdit = await invokeFunction("update-company-user-role", unattachedToken, {
    shopId,
    userId: target.id,
    role: "manager",
  });
  assert.equal(nonMemberCannotEdit.status, 400);

  const ownerCanAssignOwner = await invokeFunction("update-company-user-role", ownerToken, {
    shopId,
    userId: target.id,
    role: "owner",
  });
  assert.equal(ownerCanAssignOwner.status, 200);
});
