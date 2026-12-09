const contactContainer = document.getElementById("ndlovu-contact-details");

function renderNdlovuContact(settings) {
  if (!contactContainer) return;
  const phone = String(settings.contactPhone || "").trim();
  const location = String(settings.location || "").trim();
  const items = [];
  if (phone) items.push(`<a href="tel:${phone.replace(/[^\d+]/g, "")}">${phone.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])}</a>`);
  if (location) items.push(`<span>${location.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])}</span>`);
  contactContainer.innerHTML = items.length
    ? items.join("")
    : "<p>Contact details will appear here when published by the workshop.</p>";
}

async function loadNdlovuContact() {
  const settings = { ...window.NDLOVU_SITE_DEFAULTS };
  const config = window.NDLOVU_SUPABASE || {};
  if (config.url && config.anonKey && window.supabase?.createClient) {
    const client = window.supabase.createClient(config.url, config.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.from("site_content")
      .select("settings")
      .eq("is_published", true)
      .limit(1)
      .maybeSingle();
    if (!error && data?.settings) Object.assign(settings, data.settings);
  }
  renderNdlovuContact(settings);
}

loadNdlovuContact().catch((error) => {
  console.error("Could not load Ndlovu Automotives contact details.", error);
  renderNdlovuContact(window.NDLOVU_SITE_DEFAULTS || {});
});
