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
    const shopId = String(body.shopId || "").trim();
    const userId = String(body.userId || "").trim();
    const role = String(body.role || "").trim();
    const fullName = String(body.fullName || "").trim();
    const allowedRoles = [
      "owner", "admin", "manager", "supervisor", "technician", "accounts", "it_support", "hr",
      "sales", "service_advisor", "front_desk", "receptionist", "parts_storekeeper",
      "inventory_controller", "procurement", "bodyshop", "painter", "panel_beater",
      "quality_controller", "driver",
    ];
    if (!shopId || !userId || !allowedRoles.includes(role)) {
      throw new Error("A valid company, user, and role are required.");
    }
    if (body.fullName !== undefined && !fullName) {
      throw new Error("The member name cannot be empty.");
    }
    if (userId === user.id) throw new Error("You cannot change your own company role.");

    const { data: callerMembership, error: membershipError } = await callerClient
      .from("shop_memberships")
      .select("role")
      .eq("shop_id", shopId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError || !callerMembership) throw new Error("You do not belong to this company.");

    const creatorRoles = ["owner", "admin", "manager", "supervisor", "it_support", "hr"];
    if (!creatorRoles.includes(callerMembership.role)) {
      throw new Error("You do not have permission to change company roles.");
    }
    if (role === "owner" && !["owner", "admin"].includes(callerMembership.role)) {
      throw new Error("Only an owner or admin can assign this role.");
    }
    if (["admin", "it_support"].includes(role) &&
        !["owner", "admin", "it_support"].includes(callerMembership.role)) {
      throw new Error("Only an owner, admin, or IT support can assign this role.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: targetMembership, error: targetError } = await adminClient
      .from("shop_memberships")
      .select("role,display_name")
      .eq("shop_id", shopId)
      .eq("user_id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!targetMembership) throw new Error("That user is not a member of this company.");
    if (targetMembership.role === "owner") {
      throw new Error("Owner accounts cannot be changed from the Team page.");
    }
    if (["admin", "it_support"].includes(targetMembership.role) &&
        !["owner", "admin", "it_support"].includes(callerMembership.role)) {
      throw new Error("Only an owner, admin, or IT support can edit this member.");
    }
    if (targetMembership.role === role &&
        (body.fullName === undefined || targetMembership.display_name === fullName)) {
      return new Response(JSON.stringify({ success: true, message: "No changes were needed." }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const updates: { role: string; display_name?: string } = { role };
    if (body.fullName !== undefined) updates.display_name = fullName;
    let previousUserMetadata: Record<string, unknown> | null = null;
    if (body.fullName !== undefined) {
      const { data: targetUser, error: targetUserError } = await adminClient.auth.admin.getUserById(userId);
      if (targetUserError) throw targetUserError;
      if (!targetUser.user) throw new Error("The member's authentication profile could not be found.");
      previousUserMetadata = targetUser.user.user_metadata || {};
      const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(userId, {
        user_metadata: { ...previousUserMetadata, full_name: fullName },
      });
      if (authUpdateError) throw authUpdateError;
    }

    const { error: updateError } = await adminClient
      .from("shop_memberships")
      .update(updates)
      .eq("shop_id", shopId)
      .eq("user_id", userId);
    if (updateError) {
      if (previousUserMetadata) {
        const { error: rollbackError } = await adminClient.auth.admin.updateUserById(userId, {
          user_metadata: previousUserMetadata,
        });
        if (rollbackError) console.error("Could not roll back the authentication profile name.", rollbackError);
      }
      throw updateError;
    }

    const { error: auditError } = await adminClient.from("audit_log").insert({
      shop_id: shopId,
      actor_id: user.id,
      action: body.fullName !== undefined ? "user_profile_updated" : "user_role_updated",
      entity_type: "shop_membership",
      entity_id: userId,
      details: { old_role: targetMembership.role, new_role: role, ...(body.fullName !== undefined ? { full_name: fullName } : {}) },
    });
    if (auditError) console.error("Could not write role-update audit record.", auditError);

    return new Response(JSON.stringify({
      success: true,
      message: body.fullName === undefined
        ? `Company role updated to ${role}.`
        : targetMembership.role === role
        ? "Member profile updated."
        : `Member profile and role updated to ${role}.`,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Company role update failed.", error);
    const message = error instanceof Error ? error.message : "Company role update failed.";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
