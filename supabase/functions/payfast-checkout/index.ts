import { createClient } from "npm:@supabase/supabase-js@2";
import { payfastSignature, requiredHttpsUrl } from "../_shared/payfast.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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
    const merchantId = Deno.env.get("PAYFAST_MERCHANT_ID");
    const merchantKey = Deno.env.get("PAYFAST_MERCHANT_KEY");
    const passphrase = Deno.env.get("PAYFAST_PASSPHRASE");
    if (!supabaseUrl || !anonKey || !merchantId || !merchantKey || !passphrase) {
      throw new Error("PayFast and Supabase checkout secrets are not fully configured.");
    }

    const returnUrl = requiredHttpsUrl(Deno.env.get("PAYFAST_RETURN_URL"), "PAYFAST_RETURN_URL");
    const cancelUrl = requiredHttpsUrl(Deno.env.get("PAYFAST_CANCEL_URL"), "PAYFAST_CANCEL_URL");
    const notifyUrl = requiredHttpsUrl(
      Deno.env.get("PAYFAST_NOTIFY_URL") || `${supabaseUrl}/functions/v1/payfast-itn`,
      "PAYFAST_NOTIFY_URL",
    );
    const authorization = request.headers.get("Authorization");
    if (!authorization) throw new Error("Authentication is required.");

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: userError } = await callerClient.auth.getUser();
    if (userError || !user) throw new Error("Authentication is required.");

    const body = await request.json();
    const shopId = String(body.shopId || "").trim();
    const invoiceId = String(body.invoiceId || "").trim();
    if (!shopId || !invoiceId) throw new Error("A company and invoice are required.");

    const { data, error } = await callerClient.rpc("create_payfast_payment", {
      target_shop_id: shopId,
      target_invoice_id: invoiceId,
    });
    if (error) throw error;
    const payment = data?.[0];
    if (!payment?.payment_id || !payment.payment_amount || !payment.payment_currency) {
      throw new Error("Could not prepare the invoice payment.");
    }

    const nameParts = String(payment.customer_name || "").trim().split(/\s+/);
    const fields: Record<string, string> = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: returnUrl,
      cancel_url: cancelUrl,
      notify_url: notifyUrl,
      m_payment_id: payment.payment_id,
      amount: Number(payment.payment_amount).toFixed(2),
      item_name: `Ndlovu Automotives invoice ${invoiceId}`,
      item_description: "Invoice payment",
    };
    if (payment.customer_email) fields.email_address = String(payment.customer_email).trim();
    if (nameParts[0]) fields.name_first = nameParts[0].slice(0, 100);
    if (nameParts.length > 1) fields.name_last = nameParts.slice(1).join(" ").slice(0, 100);
    fields.signature = payfastSignature(fields, passphrase);

    const sandbox = Deno.env.get("PAYFAST_SANDBOX") !== "false";
    return new Response(JSON.stringify({
      url: sandbox
        ? "https://sandbox.payfast.co.za/eng/process"
        : "https://www.payfast.co.za/eng/process",
      fields,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Could not start PayFast checkout.", error);
    const message = error instanceof Error ? error.message : "Could not start PayFast checkout.";
    return new Response(JSON.stringify({ error: message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
