import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      throw new Error("Server authentication configuration is incomplete.");
    }

    const authorization = request.headers.get("Authorization");
    if (!authorization) throw new Error("Authentication is required.");

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: callerError } = await callerClient.auth.getUser();
    if (callerError || !user) throw new Error("Authentication is required.");

    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim();
    const role = String(body.role || "").trim();
    const shopId = String(body.shopId || "").trim();
    const allowedRoles = [
      "owner", "admin", "manager", "supervisor", "technician", "accounts", "it_support", "hr",
      "sales", "service_advisor", "front_desk", "receptionist", "parts_storekeeper",
      "inventory_controller", "procurement", "bodyshop", "painter", "panel_beater",
      "quality_controller", "driver",
    ];
    if (!email || !fullName || !shopId || !allowedRoles.includes(role)) {
      throw new Error("A valid name, email, company, and role are required.");
    }

    const { data: callerMembership, error: membershipError } = await callerClient
      .from("shop_memberships")
      .select("role")
      .eq("shop_id", shopId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError || !callerMembership) throw new Error("You do not belong to this company.");

    const creatorRoles = ["owner", "admin", "manager", "supervisor", "it_support", "hr"];
    if (!creatorRoles.includes(callerMembership.role)) {
      throw new Error("You do not have permission to create users.");
    }
    if (role === "owner" && !["owner", "admin"].includes(callerMembership.role)) {
      throw new Error("Only an owner or admin can assign the owner role.");
    }
    if (["admin", "it_support"].includes(role) &&
        !["owner", "admin", "it_support"].includes(callerMembership.role)) {
      throw new Error("Only an owner, admin, or IT support can assign this role.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: invitation, error: invitationError } =
      await adminClient.auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
        redirectTo: body.redirectTo,
      });
    let invitedUser = invitation?.user || null;
    let invitationSent = Boolean(invitedUser);
    if (invitationError) {
      if (!["email_exists", "user_already_exists"].includes(invitationError.code || "")) {
        throw invitationError;
      }

      let page = 1;
      while (!invitedUser) {
        const { data: users, error: usersError } = await adminClient.auth.admin.listUsers({
          page,
          perPage: 1000,
        });
        if (usersError) throw usersError;
        invitedUser = users.users.find((candidate) => candidate.email?.toLowerCase() === email) || null;
        if (invitedUser || users.users.length < 1000) break;
        page += 1;
      }
      if (!invitedUser) throw invitationError;
    }
    if (!invitedUser) throw new Error("The user account could not be created.");

    const { data: existingMembership, error: existingMembershipError } = await adminClient
      .from("shop_memberships")
      .select("id")
      .eq("shop_id", shopId)
      .eq("user_id", invitedUser.id)
      .maybeSingle();
    if (existingMembershipError) throw existingMembershipError;
    if (existingMembership) throw new Error("This account is already a member of this company.");

    const { error: membershipCreateError } = await adminClient
      .from("shop_memberships")
      .insert({
        shop_id: shopId,
        user_id: invitedUser.id,
        role,
        display_name: fullName,
        work_email: email,
      });
    if (membershipCreateError) throw membershipCreateError;

    const { error: auditError } = await adminClient.from("audit_log").insert({
      shop_id: shopId,
      actor_id: user.id,
      action: invitationSent ? "user_invited" : "user_added",
      entity_type: "shop_membership",
      entity_id: invitedUser.id,
      details: { email, role, full_name: fullName, existing_account: !invitationSent },
    });
    if (auditError) console.error("Could not write user-creation audit record.", auditError);

    return new Response(JSON.stringify({
      success: true,
      userId: invitedUser.id,
      message: invitationSent
        ? `Invitation sent to ${email}.`
        : `Existing account ${email} added to the company as ${role}.`,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : "User creation failed.",
    }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
