import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-bootstrap-secret",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const bootstrapSecret = Deno.env.get("INITIAL_OWNER_BOOTSTRAP_SECRET");
    if (!supabaseUrl || !serviceRoleKey || !bootstrapSecret) {
      throw new Error("Initial owner setup is not configured.");
    }
    if (request.headers.get("x-bootstrap-secret") !== bootstrapSecret) {
      throw new Error("Bootstrap secret is invalid.");
    }

    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim();
    if (!email || !fullName) {
      throw new Error("Owner name and email are required.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: existingOwners, error: ownerLookupError } = await adminClient
      .from("shop_memberships")
      .select("id")
      .eq("role", "owner")
      .limit(1);
    if (ownerLookupError) throw ownerLookupError;
    if (existingOwners?.length) {
      throw new Error("An owner account already exists.");
    }

    let shopId: string;
    const { data: existingShops } = await adminClient
      .from("shops")
      .select("id")
      .limit(1);
    if (existingShops?.length) {
      shopId = existingShops[0].id;
    } else {
      const { data: shop, error: shopError } = await adminClient
        .from("shops")
        .insert({ name: "Ndlovu Automotives", currency: "ZAR" })
        .select("id")
        .single();
      if (shopError || !shop) throw shopError || new Error("Could not create the company.");
      shopId = shop.id;
    }

    const { data: users, error: usersError } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (usersError) throw usersError;
    let ownerUser = users.users.find((user) => user.email?.toLowerCase() === email);
    let invitationSent = false;
    if (!ownerUser) {
      const { data: invitation, error: invitationError } =
        await adminClient.auth.admin.inviteUserByEmail(email, {
          data: { full_name: fullName },
          ...(body.redirectTo ? { redirectTo: body.redirectTo } : {}),
        });
      if (invitationError) throw invitationError;
      if (!invitation.user) throw new Error("The owner account could not be created.");
      ownerUser = invitation.user;
      invitationSent = true;
    }

    const { error: membershipError } = await adminClient
      .from("shop_memberships")
      .insert({
        shop_id: shopId,
        user_id: ownerUser.id,
        role: "owner",
        display_name: fullName,
        work_email: email,
      });
    if (membershipError) throw membershipError;

    const { error: auditError } = await adminClient.from("audit_log").insert({
      shop_id: shopId,
      actor_id: ownerUser.id,
      action: "owner_invited",
      entity_type: "shop_membership",
      entity_id: ownerUser.id,
      details: { email, role: "owner", full_name: fullName, bootstrap: true },
    });
    if (auditError) console.error("Could not write owner-bootstrap audit record.", auditError);

    return new Response(JSON.stringify({
      success: true,
      shopId,
      userId: ownerUser.id,
      message: invitationSent
        ? `Owner invitation sent to ${email}.`
        : `Existing account ${email} granted company owner access.`,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Initial owner bootstrap failed.", error);
    const message = error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Owner setup failed.";
    return new Response(JSON.stringify({
      error: message,
    }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
