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
    const role = String(body.role || "").trim();
    const fullName = String(body.fullName || "").trim();
    const workEmail = body.workEmail === undefined
      ? undefined
      : String(body.workEmail || "").trim().toLowerCase();
    const hasAllowedPages = Object.prototype.hasOwnProperty.call(body, "allowedPages");
    const allowedRoles = [
      "owner", "admin", "manager", "supervisor", "technician", "accounts", "it_support", "hr",
      "sales", "service_advisor", "front_desk", "receptionist", "parts_storekeeper",
      "inventory_controller", "procurement", "bodyshop", "painter", "panel_beater",
      "quality_controller", "driver",
      "advertising",
    ];
    if (!shopId || !userId || !allowedRoles.includes(role)) {
      throw new Error("A valid company, user, and role are required.");
    }
    if (body.fullName !== undefined && !fullName) {
      throw new Error("The member name cannot be empty.");
    }
    if (body.workEmail !== undefined &&
        (!workEmail || workEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail))) {
      throw new Error("Enter a valid work email address.");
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
      throw new Error("You do not have permission to change company roles.");
    }
    if (["admin", "it_support"].includes(role) &&
        !["owner", "admin", "it_support"].includes(callerMembership.role)) {
      throw new Error("Only an owner, admin, or IT support can assign this role.");
    }
    if ((role === "owner" || hasAllowedPages) && callerMembership.role !== "owner") {
      throw new Error("Only the company owner can assign owner roles or page access.");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: targetMembership, error: targetError } = await adminClient
      .from("shop_memberships")
      .select("role,display_name,work_email,pending_work_email,is_active,allowed_pages")
      .eq("shop_id", shopId)
      .eq("user_id", userId)
      .maybeSingle();
    if (targetError) throw targetError;
    if (!targetMembership) throw new Error("That user is not a member of this company.");
    if (!targetMembership.is_active) throw new Error("Restore this user's workspace access before editing their role.");
    if (targetMembership.role === "owner" && callerMembership.role !== "owner") {
      throw new Error("Only the company owner can edit an owner account.");
    }
    if (["admin", "it_support"].includes(targetMembership.role) &&
        !["owner", "admin", "it_support"].includes(callerMembership.role)) {
      throw new Error("Only an owner, admin, or IT support can edit this member.");
    }
    if (targetMembership.role === "owner" && role !== "owner") {
      const { count, error: ownerCountError } = await adminClient
        .from("shop_memberships")
        .select("user_id", { count: "exact", head: true })
        .eq("shop_id", shopId)
        .eq("role", "owner")
        .eq("is_active", true);
      if (ownerCountError) throw ownerCountError;
      if ((count || 0) <= 1) throw new Error("The company must retain at least one active owner.");
    }
    const rolePages: Record<string, string[]> = {
      owner: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
      admin: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
      it_support: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
      manager: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin"],
      supervisor: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin"],
      technician: ["overview", "jobs", "customers", "inspections"],
      accounts: ["overview", "jobs", "customers", "inventory", "invoices", "reports"],
      hr: ["overview", "team", "hr"],
      sales: ["overview", "jobs", "customers", "invoices", "reports"],
      service_advisor: ["overview", "jobs", "customers", "invoices", "inspections"],
      front_desk: ["overview", "jobs", "customers", "invoices"],
      receptionist: ["overview", "jobs", "customers", "invoices"],
      parts_storekeeper: ["overview", "inventory", "reports"],
      inventory_controller: ["overview", "inventory", "reports"],
      bodyshop: ["overview", "jobs", "customers", "inspections"],
      painter: ["overview", "jobs", "inspections"],
      panel_beater: ["overview", "jobs", "inspections"],
      quality_controller: ["overview", "jobs", "inspections", "reports"],
      driver: ["overview", "jobs"],
      procurement: ["overview", "inventory", "invoices", "reports"],
    };
    let allowedPages: string[] | null | undefined;
    if (hasAllowedPages) {
      if (targetMembership.role === "owner" || role === "owner") {
        throw new Error("Owner accounts always retain full access and cannot have a page restriction.");
      }
      if (!Array.isArray(body.allowedPages) ||
          body.allowedPages.some((page: unknown) =>
            typeof page !== "string" || !rolePages[role]?.includes(page)
          ) ||
          !body.allowedPages.includes("overview")) {
        throw new Error("Select at least the overview page and only pages allowed by this role.");
      }
      allowedPages = body.allowedPages;
    } else if (role === "owner" && targetMembership.role !== "owner") {
      allowedPages = null;
    } else if (targetMembership.allowed_pages && role !== targetMembership.role) {
      allowedPages = targetMembership.allowed_pages.filter((page: string) => rolePages[role]?.includes(page));
    }
    await verifyCurrentPassword(
      supabaseUrl,
      anonKey,
      user.id,
      user.email,
      body.confirmationPassword,
    );

    const { data: targetUserResult, error: targetUserError } = await adminClient.auth.admin.getUserById(userId);
    if (targetUserError) throw targetUserError;
    if (!targetUserResult.user) throw new Error("The member's authentication profile could not be found.");
    const targetUser = targetUserResult.user;
    const previousUserMetadata = targetUser.user_metadata || {};
    const targetUserEmail = (targetUser.email || "").trim().toLowerCase();
    const emailChangeRequested = workEmail !== undefined && workEmail !== targetUserEmail;
    const pendingEmailNeedsSet = emailChangeRequested &&
      targetMembership.pending_work_email !== workEmail;
    const membershipEmailNeedsSync = workEmail !== undefined && !emailChangeRequested &&
      (targetMembership.work_email !== workEmail || targetMembership.pending_work_email !== null);
    const allowedPagesChanged = hasAllowedPages &&
      JSON.stringify([...(allowedPages || [])].sort()) !==
        JSON.stringify([...(targetMembership.allowed_pages || [])].sort());
    if (targetMembership.role === role &&
        (body.fullName === undefined || targetMembership.display_name === fullName) &&
        !pendingEmailNeedsSet && !membershipEmailNeedsSync && !allowedPagesChanged) {
      return new Response(JSON.stringify({ success: true, message: "No changes were needed." }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const updates: {
      role: string;
      display_name?: string;
      work_email?: string;
      pending_work_email?: string | null;
      allowed_pages?: string[] | null;
    } = { role };
    if (body.fullName !== undefined) updates.display_name = fullName;
    if (allowedPages !== undefined && (allowedPagesChanged || role !== targetMembership.role)) {
      updates.allowed_pages = allowedPages;
    }
    if (workEmail !== undefined && emailChangeRequested) {
      updates.pending_work_email = workEmail;
    } else if (workEmail !== undefined && membershipEmailNeedsSync) {
      updates.work_email = workEmail;
      updates.pending_work_email = null;
    }
    const authUpdates: { user_metadata?: Record<string, unknown> } = {};
    if (body.fullName !== undefined) authUpdates.user_metadata = { ...previousUserMetadata, full_name: fullName };
    const authProfileChanged = Object.keys(authUpdates).length > 0;
    if (authProfileChanged) {
      const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(userId, authUpdates);
      if (authUpdateError) throw authUpdateError;
    }

    const { error: updateError } = await adminClient
      .from("shop_memberships")
      .update(updates)
      .eq("shop_id", shopId)
      .eq("user_id", userId);
    if (updateError) {
      if (authProfileChanged) {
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
      action: allowedPagesChanged && targetMembership.role === role &&
          body.fullName === undefined && !emailChangeRequested && !membershipEmailNeedsSync
        ? "user_page_access_updated"
        : body.fullName !== undefined || emailChangeRequested || membershipEmailNeedsSync
          ? "user_profile_updated"
          : "user_role_updated",
      entity_type: "shop_membership",
      entity_id: userId,
      details: {
        old_role: targetMembership.role,
        new_role: role,
        ...(body.fullName !== undefined ? { full_name: fullName } : {}),
        ...(pendingEmailNeedsSet ? { pending_work_email_set: true } : {}),
        ...(membershipEmailNeedsSync ? { verified_work_email_synchronized: true } : {}),
        ...(allowedPagesChanged ? { allowed_pages: allowedPages } : {}),
      },
    });
    if (auditError) console.error("Could not write role-update audit record.", auditError);

    return new Response(JSON.stringify({
      success: true,
      message: emailChangeRequested
        ? "Profile saved with a pending login email. The user must request verification from their own Team page; login stays unchanged until they confirm."
        : membershipEmailNeedsSync
        ? "Verified login email synchronized to the company profile."
        : allowedPagesChanged && targetMembership.role === role
        ? "Workspace page access updated."
        : body.fullName === undefined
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
