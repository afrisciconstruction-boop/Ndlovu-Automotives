import { createClient } from "npm:@supabase/supabase-js@2";
import { payfastSignature, requiredHttpsUrl, secureEquals } from "../_shared/payfast.ts";

const response = (message: string, status = 200) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (request) => {
  if (request.method !== "POST") return response("Method not allowed", 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const merchantId = Deno.env.get("PAYFAST_MERCHANT_ID");
    const passphrase = Deno.env.get("PAYFAST_PASSPHRASE");
    if (!supabaseUrl || !serviceRoleKey || !merchantId || !passphrase) {
      throw new Error("PayFast notification verification is not configured.");
    }

    const rawBody = await request.text();
    if (rawBody.length > 16384) return response("Invalid notification", 413);
    const params = new URLSearchParams(rawBody);
    const fields: Record<string, string> = {};
    for (const [key, value] of params) {
      if (Object.hasOwn(fields, key)) return response("Duplicate notification field", 400);
      fields[key] = value;
    }

    const suppliedSignature = fields.signature || "";
    const expectedSignature = payfastSignature(fields, passphrase);
    if (!secureEquals(suppliedSignature.toLowerCase(), expectedSignature.toLowerCase())) {
      return response("Invalid signature", 400);
    }
    if (fields.merchant_id !== merchantId || !fields.m_payment_id || !fields.pf_payment_id) {
      return response("Invalid merchant or payment reference", 400);
    }

    const sandbox = Deno.env.get("PAYFAST_SANDBOX") !== "false";
    const validationUrl = sandbox
      ? "https://sandbox.payfast.co.za/eng/query/validate"
      : "https://www.payfast.co.za/eng/query/validate";
    const validation = await fetch(validationUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "NdlovuAutomotives/1.0",
      },
      body: rawBody,
      redirect: "error",
    });
    if (!validation.ok || (await validation.text()).trim() !== "VALID") {
      return response("PayFast could not validate the notification", 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: payment, error: paymentError } = await adminClient
      .from("payments")
      .select("id,invoice_id,shop_id,amount,status,provider_reference")
      .eq("id", fields.m_payment_id)
      .eq("provider", "payfast")
      .maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment) return response("Payment reference not found", 404);

    if (payment.status === "confirmed") {
      return payment.provider_reference === fields.pf_payment_id
        ? response("Already processed")
        : response("Payment reference has already been used", 409);
    }
    if (payment.status !== "pending") return response("Payment is no longer pending");

    const submittedAmount = Number(fields.amount_gross);
    if (!Number.isFinite(submittedAmount) || submittedAmount.toFixed(2) !== Number(payment.amount).toFixed(2)) {
      return response("Payment amount does not match the invoice", 400);
    }

    if (fields.payment_status === "CANCELLED" || fields.payment_status === "FAILED") {
      const { error } = await adminClient.from("payments")
        .update({ status: "failed" })
        .eq("id", payment.id)
        .eq("status", "pending");
      if (error) throw error;
      return response("Unsuccessful payment recorded");
    }
    if (fields.payment_status !== "COMPLETE") {
      return response("Payment is not complete", 400);
    }

    const { data: updated, error: updateError } = await adminClient.from("payments")
      .update({
        status: "confirmed",
        provider_reference: fields.pf_payment_id,
        confirmed_at: new Date().toISOString(),
      })
      .eq("id", payment.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated) {
      const { data: latest, error: latestError } = await adminClient.from("payments")
        .select("status,provider_reference")
        .eq("id", payment.id)
        .single();
      if (latestError) throw latestError;
      if (latest.status === "confirmed" && latest.provider_reference === fields.pf_payment_id) {
        return response("Already processed");
      }
      return response("Payment status changed during notification processing", 409);
    }
    return response("Payment confirmed");
  } catch (error) {
    console.error("PayFast notification processing failed.", error);
    return response("Notification processing failed", 500);
  }
});
