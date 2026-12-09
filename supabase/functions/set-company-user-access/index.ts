import { createClient } from "npm:@supabase/supabase-js@2";
import { verifyCurrentPassword } from "../_shared/verify-current-password.ts";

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
    if (!shopId || !userId || typeof body.active !== "boolean") {
      throw new Error("A valid company, user, and access status are required.");
    }
    const { data: callerMembership, error: membershipError } = await callerClient
      .from("shop_memberships")
      .select("role")
      .eq("shop_id", shopId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError || !callerMembership) throw new Error("You do not belong to this company.");
    if (callerMembership.role !== "owner") {
      throw new Error("Only the company owner can change member workspace access.");
    }
    await verifyCurrentPassword(
      supabaseUrl,
      anonKey,
      user.id,
      user.email,
      body.confirmationPassword,
    );

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: targetMembership, error: targetError } = await adminClient
      .from("shop_memberships")
      .select("role,display_name,is_active")
      .eq("shop_id", shopId)
      .eq("user_id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!targetMembership) throw new Error("That user is not a member of this company.");
    if (targetMembership.role === "owner" && userId !== user.id) {
      throw new Error("Only an owner can change their own owner access.");
    }
    if (targetMembership.is_active === body.active) {
      return new Response(JSON.stringify({ success: true, message: "No access changes were needed." }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { error: updateError } = await adminClient
      .from("shop_memberships")
      .update({ is_active: body.active })
      .eq("shop_id", shopId)
      .eq("user_id", userId);
    if (updateError) throw updateError;

    const { error: auditError } = await adminClient.from("audit_log").insert({
      shop_id: shopId,
      actor_id: user.id,
      action: body.active ? "user_access_restored" : "user_access_removed",
      entity_type: "shop_membership",
      entity_id: userId,
      details: { role: targetMembership.role, display_name: targetMembership.display_name },
    });
    if (auditError) console.error("Could not write member-access audit record.", auditError);

    return new Response(JSON.stringify({
      success: true,
      message: body.active
        ? "Workspace access restored."
        : "Workspace access removed. The account and its company history were retained.",
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Company member access update failed.", error);
    const message = error instanceof Error ? error.message : "Company member access update failed.";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
