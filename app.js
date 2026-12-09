let data = { jobs: [], customers: [], vehicles: [], inventory: [], invoices: [], payments: [], team: [], inspections: [], inspectionTemplates: [], purchaseOrders: [], payroll: [] };
let isAdmin = false;
let isITSupport = false;
let currentShopId = null;
let currentRole = null;
let currentPageAccess = null;
let currentUserId = null;
let currentUserName = null;
let currentPage = "overview";
let jobFilter = "All jobs";
let supportInbox = { conversations: [], tickets: [], loading: false, error: null };
let teamChatChannel = null;
let membershipPageAccessUnavailable = false;
let siteSettingsUnavailable = false;
let payrollUnavailable = false;
let siteSettings = { ...window.NDLOVU_SITE_DEFAULTS };
const websiteLayouts = ["classic", "centered", "editorial"];
const pageContent = document.getElementById("page-content");
const dialog = document.getElementById("app-dialog");
const dialogContent = document.getElementById("dialog-content");

const money = (amount) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 2 }).format(amount);
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const initials = (name) => name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
const statusClass = (status) => status.toLowerCase().replaceAll(" ", "-");
const statusBadge = (status) => `<span class="status status-${statusClass(status)}">${escapeHTML(status)}</span>`;
const dbStatusLabels = {
  open: "Open",
  in_progress: "In progress",
  awaiting_parts: "Awaiting parts",
  ready_for_pickup: "Ready for pickup",
  completed: "Completed",
  cancelled: "Cancelled",
};
const dbStatusValues = Object.fromEntries(Object.entries(dbStatusLabels).map(([key, label]) => [label, key]));
const emptyWorkspace = () => ({ jobs: [], customers: [], vehicles: [], inventory: [], invoices: [], payments: [], team: [], inspections: [], inspectionTemplates: [], purchaseOrders: [], payroll: [] });
const canManageWebsite = () => isITSupport || ["owner", "admin"].includes(currentRole);
const roleTools = {
  owner: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
  admin: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
  it_support: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "hr", "admin", "it-support"],
  advertising: ["overview"],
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
const pageAccessLabels = {
  overview: "Overview",
  jobs: "Job cards",
  customers: "Customers",
  inventory: "Inventory",
  invoices: "Invoices",
  team: "Team",
  inspections: "Inspections",
  reports: "Reports",
  hr: "HR & Payroll",
  admin: "Admin insights",
  "it-support": "Website & IT",
};
const canAccessPage = (page) => Boolean(
  currentRole &&
  (roleTools[currentRole] || []).includes(page) &&
  (currentRole === "owner" || !currentPageAccess || currentPageAccess.includes(page))
);
const storedPageKey = (userId, shopId) => `ndlovu-workspace-page:${shopId}:${userId}`;

function isMissingAllowedPagesColumn(error) {
  return error?.code === "42703" &&
    /shop_memberships\.allowed_pages|column .*allowed_pages.*does not exist/i.test(error.message || "");
}

function noteMissingAllowedPagesColumn() {
  membershipPageAccessUnavailable = true;
  document.body.classList.add("page-access-unavailable");
  console.warn("Member page restrictions are unavailable until the page-access migration is applied.");
}

async function loadTeamMemberships(shopId) {
  let result = await supabaseClient.from("shop_memberships")
    .select("user_id,display_name,work_email,pending_work_email,role,is_active,allowed_pages")
    .eq("shop_id", shopId)
    .order("display_name");
  if (!isMissingAllowedPagesColumn(result.error)) return result;

  noteMissingAllowedPagesColumn();
  result = await supabaseClient.from("shop_memberships")
    .select("user_id,display_name,work_email,pending_work_email,role,is_active")
    .eq("shop_id", shopId)
    .order("display_name");
  if (result.error) return result;
  return {
    ...result,
    data: (result.data || []).map((member) => ({ ...member, allowed_pages: null })),
  };
}

function restoreWorkspacePage(userId, shopId) {
  try {
    const savedPage = localStorage.getItem(storedPageKey(userId, shopId));
    currentPage = savedPage && canAccessPage(savedPage) ? savedPage : "overview";
  } catch (error) {
    console.error("Could not restore the last workspace page.", error);
    currentPage = "overview";
  }
}

function storeWorkspacePage() {
  if (!currentUserId || !currentShopId) return;
  try {
    localStorage.setItem(storedPageKey(currentUserId, currentShopId), currentPage);
  } catch (error) {
    console.error("Could not save the current workspace page.", error);
  }
}

async function loadWorkspaceData(role) {
  if (!supabaseClient || !currentShopId) throw new Error("Company database connection is not ready.");
  if (role === "advertising") {
    data = emptyWorkspace();
    return;
  }
  const { error: templateSeedError } = await supabaseClient.rpc("ensure_default_inspection_templates", {
    target_shop_id: currentShopId,
  });
  if (templateSeedError) throw new Error(`Could not prepare inspection templates: ${templateSeedError.message}`);
  const [
    customersResult,
    vehiclesResult,
    jobsResult,
    inventoryResult,
    membershipsResult,
    templatesResult,
    templateItemsResult,
    inspectionRunsResult,
    inspectionResultsResult,
    purchaseOrdersResult,
    purchaseOrderItemsResult,
  ] = await Promise.all([
    supabaseClient.from("customers").select("id,full_name,email,phone,created_at").eq("shop_id", currentShopId).order("full_name"),
    supabaseClient.from("vehicles").select("id,customer_id,make,model,model_year,registration,vin").eq("shop_id", currentShopId).order("created_at"),
    supabaseClient.from("job_cards").select("id,job_number,customer_id,vehicle_id,summary,description,status,priority,assigned_to,due_at,created_at,completed_at").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    supabaseClient.from("inventory_items").select("id,sku,name,category,quantity_on_hand,reorder_level,unit_price").eq("shop_id", currentShopId).order("name"),
    loadTeamMemberships(currentShopId),
    supabaseClient.from("inspection_templates").select("id,name,vehicle_type").eq("shop_id", currentShopId).order("name"),
    supabaseClient.from("inspection_template_items").select("id,template_id,label,sort_order").eq("shop_id", currentShopId).order("sort_order"),
    supabaseClient.from("inspection_runs").select("id,template_id,customer_id,vehicle_id,status,notes,created_at,completed_at,completed_by").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    supabaseClient.from("inspection_results").select("id,inspection_run_id,template_item_id,result,notes").eq("shop_id", currentShopId),
    supabaseClient.from("purchase_orders").select("id,order_number,supplier_name,status,notes,created_at").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    supabaseClient.from("purchase_order_items").select("id,purchase_order_id,inventory_item_id,quantity_ordered,quantity_received,unit_cost").eq("shop_id", currentShopId),
  ]);
  for (const [result, label] of [
    [customersResult, "customers"],
    [vehiclesResult, "vehicles"],
    [jobsResult, "job cards"],
    [inventoryResult, "inventory"],
    [membershipsResult, "team members"],
    [templatesResult, "inspection templates"],
    [templateItemsResult, "inspection checklist items"],
    [inspectionRunsResult, "inspection runs"],
    [inspectionResultsResult, "inspection results"],
    [purchaseOrdersResult, "purchase orders"],
    [purchaseOrderItemsResult, "purchase order items"],
  ]) {
    if (result.error) throw new Error(`Could not load ${label}: ${result.error.message}`);
  }

  const canReadInvoices = ["owner", "admin", "manager", "supervisor", "accounts", "sales", "service_advisor", "front_desk", "receptionist", "procurement"].includes(role);
  let invoiceRows = [];
  let invoiceSummaries = [];
  let paymentRows = [];
  if (canReadInvoices) {
    const [invoicesResult, summariesResult, paymentsResult] = await Promise.all([
      supabaseClient.from("invoices").select("id,invoice_number,customer_id,status,total,issued_at,due_at,currency").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
      supabaseClient.from("invoice_payment_summary").select("invoice_id,amount_paid,balance_due").eq("shop_id", currentShopId),
      supabaseClient.from("payments").select("id,invoice_id,provider,provider_reference,status,amount,currency,created_at").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    ]);
    if (invoicesResult.error) throw new Error(`Could not load invoices: ${invoicesResult.error.message}`);
    if (summariesResult.error) throw new Error(`Could not load payment summaries: ${summariesResult.error.message}`);
    if (paymentsResult.error) throw new Error(`Could not load payment records: ${paymentsResult.error.message}`);
    invoiceRows = invoicesResult.data || [];
    invoiceSummaries = summariesResult.data || [];
    paymentRows = paymentsResult.data || [];
  }

  let payrollRows = [];
  payrollUnavailable = false;
  if (["owner", "hr"].includes(role)) {
    const payrollResult = await supabaseClient
      .from("payroll_records")
      .select("id,employee_name,period_start,period_end,basic_salary,allowances,deductions,net_salary,status,created_at")
      .eq("shop_id", currentShopId)
      .order("period_end", { ascending: false });
    if (payrollResult.error) {
      payrollUnavailable = true;
    } else {
      payrollRows = payrollResult.data || [];
    }
  }

  const vehiclesByCustomer = new Map();
  for (const vehicle of vehiclesResult.data || []) {
    const list = vehiclesByCustomer.get(vehicle.customer_id) || [];
    list.push(vehicle);
    vehiclesByCustomer.set(vehicle.customer_id, list);
  }
  const customersById = new Map((customersResult.data || []).map((customer) => [customer.id, customer]));
  const vehiclesById = new Map((vehiclesResult.data || []).map((vehicle) => [vehicle.id, vehicle]));
  const summariesByInvoice = new Map(invoiceSummaries.map((summary) => [summary.invoice_id, summary]));
  const templateItemsByTemplate = new Map();
  for (const item of templateItemsResult.data || []) {
    const items = templateItemsByTemplate.get(item.template_id) || [];
    items.push(item);
    templateItemsByTemplate.set(item.template_id, items);
  }
  const templatesById = new Map((templatesResult.data || []).map((template) => [template.id, template]));
  const resultsByInspection = new Map();
  for (const result of inspectionResultsResult.data || []) {
    const results = resultsByInspection.get(result.inspection_run_id) || [];
    results.push(result);
    resultsByInspection.set(result.inspection_run_id, results);
  }
  const inventoryById = new Map((inventoryResult.data || []).map((item) => [item.id, item]));
  const purchaseItemsByOrder = new Map();
  for (const item of purchaseOrderItemsResult.data || []) {
    const items = purchaseItemsByOrder.get(item.purchase_order_id) || [];
    const inventoryItem = inventoryById.get(item.inventory_item_id);
    items.push({
      id: item.id,
      inventoryItemId: item.inventory_item_id,
      name: inventoryItem?.name || "Inventory item",
      sku: inventoryItem?.sku || "—",
      ordered: item.quantity_ordered,
      received: item.quantity_received,
      unitCost: Number(item.unit_cost),
    });
    purchaseItemsByOrder.set(item.purchase_order_id, items);
  }

  data = emptyWorkspace();
  data.payroll = payrollRows.map((record) => ({
    id: record.id,
    employee: record.employee_name,
    periodStart: record.period_start,
    periodEnd: record.period_end,
    basic: Number(record.basic_salary),
    allowances: Number(record.allowances),
    deductions: Number(record.deductions),
    net: Number(record.net_salary),
    status: record.status,
  }));
  data.customers = (customersResult.data || []).map((customer) => {
    const vehicles = vehiclesByCustomer.get(customer.id) || [];
    const spend = invoiceRows.filter((invoice) => invoice.customer_id === customer.id && invoice.status === "paid")
      .reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
    return {
      id: customer.id,
      name: customer.full_name,
      email: customer.email || "—",
      phone: customer.phone || "—",
      vehicles: vehicles.map((vehicle) => `${vehicle.make} ${vehicle.model}${vehicle.model_year ? `, ${vehicle.model_year}` : ""}`).join("; ") || "—",
      visits: 0,
      spent: spend,
    };
  });
  data.vehicles = (vehiclesResult.data || []).map((vehicle) => ({
    ...vehicle,
    modelYear: vehicle.model_year,
  }));
  data.jobs = (jobsResult.data || []).map((job) => {
    const customer = customersById.get(job.customer_id);
    const vehicle = vehiclesById.get(job.vehicle_id);
    return {
      id: `JC-${String(job.job_number).padStart(4, "0")}`,
      dbId: job.id,
      customerId: job.customer_id,
      vehicleId: job.vehicle_id,
      assignedTo: job.assigned_to,
      summary: job.summary,
      description: job.description || "",
      dueAt: job.due_at ? new Date(job.due_at).toISOString().slice(0, 10) : "",
      customer: customer?.full_name || "Customer",
      vehicle: vehicle ? `${vehicle.make} ${vehicle.model}` : "—",
      plate: vehicle?.registration || "—",
      service: job.summary,
      status: dbStatusLabels[job.status] || job.status,
      tech: job.assigned_to === currentUserId ? "You" : job.assigned_to ? "Assigned" : "Unassigned",
      due: job.due_at ? (() => {
        const dueDate = new Date(job.due_at);
        const dateOnly = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        const dayOffset = Math.round((new Date(`${dateOnly(dueDate)}T12:00:00`) - new Date(`${dateOnly(new Date())}T12:00:00`)) / 86400000);
        return dayOffset === 0 ? "Today" : dayOffset === -1 ? "Yesterday" : dayOffset === 1 ? "Tomorrow" :
          new Intl.DateTimeFormat("en-ZA", { day: "2-digit", month: "short", year: "numeric" }).format(dueDate);
      })() : "—",
      createdAt: job.created_at,
      completedAt: job.completed_at,
      priority: job.priority === "normal" ? "Normal" : job.priority.charAt(0).toUpperCase() + job.priority.slice(1),
    };
  });
  data.team = (membershipsResult.data || []).map((member) => ({
    userId: member.user_id,
    name: member.display_name || member.work_email || "Company member",
    email: member.work_email || "",
    pendingWorkEmail: member.pending_work_email || "",
    role: member.role,
    isActive: member.is_active !== false,
    allowedPages: Array.isArray(member.allowed_pages) ? member.allowed_pages : null,
    jobs: (jobsResult.data || []).filter((job) => job.assigned_to === member.user_id && !["completed", "cancelled"].includes(job.status)).length,
    hours: "—",
  }));
  data.inventory = (inventoryResult.data || []).map((item) => ({
    id: item.id,
    name: item.name,
    sku: item.sku,
    category: item.category,
    stock: item.quantity_on_hand,
    minimum: item.reorder_level,
    price: Number(item.unit_price),
  }));
  data.inspectionTemplates = (templatesResult.data || []).map((template) => ({
    ...template,
    items: templateItemsByTemplate.get(template.id) || [],
  }));
  data.inspections = (inspectionRunsResult.data || []).map((run) => ({
    id: run.id,
    templateId: run.template_id,
    template: templatesById.get(run.template_id)?.name || "Inspection",
    customerId: run.customer_id,
    customer: customersById.get(run.customer_id)?.full_name || "Customer",
    vehicleId: run.vehicle_id,
    vehicle: vehiclesById.get(run.vehicle_id)
      ? `${vehiclesById.get(run.vehicle_id).make} ${vehiclesById.get(run.vehicle_id).model}`
      : "—",
    notes: run.notes || "",
    results: resultsByInspection.get(run.id) || [],
    date: new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(run.created_at)),
    status: run.status === "in_progress" ? "In progress" : run.status === "completed" ? "Completed" : "Shared",
    resultCount: (resultsByInspection.get(run.id) || []).length,
    attentionCount: (resultsByInspection.get(run.id) || []).filter((result) => result.result === "attention" || result.result === "fail").length,
  }));
  data.purchaseOrders = (purchaseOrdersResult.data || []).map((order) => ({
    id: order.id,
    number: `PO-${String(order.order_number).padStart(4, "0")}`,
    supplier: order.supplier_name,
    status: order.status,
    notes: order.notes || "",
    createdAt: order.created_at,
    items: purchaseItemsByOrder.get(order.id) || [],
  }));
  data.invoices = invoiceRows.map((invoice) => {
    const summary = summariesByInvoice.get(invoice.id);
    const statusLabels = { draft: "Draft", issued: "Unpaid", partially_paid: "Partially paid", paid: "Paid", void: "Void", overdue: "Overdue" };
    return {
      id: `INV-${String(invoice.invoice_number).padStart(4, "0")}`,
      dbId: invoice.id,
      customer: customersById.get(invoice.customer_id)?.full_name || "Customer",
      customerId: invoice.customer_id,
      date: invoice.issued_at ? new Intl.DateTimeFormat("en-ZA", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(invoice.issued_at)) : "Draft",
      due: invoice.due_at ? new Intl.DateTimeFormat("en-ZA", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(invoice.due_at)) : "—",
      amount: Number(invoice.total),
      amountPaid: Number(summary?.amount_paid || 0),
      balance: Number(summary?.balance_due ?? invoice.total),
      status: statusLabels[invoice.status] || invoice.status,
    };
  });
  const invoicesById = new Map(data.invoices.map((invoice) => [invoice.dbId, invoice]));
  data.payments = paymentRows.map((payment) => ({
    id: payment.id,
    invoice: invoicesById.get(payment.invoice_id)?.id || "Invoice",
    provider: payment.provider,
    reference: payment.provider_reference || "—",
    status: payment.status,
    amount: Number(payment.amount),
    createdAt: payment.created_at,
  }));
  for (const customer of data.customers) {
    customer.visits = data.jobs.filter((job) => job.customerId === customer.id).length;
  }
}

async function loadSiteSettings() {
  const { data: result, error } = await supabaseClient
    .from("site_content")
    .select("settings")
    .eq("shop_id", currentShopId)
    .maybeSingle();
  if (error) throw new Error(`Could not load website settings: ${error.message}`);
  siteSettingsUnavailable = false;
  const saved = result?.settings || {};
  siteSettings = {
    ...window.NDLOVU_SITE_DEFAULTS,
    ...saved,
    layout: websiteLayouts.includes(saved.layout) ? saved.layout : window.NDLOVU_SITE_DEFAULTS.layout,
    logoUrl: typeof saved.logoUrl === "string" ? saved.logoUrl : window.NDLOVU_SITE_DEFAULTS.logoUrl,
    services: Array.isArray(saved.services) ? saved.services : window.NDLOVU_SITE_DEFAULTS.services,
    photos: Array.isArray(saved.photos) ? saved.photos : [],
    videos: Array.isArray(saved.videos) ? saved.videos : [],
  };
  applyTheme(siteSettings.appTheme, siteSettings.appFont);
}

function parseLogoUrl(value) {
  const logo = String(value || "").trim();
  if (!logo) return "";
  if (logo.length > 2048) throw new Error("Company logo URL must be 2048 characters or fewer.");
  let url;
  try {
    url = new URL(logo, window.location.href);
  } catch {
    throw new Error("Enter a valid company logo URL.");
  }
  if (url.protocol === "https:") return url.href;
  if (url.origin === window.location.origin && /(?:^|\/)website-assets\//.test(url.pathname)) return logo;
  throw new Error("Company logos must use https or the bundled website-assets folder.");
}

function applyCompanyLogo() {
  let logoUrl = "";
  try {
    logoUrl = parseLogoUrl(siteSettings.logoUrl);
  } catch (error) {
    console.error("Could not display the saved company logo.", error);
  }
  document.querySelectorAll(".company-logo-image").forEach((image) => {
    const fallback = image.nextElementSibling;
    image.hidden = !logoUrl;
    if (fallback) fallback.hidden = Boolean(logoUrl);
    image.alt = logoUrl ? `${siteSettings.brandName} logo` : "";
    if (logoUrl) image.src = new URL(logoUrl, window.location.href).href;
    else image.removeAttribute("src");
  });
}

function parseHttpsUrls(value, label) {
  return String(value || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    let url;
    try {
      url = new URL(line);
    } catch {
      throw new Error(`Enter valid ${label} URLs, one per line.`);
    }
    if (url.protocol !== "https:") throw new Error(`${label} URLs must use https.`);
    return url.href;
  });
}

function parsePhotoUrls(value) {
  return String(value || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    let url;
    try {
      url = new URL(line, window.location.href);
    } catch {
      throw new Error("Enter valid photo URLs, one per line.");
    }
    if (url.protocol === "https:") return url.href;
    if (url.origin === window.location.origin && /(?:^|\/)website-assets\//.test(url.pathname)) return line;
    throw new Error("Photos must use https or the bundled website-assets folder.");
  });
}

function parseVideoUrls(value) {
  const allowedHosts = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com", "vimeo.com", "www.vimeo.com", "player.vimeo.com"];
  return parseHttpsUrls(value, "video").map((url) => {
    const parsed = new URL(url);
    let isCompanyVideo = false;
    try {
      const projectHost = new URL(window.NDLOVU_SUPABASE.url).hostname;
      isCompanyVideo = parsed.hostname === projectHost &&
        parsed.pathname.startsWith("/storage/v1/object/public/website-media/") &&
        /\.(mp4|webm|ogv)$/i.test(parsed.pathname);
    } catch {
      isCompanyVideo = false;
    }
    if (!allowedHosts.includes(parsed.hostname) && !isCompanyVideo) {
      throw new Error("Use a YouTube/Vimeo link or upload an MP4, WebM, or Ogg video.");
    }
    return url;
  });
}

function getWebsiteMediaObjectPath(value) {
  try {
    const url = new URL(value);
    const projectUrl = new URL(window.NDLOVU_SUPABASE.url);
    const bucketPrefix = "/storage/v1/object/public/website-media/";
    if (url.origin !== projectUrl.origin || !url.pathname.startsWith(bucketPrefix)) return null;
    const objectPath = decodeURIComponent(url.pathname.slice(bucketPrefix.length));
    const relativePath = objectPath.slice(`${currentShopId}/`.length);
    return objectPath.startsWith(`${currentShopId}/`) &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|avif|mp4|webm|ogv)$/i.test(relativePath)
      ? objectPath
      : null;
  } catch {
    return null;
  }
}

function toast(message) {
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  document.getElementById("toast-region").append(item);
  setTimeout(() => item.remove(), 3200);
}

function pageHeader(title, subtitle, action = "New job card", actionKey = `new-${currentPage}`) {
  return `<div class="page-heading"><div><div class="eyebrow">${escapeHTML(siteSettings.brandName.toUpperCase())}&nbsp; / &nbsp;WORKSPACE</div><h1>${title}</h1><p class="page-subtitle">${subtitle}</p></div><div class="heading-actions"><button class="button" data-action="export">↧&nbsp; Export</button><button class="button button-primary" data-action="${actionKey}" ${actionKey === "no-action" ? "disabled" : ""}>＋&nbsp; ${action}</button></div></div>`;
}

function statCard(label, value, change, note, icon) {
  return `<article class="stat-card"><div class="stat-top">${label}<span class="stat-icon">${icon}</span></div><div class="stat-value">${value}<span class="stat-change">${change}</span></div><div class="stat-note">${note}</div></article>`;
}

function turnaroundMetrics() {
  const completed = data.jobs.filter((job) => job.completedAt && job.createdAt);
  const averageMilliseconds = completed.length
    ? completed.reduce((total, job) => total + Math.max(0, new Date(job.completedAt) - new Date(job.createdAt)), 0) / completed.length
    : null;
  const average = averageMilliseconds === null
    ? "No completed jobs"
    : averageMilliseconds < 86400000
      ? `${(averageMilliseconds / 3600000).toFixed(1)} hours`
      : `${(averageMilliseconds / 86400000).toFixed(1)} days`;
  return { completed, average };
}

function canCompleteJobs() {
  return ["owner", "admin", "it_support", "manager", "supervisor", "technician"].includes(currentRole);
}

function canManagePurchaseOrders() {
  return ["owner", "admin", "manager", "accounts"].includes(currentRole);
}

function canCreateInspections() {
  return ["owner", "admin", "manager", "supervisor", "technician"].includes(currentRole);
}

function canEditWorkspaceData() {
  return ["owner", "admin", "it_support"].includes(currentRole);
}

function jobTable(jobs, showAction = false) {
  if (!jobs.length) return `<div class="table-empty">Nothing here yet. Add a job card to get started.</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>Job ID</th><th>Customer / vehicle</th><th>Service</th><th>Technician</th><th>Status</th>${showAction ? "<th>Due / action</th>" : ""}</tr></thead><tbody>${jobs.map((job) => `<tr><td class="job-id">${escapeHTML(job.id)}</td><td><span class="customer-cell">${escapeHTML(job.customer)}</span><br><span class="vehicle-cell">${escapeHTML(job.vehicle)} <span class="vehicle-tag">${escapeHTML(job.plate)}</span></span></td><td>${escapeHTML(job.service)}${job.priority === "High" ? '<br><span class="priority high">↑ High priority</span>' : ""}</td><td>${escapeHTML(job.tech)}</td><td>${statusBadge(job.status)}</td>${showAction ? `<td>${job.status === "Ready for pickup" && canCompleteJobs() ? `<button class="button button-small" data-complete-job="${escapeHTML(job.dbId)}">Mark completed</button>` : escapeHTML(job.due)}${canEditWorkspaceData() ? ` <button class="button button-small" data-edit-record="job" data-record-id="${escapeHTML(job.dbId)}">Edit</button>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function customerTable(customers) {
  return `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>Vehicle(s)</th><th>Visits</th><th>Total spend</th><th>Contact</th>${canEditWorkspaceData() ? "<th>Action</th>" : ""}</tr></thead><tbody>${customers.map((person) => `<tr><td><div class="customer-summary"><span class="customer-avatar">${initials(escapeHTML(person.name))}</span><span class="customer-detail"><strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)}</span></span></div></td><td>${escapeHTML(person.vehicles)}</td><td>${person.visits}</td><td class="invoice-amount">${money(person.spent)}</td><td>${escapeHTML(person.phone)}</td>${canEditWorkspaceData() ? `<td><button class="button button-small" data-edit-record="customer" data-record-id="${escapeHTML(person.id)}">Edit</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function vehicleTable(vehicles) {
  if (!vehicles.length) return '<div class="table-empty">No vehicles have been registered yet.</div>';
  const customers = new Map(data.customers.map((customer) => [customer.id, customer.name]));
  return `<div class="table-wrap"><table><thead><tr><th>Vehicle</th><th>Owner</th><th>Registration</th><th>VIN</th>${canEditWorkspaceData() ? "<th>Action</th>" : ""}</tr></thead><tbody>${vehicles.map((vehicle) => `<tr><td class="customer-cell">${escapeHTML(`${vehicle.make} ${vehicle.model}${vehicle.modelYear ? ` (${vehicle.modelYear})` : ""}`)}</td><td>${escapeHTML(customers.get(vehicle.customer_id) || "Customer")}</td><td>${escapeHTML(vehicle.registration || "—")}</td><td>${escapeHTML(vehicle.vin || "—")}</td>${canEditWorkspaceData() ? `<td><button class="button button-small" data-edit-record="vehicle" data-record-id="${escapeHTML(vehicle.id)}">Edit</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function inventoryTable(items) {
  return `<div class="table-wrap"><table><thead><tr><th>Part / item</th><th>SKU / barcode</th><th>Category</th><th>In stock</th><th>Unit price</th><th>Stock status</th>${canEditWorkspaceData() ? "<th>Action</th>" : ""}</tr></thead><tbody>${items.map((item) => `<tr><td class="customer-cell">${escapeHTML(item.name)}</td><td class="job-id">${escapeHTML(item.sku)}</td><td>${escapeHTML(item.category)}</td><td>${item.stock} units</td><td class="invoice-amount">${money(item.price)}</td><td>${item.stock <= item.minimum ? '<span class="status status-low-stock">Low stock</span>' : '<span class="status">In stock</span>'}</td>${canEditWorkspaceData() ? `<td><button class="button button-small" data-edit-record="inventory" data-record-id="${escapeHTML(item.id)}">Edit</button></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function purchaseOrderTable(orders) {
  if (!orders.length) return '<div class="table-empty">No purchase orders have been created yet.</div>';
  const statusLabels = { ordered: "Ordered", partially_received: "Partially received", received: "Received", cancelled: "Cancelled" };
  return `<div class="table-wrap"><table><thead><tr><th>Purchase order</th><th>Supplier</th><th>Items and receiving</th><th>Status</th><th>Action</th></tr></thead><tbody>${orders.map((order) => {
      const itemText = order.items.map((item) => `${escapeHTML(item.name)} (${item.received}/${item.ordered})`).join("<br>");
    const remaining = order.items.some((item) => item.received < item.ordered);
      return `<tr><td class="job-id">${escapeHTML(order.number)}</td><td class="customer-cell">${escapeHTML(order.supplier)}</td><td>${itemText || "—"}</td><td>${statusBadge(statusLabels[order.status] || order.status)}</td><td>${remaining && order.status !== "cancelled" && canManagePurchaseOrders() ? `<button class="button button-small" data-receive-order="${escapeHTML(order.id)}">Receive remaining</button>` : ""}${canEditWorkspaceData() && !["received", "cancelled"].includes(order.status) ? ` <button class="button button-small" data-edit-record="purchase-order" data-record-id="${escapeHTML(order.id)}">Edit</button>` : ""}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}

function invoiceTable(invoices) {
  if (!invoices.length) return '<div class="table-empty">No invoices have been created for this company yet.</div>';
  const canCheckout = window.NDLOVU_SUPABASE?.payfastCheckoutEnabled === true;
  return `<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Issued</th><th>Due date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>${invoices.map((invoice) => `<tr><td class="job-id">${escapeHTML(invoice.id)}</td><td class="customer-cell">${escapeHTML(invoice.customer)}</td><td>${escapeHTML(invoice.date)}</td><td class="${invoice.status === "Overdue" ? "invoice-balance" : ""}">${escapeHTML(invoice.due)}</td><td class="invoice-amount">${money(invoice.amount)}</td><td>${money(invoice.amountPaid || 0)}</td><td>${money(invoice.balance ?? invoice.amount)}</td><td>${statusBadge(invoice.status)}</td><td>${["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) && invoice.balance > 0 ? `<button class="button button-small" data-pay="${escapeHTML(invoice.dbId)}">Record payment</button> <button class="button button-small" data-payfast-checkout="${escapeHTML(invoice.dbId)}" ${canCheckout ? "" : "disabled"}>${canCheckout ? "Pay online" : "Pay online (setup required)"}</button>` : '<span class="vehicle-cell">—</span>'}</td></tr>`).join("")}</tbody></table></div>`;
}

function overviewPage() {
  if (currentRole === "advertising") {
    const publicUrl = publicWebsiteUrl();
    return `<div class="page-heading"><div><div class="eyebrow">NDLOVU AUTOMOTIVES&nbsp; / &nbsp;ADVERTISING</div><h1>Share the public website</h1><p class="page-subtitle">Send customers and partners to the Ndlovu Automotives public website.</p></div></div>
      <section class="panel share-website-panel"><span class="share-website-icon" aria-hidden="true">↗</span><div><h2 class="panel-title">Public website link</h2><p class="panel-caption">Share the public site to promote the workshop and its services.</p><a class="share-website-url" href="${escapeHTML(publicUrl)}" target="_blank" rel="noopener noreferrer">${escapeHTML(publicUrl)}</a></div><div class="share-website-actions"><button class="button button-primary" type="button" data-share-public-site="share">Share website</button><button class="button" type="button" data-share-public-site="copy">Copy link</button></div></section>
      <section class="share-guidance"><strong>Advertising access</strong><p>This role can share the public website and use team chat. Workshop records and website publishing controls remain restricted to their assigned roles.</p></section>`;
  }
  const activeJobs = data.jobs.filter((job) => job.status !== "Ready for pickup").length;
  const todayJobs = data.jobs.filter((job) => job.due === "Today");
  const lowStock = data.inventory.filter((item) => item.stock <= item.minimum);
  const recentJobs = data.jobs.slice(0, 3);
  const paidTotal = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  return `${pageHeader("Workshop overview", "Live records for your company workspace.", "New job card")}
    <section class="stats-grid">
      ${statCard("Active job cards", activeJobs, "Live records", "Excludes ready, completed, and cancelled", "▤")}
      ${statCard(currentRole === "it_support" ? "Finance records" : "Confirmed payments", currentRole === "it_support" ? "Restricted" : money(paidTotal), currentRole === "it_support" ? "Existing permissions" : "Hosted records", currentRole === "it_support" ? "Invoice and payroll access is unchanged" : "Confirmed invoice payments", "↗")}
      ${statCard("Awaiting parts", data.jobs.filter((job) => job.status === "Awaiting parts").length, "Needs attention", "From live job cards", "◷")}
      ${statCard("Jobs due today", todayJobs.length, "Live schedule", "From company job cards", "☑")}
    </section>
    <section class="dashboard-grid">
      <div>
        <article class="panel"><div class="panel-header"><div><h2 class="panel-title">Today’s job cards</h2><p class="panel-caption">Your workshop at a glance</p></div><button class="text-link" data-page="jobs">View all jobs&nbsp; →</button></div>${jobTable(todayJobs)}</article>
        <article class="panel"><div class="panel-header"><div><h2 class="panel-title">Team on the floor</h2><p class="panel-caption">Technician assignments today</p></div><button class="text-link" data-page="team">Manage team&nbsp; →</button></div>
          <div class="work-list">${data.team.slice(0, 3).map((member) => `<div class="work-item"><span class="work-avatar">${initials(member.name)}</span><span class="work-copy"><strong>${escapeHTML(member.name)}</strong><span>${escapeHTML(member.role)} · ${member.jobs} active job${member.jobs === 1 ? "" : "s"}</span></span><span class="work-time">${escapeHTML(member.hours)}</span></div>`).join("") || '<div class="table-empty">No company members are available.</div>'}</div></article>
      </div>
      <div class="dashboard-side">
        <article class="panel"><div class="panel-header"><div><h2 class="panel-title">Low stock alerts</h2><p class="panel-caption">${lowStock.length} items need reordering</p></div><button class="text-link" data-page="inventory">Inventory&nbsp; →</button></div>
          <div class="inventory-list">${lowStock.length ? lowStock.map((item) => `<div class="inventory-item"><span class="part-icon">⚙</span><span class="part-copy"><strong>${escapeHTML(item.name)}</strong><span>${escapeHTML(item.sku)}</span></span><span class="stock-level"><strong class="low-indicator">${item.stock} left</strong><span>Min. ${item.minimum}</span></span></div>`).join("") : '<div class="table-empty">All stock levels look good.</div>'}</div></article>
        <article class="panel"><div class="panel-header"><div><h2 class="panel-title">Recently created jobs</h2><p class="panel-caption">Latest saved company records</p></div></div>
          <div class="activity-list">${recentJobs.map((job) => `<div class="activity-item"><span class="activity-marker"></span><span class="activity-copy"><strong>${escapeHTML(job.customer)}</strong> · ${escapeHTML(job.service)}<time>${escapeHTML(job.id)} · ${escapeHTML(job.status)}</time></span></div>`).join("") || '<div class="table-empty">No job cards have been created.</div>'}</div></article>
      </div>
    </section>`;
}

function publicWebsiteUrl() {
  const url = new URL(window.location.href);
  url.search = "";
  url.hash = "";
  if (url.hostname.endsWith(".github.io")) {
    url.pathname = url.pathname.replace(/(?:app|index)\.html$/, "");
  } else {
    url.pathname = url.pathname.replace(/(?:app|index)\.html$/, "website.html");
  }
  return url.href;
}

async function sharePublicWebsite(action) {
  const url = publicWebsiteUrl();
  const shareData = { title: `${siteSettings.brandName} public website`, text: `Visit ${siteSettings.brandName}.`, url };
  if (action === "share" && typeof navigator.share === "function") {
    try {
      await navigator.share(shareData);
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.warn("Native website sharing was unavailable; copying the link instead.", error);
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Public website link copied.");
  } catch {
    window.prompt("Copy the public website link:", url);
  }
}

function jobsPage() {
  const filtered = jobFilter === "All jobs" ? data.jobs : data.jobs.filter((job) => job.status === jobFilter);
  const turnaround = turnaroundMetrics();
  return `${pageHeader("Job cards", "Manage repairs, inspections, and technician assignments.", "New job card")}
    <section class="stats-grid">${statCard("Open jobs", data.jobs.filter((job) => !["Ready for pickup", "Completed", "Cancelled"].includes(job.status)).length, "In workshop", "Currently being worked on", "▤")}${statCard("Awaiting parts", data.jobs.filter((job) => job.status === "Awaiting parts").length, "Parts on order", "Keep customers in the loop", "◷")}${statCard("Ready for pickup", data.jobs.filter((job) => job.status === "Ready for pickup").length, "Notify customers", "Complete jobs awaiting collection", "✓")}${statCard("Average turnaround", turnaround.average, `${turnaround.completed.length} timed jobs`, "From job creation to completion", "↗")}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">All job cards <span style="color:#99a39b;font-weight:400">(${filtered.length})</span></h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="job-search" placeholder="Search jobs..." aria-label="Search jobs"></label><select class="filter-select" id="job-filter" aria-label="Filter job status">${["All jobs", "Open", "In progress", "Awaiting parts", "Ready for pickup", "Completed", "Cancelled"].map((status) => `<option ${status === jobFilter ? "selected" : ""}>${status}</option>`).join("")}</select></div></div><div id="jobs-table">${jobTable(filtered, true)}</div></section>`;
}

function customersPage() {
  const paidInvoiceValue = currentRole === "it_support"
    ? "Restricted"
    : money(data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0));
  return `${pageHeader("Customers", "Your customer relationships, all in one place.", "Add customer")}
    <section class="stats-grid">${statCard("Total customers", data.customers.length.toLocaleString(), "Company records", "Live from the hosted workspace", "♙")}${statCard("Vehicles", data.vehicles.length, "Registered", "Linked to company customers", "↻")}${statCard("Paid invoice value", paidInvoiceValue, currentRole === "it_support" ? "Existing permissions" : "Recorded", currentRole === "it_support" ? "Finance permissions are unchanged" : "From saved invoice payments", "↗")}${statCard("Customer directory", "Live", "Company-scoped", "Visible to authorized staff", "☆")}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">Customer directory</h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="customer-search" placeholder="Search customers..." aria-label="Search customers"></label></div></div><div id="customers-table">${customerTable(data.customers)}</div></section>
    <section class="panel table-panel"><div class="panel-header"><div><h2 class="panel-title">Registered vehicles</h2><p class="panel-caption">Vehicles linked to company customers</p></div></div>${vehicleTable(data.vehicles)}</section>`;
}

function inventoryPage() {
  return `${pageHeader("Inventory", "Track parts, suppliers, and stock levels.", "Add inventory")}
    <section class="stats-grid">${statCard("Parts & supplies", data.inventory.length, "Across categories", "Your current catalog", "▦")}${statCard("Inventory value", money(data.inventory.reduce((sum, item) => sum + item.stock * item.price, 0)), "At cost price", "Current stock valuation", "↗")}${statCard("Low stock items", data.inventory.filter((item) => item.stock <= item.minimum).length, "Reorder soon", "Below your minimum level", "⚠")}${statCard("Open purchase orders", data.purchaseOrders.filter((order) => ["ordered", "partially_received"].includes(order.status)).length, "Supplier orders", "Awaiting stock receipt", "▤")}</section>
    <div class="secondary-heading"><h2>Purchase orders</h2>${canManagePurchaseOrders() ? '<button class="button button-small" data-action="new-purchase-order">＋ Create purchase order</button>' : ""}</div>
    <section class="panel table-panel">${purchaseOrderTable(data.purchaseOrders)}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">Parts catalog</h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="inventory-search" placeholder="Search parts or SKU..." aria-label="Search inventory"></label></div></div><div id="inventory-table">${inventoryTable(data.inventory)}</div></section>`;
}

function invoicesPage() {
  if (currentRole === "it_support") {
    return `${pageHeader("Invoices", "Invoice access remains governed by the existing finance roles.", "Restricted", "no-action")}
      <section class="panel"><div class="table-empty">IT support has access to the page, but invoice and payment permissions are unchanged. Use an owner, admin, manager, supervisor, or accounts account for financial records.</div></section>`;
  }
  const unpaid = data.invoices.filter((invoice) => ["Unpaid", "Partially paid", "Overdue"].includes(invoice.status));
  const paidTotal = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  return `${pageHeader("Invoices", "Send invoices, track payments, and keep cash flowing.", "Create invoice")}
    <section class="stats-grid">${statCard("Recorded payments", money(paidTotal), "Confirmed", "Hosted invoice payment records", "↗")}${statCard("Outstanding", money(unpaid.reduce((sum, invoice) => sum + (invoice.balance || 0), 0)), "Across " + unpaid.length + " invoices", "Remaining invoice balance", "◷")}${statCard("Invoices", data.invoices.length, "Company-wide", "Stored in the hosted database", "✓")}${statCard("Overdue invoices", data.invoices.filter((invoice) => invoice.status === "Overdue").length, "Review due dates", "From issued invoices", "⚠")}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">Company invoices</h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="invoice-search" placeholder="Search invoices..." aria-label="Search invoices"></label></div></div><div id="invoices-table">${invoiceTable(data.invoices)}</div></section>
    <div class="secondary-heading"><h2>Payment records</h2><span>Transaction references and reconciliation status only</span></div>
    <section class="panel table-panel"><div class="table-wrap">${data.payments.length ? `<table><thead><tr><th>Invoice</th><th>Method</th><th>Reference</th><th>Amount</th><th>Status</th><th>Recorded</th></tr></thead><tbody>${data.payments.map((payment) => `<tr><td class="job-id">${escapeHTML(payment.invoice)}</td><td>${escapeHTML(payment.provider)}</td><td>${escapeHTML(payment.reference)}</td><td class="invoice-amount">${money(payment.amount)}</td><td>${statusBadge(payment.status === "confirmed" ? "Confirmed" : payment.status === "pending" ? "Pending reconciliation" : payment.status)}</td><td>${new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(payment.createdAt))}</td></tr>`).join("")}</tbody></table>` : '<div class="table-empty">No payment records yet. Record cash received or add a pending external-payment reference.</div>'}</div></section>`;
}

function teamPage() {
  const canInvite = ["owner", "admin", "manager", "supervisor", "it_support", "hr"].includes(currentRole);
  const canAssignElevatedRoles = ["owner", "admin", "it_support"].includes(currentRole);
  const canAssignOwnerRole = currentRole === "owner";
  const canEditOwnerAccounts = currentRole === "owner";
  const canManageAccess = currentRole === "owner";
  const roles = [
    ["advertising", "Advertising"],
    ["sales", "Sales"],
    ["service_advisor", "Service Advisor"],
    ["front_desk", "Front Desk"],
    ["receptionist", "Receptionist"],
    ["technician", "Technician"],
    ["bodyshop", "Bodyshop"],
    ["painter", "Painter"],
    ["panel_beater", "Panel Beater"],
    ["quality_controller", "Quality Controller"],
    ["parts_storekeeper", "Parts / Storekeeper"],
    ["inventory_controller", "Inventory Controller"],
    ["procurement", "Procurement"],
    ["driver", "Driver"],
    ["supervisor", "Supervisor"],
    ["accounts", "Accounts"],
    ["hr", "HR"],
    ["manager", "Manager"],
    ...(canAssignElevatedRoles ? [["it_support", "IT support"], ["admin", "Admin"]] : []),
    ...(canAssignOwnerRole ? [["owner", "Owner"]] : []),
  ];
  return `${pageHeader("Your team", "Assignments, productivity, and company accounts.", canInvite ? "Create user" : "Contact an administrator", canInvite ? "new-team" : "no-action")}
    <section class="stats-grid">${statCard("Company members", data.team.length, "Hosted accounts", "From company memberships", "♧")}${statCard("Assigned active jobs", data.team.reduce((sum, member) => sum + member.jobs, 0), "Across members", "From live job cards", "◷")}${statCard("Roles in use", new Set(data.team.map((member) => member.role)).size, "Company-scoped", "Assigned by administrators", "✓")}${statCard("User creation", ["owner", "admin", "manager", "supervisor", "it_support"].includes(currentRole) ? "Available" : "Restricted", ["owner", "admin", "it_support"].includes(currentRole) ? "Create passwords or send invitations" : "Send invitations", "Email account setup", "↗")}</section>
    <div class="secondary-heading"><h2>Company members</h2><span>${membershipPageAccessUnavailable ? "Page restrictions require a database update" : "Manage accounts and assignments"}</span></div><section class="team-grid">${data.team.length ? data.team.map((member) => {
      const anotherActiveOwner = member.role === "owner" &&
        data.team.some((candidate) => candidate.userId !== member.userId && candidate.role === "owner" && candidate.isActive);
      const canEditMember = canInvite && member.isActive &&
        (member.role !== "owner" || canEditOwnerAccounts) &&
        (member.userId !== currentUserId || currentRole === "owner") &&
        (canAssignElevatedRoles || !["admin", "it_support"].includes(member.role));
      const memberRoles = member.role === "owner" && !canAssignOwnerRole
        ? [...roles, ["owner", "Owner"]]
        : roles;
      const pageOptions = roleTools[member.role] || [];
      const selectedPages = member.allowedPages || pageOptions;
      return `<article class="team-card"><div class="team-card-top"><span class="customer-avatar">${initials(member.name)}</span><div><h3>${escapeHTML(member.name)}</h3><span class="team-role">${escapeHTML(member.email)}</span><span class="team-role">${escapeHTML(member.role)}</span></div></div><div class="team-stats"><span>Active jobs<br><strong>${member.jobs}</strong></span><span>Hours today<br><strong>${escapeHTML(member.hours)}</strong></span><span>Workspace access<br><strong>${member.isActive ? "Active" : "Removed"}</strong></span></div>${canEditMember ? `<form class="role-assignment" data-user-id="${escapeHTML(member.userId)}"><label for="name-${escapeHTML(member.userId)}">Member name</label><input id="name-${escapeHTML(member.userId)}" name="fullName" value="${escapeHTML(member.name)}" required><label for="email-${escapeHTML(member.userId)}">Work email</label><input id="email-${escapeHTML(member.userId)}" name="workEmail" type="email" maxlength="254" value="${escapeHTML(member.pendingWorkEmail || member.email)}" required><label for="role-${escapeHTML(member.userId)}">Company role</label><div><select id="role-${escapeHTML(member.userId)}" name="role" aria-label="Role for ${escapeHTML(member.name)}" ${member.role === "owner" && !anotherActiveOwner ? "disabled" : ""}>${memberRoles.map(([role, label]) => `<option value="${role}" ${role === member.role ? "selected" : ""}>${label}</option>`).join("")}</select><button class="button button-small" type="submit">Save changes</button></div><label for="password-${escapeHTML(member.userId)}">Your current password</label><input id="password-${escapeHTML(member.userId)}" name="confirmationPassword" type="password" autocomplete="off" required><p class="form-help">Login email changes stay pending until the user signs in and requests a verification email.</p></form>` : ""}${canManageAccess && member.isActive && member.role !== "owner" ? `<form class="page-access-form" data-user-id="${escapeHTML(member.userId)}" data-role="${escapeHTML(member.role)}"><fieldset><legend>Workspace page access</legend>${pageOptions.map((page) => `<label><input type="checkbox" name="allowedPages" value="${escapeHTML(page)}" ${selectedPages.includes(page) ? "checked" : ""} ${page === "overview" ? "disabled" : ""}>${escapeHTML(pageAccessLabels[page])}${page === "overview" ? " (required)" : ""}</label>`).join("")}</fieldset><label for="access-password-${escapeHTML(member.userId)}">Your current password</label><input id="access-password-${escapeHTML(member.userId)}" name="confirmationPassword" type="password" autocomplete="off" required><button class="button button-small" type="submit">Save page access</button></form>` : ""}${canManageAccess && (member.role !== "owner" || (member.userId === currentUserId && anotherActiveOwner)) ? `<button class="button button-small" type="button" data-member-access="${escapeHTML(member.userId)}" data-user-id="${escapeHTML(member.userId)}" data-active="${member.isActive}">${member.isActive ? "Remove workspace access" : "Restore workspace access"}</button>` : ""}</article>`;
    }).join("") : '<div class="table-empty">No company memberships are visible to this account.</div>'}</section>
    <div class="secondary-heading"><h2>Active jobs</h2><span>Company workload</span></div><section class="panel">${jobTable(data.jobs.filter((job) => !["Completed", "Cancelled"].includes(job.status)))}</section>`;
}

function inspectionsPage() {
  const templateCards = data.inspectionTemplates.map((template) => `<article class="inspection-card"><div class="inspection-top"><div><h3>${escapeHTML(template.name)}</h3><p>${escapeHTML(template.vehicle_type)} · ${template.items.length} checklist items</p></div><span class="vehicle-tag">${escapeHTML(template.vehicle_type)}</span></div><div class="checklist">${template.items.map((item) => `<span>${escapeHTML(item.label)}</span>`).join("")}</div></article>`).join("");
  return `${pageHeader("Digital inspections", "Record checklist results against a customer and vehicle.", canCreateInspections() ? "New inspection" : "Contact an administrator", canCreateInspections() ? "new-inspections" : "no-action")}
    <div class="secondary-heading"><h2>Inspection templates</h2><span>Saved for this workshop</span></div><section class="inspection-grid">${templateCards || '<div class="table-empty">No inspection templates are available.</div>'}</section>
    <div class="secondary-heading"><h2>Recent inspections</h2><span>${data.inspections.length} saved records</span></div>
    <section class="panel table-panel">${data.inspections.length ? `<div class="table-wrap"><table><thead><tr><th>Inspection</th><th>Customer</th><th>Vehicle</th><th>Date</th><th>Results</th><th>Status</th>${canEditWorkspaceData() ? "<th>Action</th>" : ""}</tr></thead><tbody>${data.inspections.map((inspection) => `<tr><td class="customer-cell">${escapeHTML(inspection.template)}</td><td>${escapeHTML(inspection.customer)}</td><td>${escapeHTML(inspection.vehicle)}</td><td>${escapeHTML(inspection.date)}</td><td>${inspection.attentionCount} attention · ${inspection.resultCount} checked</td><td>${statusBadge(inspection.status)}</td>${canEditWorkspaceData() ? `<td><button class="button button-small" data-edit-record="inspection" data-record-id="${escapeHTML(inspection.id)}">Edit</button></td>` : ""}</tr>`).join("")}</tbody></table></div>` : '<div class="table-empty">No inspections have been saved yet.</div>'}</section>`;
}

function reportsPage() {
  const financeRestricted = currentRole === "it_support";
  const paidTotal = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  const outstanding = data.invoices.reduce((sum, invoice) =>
    sum + (["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) ? invoice.balance || 0 : 0), 0);
  const serviceCounts = data.jobs.reduce((counts, job) => {
    counts[job.service] = (counts[job.service] || 0) + 1;
    return counts;
  }, {});
  const services = Object.entries(serviceCounts).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxServiceCount = Math.max(1, ...services.map(([, count]) => count));
  const turnaround = turnaroundMetrics();
  return `${pageHeader("Reports", "Current summary of records in your company workspace.", "Download report", "download-report")}
    <section class="report-highlight"><span class="stat-icon">↗</span><div><span>${financeRestricted ? "Finance records" : "Confirmed payment records"}</span><strong>${financeRestricted ? "Restricted" : money(paidTotal)}</strong></div></section>
    <section class="stats-grid" style="margin-top:16px">
      ${statCard("Customers", data.customers.length, "Live records", "Company customer directory", "♙")}
      ${statCard("Job cards", data.jobs.length, "Live records", "Across all statuses", "▤")}
      ${statCard("Outstanding balance", financeRestricted ? "Restricted" : money(outstanding), financeRestricted ? "Existing permissions" : "Issued invoices", financeRestricted ? "Finance permissions are unchanged" : "Based on payment records", "◷")}
      ${statCard("Inventory value", money(data.inventory.reduce((sum, item) => sum + item.stock * item.price, 0)), "Current stock", "Quantity × unit price", "▦")}
      ${statCard("Average turnaround", turnaround.average, `${turnaround.completed.length} timed jobs`, "Creation to first completion timestamp", "↗")}
    </section>
    <section class="panel table-panel"><div class="panel-header"><div><h2 class="panel-title">Completed job turnaround</h2><p class="panel-caption">Only jobs completed after timestamp tracking was enabled are included.</p></div></div>
      ${turnaround.completed.length ? `<div class="table-wrap"><table><thead><tr><th>Job</th><th>Customer</th><th>Created</th><th>Completed</th><th>Turnaround</th></tr></thead><tbody>${turnaround.completed.map((job) => {
        const elapsed = new Date(job.completedAt) - new Date(job.createdAt);
        const label = elapsed < 86400000 ? `${(elapsed / 3600000).toFixed(1)} hours` : `${(elapsed / 86400000).toFixed(1)} days`;
        return `<tr><td class="job-id">${escapeHTML(job.id)}</td><td>${escapeHTML(job.customer)}</td><td>${escapeHTML(new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(job.createdAt)))}</td><td>${escapeHTML(new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(job.completedAt)))}</td><td>${escapeHTML(label)}</td></tr>`;
      }).join("")}</tbody></table></div>` : '<div class="table-empty">Completed job turnaround will appear after a job is marked completed.</div>'}
    </section>
    <section class="panel table-panel"><div class="panel-header"><div><h2 class="panel-title">Job cards by service</h2><p class="panel-caption">Counts from hosted company job cards</p></div></div>
      ${services.length ? `<div class="report-bars">${services.map(([label, count]) => `<div class="bar-row"><span>${escapeHTML(label)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(count / maxServiceCount * 100)}%"></div></div><span class="bar-value">${count}</span></div>`).join("")}</div>` : '<div class="table-empty">No job card records to report yet.</div>'}
    </section>`;
}

function adminPage() {
  const activeJobs = data.jobs.filter((job) => !["Ready for pickup", "Completed", "Cancelled"].includes(job.status));
  const invoiceTotal = data.invoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
  const outstanding = data.invoices.reduce((sum, invoice) =>
    sum + (["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) ? Number(invoice.balance || 0) : 0), 0);
  const inventoryValue = data.inventory.reduce((sum, item) => sum + Number(item.stock || 0) * Number(item.price || 0), 0);
  const lowStock = data.inventory.filter((item) => item.stock <= item.minimum);
  const jobStatuses = ["In progress", "Awaiting parts", "Ready for pickup", "Completed", "Cancelled"];
  const invoiceStatuses = ["Draft", "Unpaid", "Partially paid", "Paid", "Overdue", "Void"];
  const financeRestricted = currentRole === "it_support";
  return `${pageHeader("Admin insights", "A live summary of the workshop records in this browser.", "Export all data", "export")}
    <section class="stats-grid">
      ${statCard("Active job cards", activeJobs.length, "Across all jobs", "Excludes ready, completed, and cancelled", "▤")}
      ${statCard("Customers", data.customers.length, "Customer records", "From the Customers tab", "♙")}
      ${statCard("Invoices issued", financeRestricted ? "Restricted" : money(invoiceTotal), financeRestricted ? "Existing permissions" : `${data.invoices.length} records`, financeRestricted ? "Invoice permissions are unchanged" : "Total of invoices in this browser", "▧")}
      ${statCard("Outstanding invoices", financeRestricted ? "Restricted" : money(outstanding), financeRestricted ? "Existing permissions" : "Not marked paid", financeRestricted ? "Finance permissions are unchanged" : "From the Invoices tab", "◷")}
      ${statCard("Inventory value", money(inventoryValue), `${data.inventory.length} items`, "Quantity × unit price", "▦")}
      ${statCard("Team members", data.team.length, "Team records", "From the Team tab", "♧")}
      ${statCard("Inspections", data.inspections.length, "Saved inspections", "From the Inspections tab", "☷")}
      ${statCard("Low-stock items", lowStock.length, "At or below minimum", "Needs a reorder review", "⚠")}
    </section>
    <section class="dashboard-grid">
      <article class="panel">
        <div class="panel-header"><div><h2 class="panel-title">Job status summary</h2><p class="panel-caption">${data.jobs.length} job cards across every status</p></div><button class="text-link" data-page="jobs">Open job cards&nbsp; →</button></div>
        <div class="inventory-list">${jobStatuses.map((status) => `<div class="inventory-item"><span class="part-copy"><strong>${escapeHTML(status)}</strong></span><span class="stock-level"><strong>${data.jobs.filter((job) => job.status === status).length}</strong><span>job cards</span></span></div>`).join("")}</div>
      </article>
      ${financeRestricted ? '<article class="panel"><div class="panel-header"><div><h2 class="panel-title">Invoice status summary</h2><p class="panel-caption">Finance permissions are unchanged.</p></div><button class="text-link" data-page="invoices">Open invoices&nbsp; →</button></div><div class="table-empty">Invoice and payment records are restricted to existing finance roles.</div></article>' : `<article class="panel">
        <div class="panel-header"><div><h2 class="panel-title">Invoice status summary</h2><p class="panel-caption">All invoice records</p></div><button class="text-link" data-page="invoices">Open invoices&nbsp; →</button></div>
        <div class="inventory-list">${invoiceStatuses.map((status) => {
          const invoices = data.invoices.filter((invoice) => invoice.status === status);
          const total = invoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
          return `<div class="inventory-item"><span class="part-copy"><strong>${escapeHTML(status)}</strong></span><span class="stock-level"><strong>${invoices.length}</strong><span>${money(total)}</span></span></div>`;
        }).join("")}</div>
      </article>`}
    </section>
    <section class="panel table-panel">
      <div class="panel-header"><div><h2 class="panel-title">Low-stock watchlist</h2><p class="panel-caption">Inventory items at or below their reorder minimum</p></div><button class="text-link" data-page="inventory">Open inventory&nbsp; →</button></div>
      ${lowStock.length ? inventoryTable(lowStock) : '<div class="table-empty">No items are currently at or below their minimum stock level.</div>'}
    </section>
    ${supportInboxSection()}
    <section class="admin-shortcuts" aria-label="Admin shortcuts">
      <button class="button" data-page="customers">View customers</button>
      <button class="button" data-page="team">View team</button>
      <button class="button" data-page="inspections">View inspections</button>
      <button class="button" data-page="reports">View reports</button>
    </section>`;
}

async function refreshSupportInbox() {
  if (!isAdmin || !supabaseClient || !currentShopId) return;
  supportInbox.loading = true;
  supportInbox.error = null;
  render();
  try {
    const [conversationsResult, ticketsResult] = await Promise.all([
      supabaseClient.from("support_conversations")
        .select("id,created_by_user_id,subject,status,created_at,updated_at")
        .eq("shop_id", currentShopId)
        .order("updated_at", { ascending: false }),
      supabaseClient.from("support_tickets")
        .select("id,conversation_id,title,status,created_at,updated_at")
        .eq("shop_id", currentShopId)
        .order("created_at", { ascending: false }),
    ]);
    if (conversationsResult.error) throw conversationsResult.error;
    if (ticketsResult.error) throw ticketsResult.error;
    supportInbox.conversations = conversationsResult.data || [];
    supportInbox.tickets = ticketsResult.data || [];
  } catch (error) {
    console.error("Could not load support inbox.", error);
    supportInbox.error = error.message || "Could not load support inbox.";
  } finally {
    supportInbox.loading = false;
    if (currentPage === "admin") render();
  }
}

async function openSupportChat(conversationId = null, adminView = isAdmin) {
  if (!supabaseClient || !currentShopId || !currentUserId) {
    toast("Sign in to a company workspace to use support chat.");
    return;
  }
  try {
    let conversation = null;
    if (conversationId) {
      const { data: result, error } = await supabaseClient.from("support_conversations")
        .select("id,created_by_user_id,subject,status,created_at,updated_at")
        .eq("shop_id", currentShopId).eq("id", conversationId).single();
      if (error) throw error;
      conversation = result;
    } else if (!adminView) {
      const { data: result, error } = await supabaseClient.from("support_conversations")
        .select("id,created_by_user_id,subject,status,created_at,updated_at")
        .eq("shop_id", currentShopId).eq("created_by_user_id", currentUserId).eq("status", "open")
        .order("updated_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      conversation = result;
    }
    await showSupportConversation(conversation, adminView);
  } catch (error) {
    console.error("Could not open support chat.", error);
    toast(error.message || "Could not open support chat.");
  }
}

async function showSupportConversation(conversation, adminView) {
  let messages = [];
  let ticket = null;
  if (conversation) {
    const [messagesResult, ticketResult] = await Promise.all([
      supabaseClient.from("support_messages")
        .select("id,sender_user_id,body,created_at")
        .eq("shop_id", currentShopId).eq("conversation_id", conversation.id)
        .order("created_at"),
      supabaseClient.from("support_tickets")
        .select("id,title,description,status,created_at")
        .eq("shop_id", currentShopId).eq("conversation_id", conversation.id).maybeSingle(),
    ]);
    if (messagesResult.error) throw messagesResult.error;
    if (ticketResult.error) throw ticketResult.error;
    messages = messagesResult.data || [];
    ticket = ticketResult.data;
  }
  const messageRows = messages.map((message) => {
    const isOwnMessage = message.sender_user_id === currentUserId;
    const sender = isOwnMessage ? "You" : adminView
      ? data.team.find((member) => member.userId === message.sender_user_id)?.name || "Team member"
      : "Admin support";
    return `<article class="support-message ${isOwnMessage ? "support-message-own" : ""}">
      <div class="support-message-meta"><strong>${escapeHTML(sender)}</strong><time>${escapeHTML(new Date(message.created_at).toLocaleString())}</time></div>
      <p>${escapeHTML(message.body)}</p>
    </article>`;
  }).join("");
  const ticketSummary = ticket
    ? `<div class="support-ticket-summary"><strong>Linked ticket: ${escapeHTML(ticket.title)}</strong><span>Status: ${escapeHTML(ticket.status.replaceAll("_", " "))}</span></div>`
    : "";
  dialogContent.innerHTML = `<section class="support-chat-dialog">
    <header class="dialog-header"><div><h2>${escapeHTML(conversation?.subject || "Chat with support")}</h2><p class="support-chat-caption">${adminView ? "Reply to the team member and log a ticket when needed." : "Your conversation is shared with your company administrators."}</p></div><button class="dialog-close" type="button" aria-label="Close dialog">×</button></header>
    ${ticketSummary}
    <div class="support-chat-messages" id="support-chat-messages">${messageRows || '<p class="support-chat-empty">Send a message to start your conversation with the admin team.</p>'}</div>
    <form class="support-chat-form" id="support-chat-form">
      <label for="support-chat-input">Message</label>
      <textarea id="support-chat-input" name="message" maxlength="4000" required placeholder="Type your message..."></textarea>
      <div class="support-chat-actions">
        ${adminView && conversation && !ticket ? '<button class="button" type="button" data-log-support-ticket>Log ticket</button>' : ""}
        <button class="button button-primary" type="submit">Send message</button>
      </div>
    </form>
  </section>`;
  dialogContent.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  const messageList = dialogContent.querySelector("#support-chat-messages");
  messageList.scrollTop = messageList.scrollHeight;
  const ticketButton = dialogContent.querySelector("[data-log-support-ticket]");
  if (ticketButton) ticketButton.addEventListener("click", () => openSupportTicketForm(conversation, messages));
  dialogContent.querySelector("#support-chat-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const sendButton = form.querySelector("[type='submit']");
    const body = String(new FormData(form).get("message") || "").trim();
    if (!body) return;
    sendButton.disabled = true;
    sendButton.textContent = "Sending...";
    try {
      let activeConversation = conversation;
      if (!activeConversation) {
        const { data: createdConversation, error: conversationError } = await supabaseClient
          .from("support_conversations")
          .insert({
            shop_id: currentShopId,
            created_by_user_id: currentUserId,
            subject: body.slice(0, 160),
          })
          .select("id,created_by_user_id,subject,status,created_at,updated_at").single();
        if (conversationError) throw conversationError;
        activeConversation = createdConversation;
      }
      const { error } = await supabaseClient.from("support_messages").insert({
        shop_id: currentShopId,
        conversation_id: activeConversation.id,
        sender_user_id: currentUserId,
        body,
      });
      if (error) throw error;
      await showSupportConversation(activeConversation, adminView);
      if (adminView) refreshSupportInbox();
    } catch (error) {
      console.error("Could not send support message.", error);
      toast(error.message || "Could not send support message.");
      sendButton.disabled = false;
      sendButton.textContent = "Send message";
    }
  });
  if (!dialog.open) dialog.showModal();
}

function renderTeamChatMessages(messages) {
  const messageList = dialogContent.querySelector("#team-chat-messages");
  if (!messageList) return;
  messageList.innerHTML = messages.map((message) => {
    const isOwnMessage = message.sender_user_id === currentUserId;
    const sender = isOwnMessage
      ? "You"
      : data.team.find((member) => member.userId === message.sender_user_id)?.name || "Team member";
    return `<article class="support-message ${isOwnMessage ? "support-message-own" : ""}">
      <div class="support-message-meta"><strong>${escapeHTML(sender)}</strong><time>${escapeHTML(new Date(message.created_at).toLocaleString())}</time></div>
      <p>${escapeHTML(message.body)}</p>
    </article>`;
  }).join("") || '<p class="support-chat-empty">No team messages yet. Start the conversation.</p>';
  messageList.scrollTop = messageList.scrollHeight;
}

async function refreshTeamChatMessages(shopId) {
  if (shopId !== currentShopId || !dialogContent.querySelector(".team-chat-dialog")) return;
  const { data: messages, error } = await supabaseClient.from("team_messages")
    .select("id,sender_user_id,body,created_at")
    .eq("shop_id", shopId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("Could not refresh team chat messages.", error);
    toast(error.message || "Could not refresh team chat.");
    return;
  }
  renderTeamChatMessages((messages || []).reverse());
}

async function openTeamChat() {
  if (!supabaseClient || !currentShopId || !currentUserId) {
    toast("Sign in to a company workspace to use team chat.");
    return;
  }
  try {
    const shopId = currentShopId;
    const { data: messages, error } = await supabaseClient.from("team_messages")
      .select("id,sender_user_id,body,created_at")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;

    dialogContent.innerHTML = `<section class="support-chat-dialog team-chat-dialog">
      <header class="dialog-header"><div><h2>Team chat</h2><p class="support-chat-caption">Messages are visible to active members of this workspace.</p></div><button class="dialog-close" type="button" aria-label="Close dialog">×</button></header>
      <div class="support-chat-messages" id="team-chat-messages"></div>
      <form class="support-chat-form" id="team-chat-form">
        <label for="team-chat-input">Message</label>
        <textarea id="team-chat-input" name="message" maxlength="4000" required placeholder="Message your team..."></textarea>
        <div class="support-chat-actions"><button class="button button-primary" type="submit">Send message</button></div>
      </form>
    </section>`;
    renderTeamChatMessages((messages || []).reverse());
    dialogContent.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
    dialogContent.querySelector("#team-chat-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const input = form.querySelector("textarea");
      const sendButton = form.querySelector("[type='submit']");
      const body = input.value.trim();
      if (!body) return;
      sendButton.disabled = true;
      try {
        const { error: sendError } = await supabaseClient.from("team_messages").insert({
          shop_id: shopId,
          sender_user_id: currentUserId,
          body,
        });
        if (sendError) throw sendError;
        input.value = "";
        await refreshTeamChatMessages(shopId);
      } catch (sendError) {
        console.error("Could not send team chat message.", sendError);
        toast(sendError.message || "Could not send team chat message.");
      } finally {
        if (sendButton.isConnected) sendButton.disabled = false;
      }
    });

    if (teamChatChannel) await supabaseClient.removeChannel(teamChatChannel);
    teamChatChannel = supabaseClient.channel(`team-chat-${shopId}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "team_messages",
        filter: `shop_id=eq.${shopId}`,
      }, () => refreshTeamChatMessages(shopId))
      .subscribe();
    void refreshTeamChatMessages(shopId);
    dialog.addEventListener("close", () => {
      if (teamChatChannel) {
        const channel = teamChatChannel;
        teamChatChannel = null;
        void supabaseClient.removeChannel(channel);
      }
    }, { once: true });
    if (!dialog.open) dialog.showModal();
  } catch (error) {
    console.error("Could not open team chat.", error);
    toast(error.message || "Could not open team chat.");
  }
}

function openSupportTicketForm(conversation, messages) {
  const transcript = messages.map((message) => {
    const sender = message.sender_user_id === currentUserId
      ? "You"
      : data.team.find((member) => member.userId === message.sender_user_id)?.name || "Team member";
    return `${sender}: ${message.body}`;
  }).join("\n");
  const description = `Logged from support chat:\n${transcript}`.slice(0, 4000);
  dialogContent.innerHTML = `<form class="form-dialog support-ticket-form" id="support-ticket-form">
    <div class="dialog-header"><h2>Log support ticket</h2><button class="dialog-close" type="button" aria-label="Close dialog">×</button></div>
    <div class="dialog-form"><div class="form-grid">
      <div class="form-field full"><label for="ticket-title">Ticket title *</label><input id="ticket-title" name="title" maxlength="160" value="${escapeHTML(conversation.subject)}" required></div>
      <div class="form-field full"><label for="ticket-description">Details *</label><textarea id="ticket-description" name="description" maxlength="4000" required>${escapeHTML(description)}</textarea></div>
      <p class="form-help">This ticket stays linked to the full support conversation.</p>
    </div><div class="dialog-actions"><button class="button" type="button" data-cancel>Cancel</button><button class="button button-primary" type="submit">Create ticket</button></div></div>
  </form>`;
  dialogContent.querySelector(".dialog-close").addEventListener("click", () => showSupportConversation(conversation, true));
  dialogContent.querySelector("[data-cancel]").addEventListener("click", () => showSupportConversation(conversation, true));
  dialogContent.querySelector("#support-ticket-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitButton = form.querySelector("[type='submit']");
    const formData = new FormData(form);
    submitButton.disabled = true;
    submitButton.textContent = "Creating...";
    try {
      const { error } = await supabaseClient.from("support_tickets").insert({
        shop_id: currentShopId,
        conversation_id: conversation.id,
        title: String(formData.get("title") || "").trim(),
        description: String(formData.get("description") || "").trim(),
        created_by_user_id: currentUserId,
      });
      if (error) throw error;
      await refreshSupportInbox();
      await showSupportConversation(conversation, true);
      toast("Support ticket logged and linked to this conversation.");
    } catch (error) {
      console.error("Could not log support ticket.", error);
      toast(error.message || "Could not log support ticket.");
      submitButton.disabled = false;
      submitButton.textContent = "Create ticket";
    }
  });
}

function supportInboxSection() {
  const ticketByConversation = new Map(supportInbox.tickets.map((ticket) => [ticket.conversation_id, ticket]));
  const conversationRows = supportInbox.conversations.map((conversation) => {
    const requester = data.team.find((member) => member.userId === conversation.created_by_user_id);
    const ticket = ticketByConversation.get(conversation.id);
    return `<article class="support-inbox-row">
      <div class="support-inbox-copy">
        <strong>${escapeHTML(conversation.subject)}</strong>
        <span>${escapeHTML(requester?.name || "Company member")} · ${escapeHTML(new Date(conversation.updated_at).toLocaleString())}</span>
        ${ticket ? `<span>Ticket: ${escapeHTML(ticket.title)} · ${statusBadge(ticket.status.replaceAll("_", " "))}</span>` : '<span>No ticket logged yet</span>'}
      </div>
      <div class="support-inbox-actions">
        <button class="button button-small" type="button" data-support-conversation="${escapeHTML(conversation.id)}">Open chat</button>
        ${ticket ? `<label class="support-status-label">Ticket status<select data-ticket-status="${escapeHTML(ticket.id)}" aria-label="Ticket status for ${escapeHTML(ticket.title)}">${[["open", "Open"], ["in_progress", "In progress"], ["resolved", "Resolved"]].map(([value, label]) => `<option value="${value}" ${ticket.status === value ? "selected" : ""}>${label}</option>`).join("")}</select></label>` : ""}
      </div>
    </article>`;
  }).join("");
  return `<section class="panel support-inbox-panel">
    <div class="panel-header"><div><h2 class="panel-title">Support inbox</h2><p class="panel-caption">Staff chats and tickets linked to their conversation history</p></div><button class="text-link" type="button" data-action="refresh-support">Refresh&nbsp; ↻</button></div>
    ${supportInbox.loading ? '<div class="table-empty">Loading support conversations…</div>' : ""}
    ${supportInbox.error ? `<div class="table-empty" role="alert">${escapeHTML(supportInbox.error)}</div>` : ""}
    ${!supportInbox.loading && !supportInbox.error && !conversationRows ? '<div class="table-empty">No support conversations yet.</div>' : ""}
    ${conversationRows ? `<div class="support-inbox-list">${conversationRows}</div>` : ""}
  </section>`;
}

function itSupportPage() {
  const theme = siteSettings.appTheme || "forest";
  const servicesText = siteSettings.services.map((service) => `${service.name} | ${service.description}`).join("\n");
  return `${pageHeader("Website and IT", "Manage team access, app appearance, and the public business website.", "Export app data", "export")}
    <section class="stats-grid">
      ${statCard("Workspace database", "Connected", "Supabase", "Authenticated company workspace", "✓")}
      ${statCard("Website settings", siteSettingsUnavailable ? "Unavailable" : "Connected", "site_content", siteSettingsUnavailable ? "Apply the site-management migration before publishing." : "Published content is available.", siteSettingsUnavailable ? "!" : "✓")}
      ${statCard("Company records", data.jobs.length + data.customers.length + data.inventory.length + data.invoices.length + data.team.length, "Across modules", "Loaded from the hosted database", "▤")}
      ${statCard("PayFast checkout", window.NDLOVU_SUPABASE?.payfastCheckoutEnabled === true ? "Enabled" : "Setup required", "Hosted payment", "Card and bank details are never stored here", "◎")}
      ${statCard("Active role", escapeHTML(currentRole || "Member"), "Company account", "Authenticated workspace access", "⌘")}
    </section>
    <section class="panel site-theme-panel">
      <div class="panel-header"><div><h2 class="panel-title">App theme and font</h2><p class="panel-caption">Preview a shared engineering-inspired look. Save and publish to apply it to the public website.</p></div></div>
      <div class="theme-options" role="radiogroup" aria-label="App theme">
        ${Object.entries(window.NDLOVU_THEME_PALETTES).map(([key, palette]) => `<button class="theme-option ${theme === key ? "selected" : ""}" type="button" data-theme="${key}" role="radio" aria-checked="${theme === key}">
          <span class="theme-swatch" style="background:linear-gradient(135deg,${palette.primary},${palette.dark})"></span><strong>${escapeHTML(palette.label || key)}</strong>${theme === key ? '<span class="theme-check">✓</span>' : ""}
        </button>`).join("")}
      </div>
      <label class="site-editor-field">Font family
        <select id="site-app-font">${Object.keys(window.NDLOVU_FONT_STACKS).map((font) => `<option value="${escapeHTML(font)}" ${siteSettings.appFont === font ? "selected" : ""}>${escapeHTML(font)}</option>`).join("")}</select>
      </label>
    </section>
    <form class="panel site-content-editor" id="site-content-form">
      <div class="panel-header"><div><h2 class="panel-title">Public website and services catalogue</h2><p class="panel-caption">${siteSettingsUnavailable ? "Website settings are unavailable. Apply the site-management migration and reload before publishing." : "Changes are published to the public website when saved. Leave contact details blank until confirmed."}</p></div></div>
      <div class="site-editor-grid">
        <label class="site-editor-field">Business name<input name="brandName" maxlength="100" required value="${escapeHTML(siteSettings.brandName)}"></label>
        <label class="site-editor-field">Phone number<input name="contactPhone" maxlength="40" value="${escapeHTML(siteSettings.contactPhone)}" placeholder="Optional"></label>
        <label class="site-editor-field site-editor-wide">Company logo URL<input id="site-logo-url" name="logoUrl" maxlength="2048" value="${escapeHTML(siteSettings.logoUrl)}" placeholder="Optional https image URL"><small>Clear the URL and publish to remove the custom logo.</small></label>
        <label class="site-editor-field site-editor-wide">Upload company logo<input id="site-logo-upload" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"><small>JPEG, PNG, WebP, GIF, or AVIF, up to 5 MB. Save and publish after upload.</small></label>
        <label class="site-editor-field site-editor-wide">Homepage headline<input name="heroTitle" maxlength="120" required value="${escapeHTML(siteSettings.heroTitle)}"></label>
        <label class="site-editor-field site-editor-wide">Homepage description<textarea name="heroDescription" maxlength="500" required rows="3">${escapeHTML(siteSettings.heroDescription)}</textarea></label>
        <label class="site-editor-field">Catalogue heading<input name="catalogueTitle" maxlength="100" required value="${escapeHTML(siteSettings.catalogueTitle)}"></label>
        <label class="site-editor-field">Catalogue introduction<input name="catalogueDescription" maxlength="250" required value="${escapeHTML(siteSettings.catalogueDescription)}"></label>
        <label class="site-editor-field">Website layout
          <select name="layout">
            <option value="classic" ${siteSettings.layout === "classic" ? "selected" : ""}>Classic split</option>
            <option value="centered" ${siteSettings.layout === "centered" ? "selected" : ""}>Centered</option>
            <option value="editorial" ${siteSettings.layout === "editorial" ? "selected" : ""}>Editorial</option>
          </select>
          <small>Choose the layout style used by the public website.</small>
        </label>
        <label class="site-editor-field site-editor-wide">Business location<input name="location" maxlength="200" value="${escapeHTML(siteSettings.location)}" placeholder="Optional"></label>
        <label class="site-editor-field site-editor-wide">Services catalogue
          <textarea name="services" rows="6" placeholder="Service name | Short description">${escapeHTML(servicesText)}</textarea>
          <small>One confirmed service per line, formatted as: name | description. Leave blank to hide services until you add them.</small>
        </label>
        <label class="site-editor-field site-editor-wide">Photo URLs
          <textarea id="site-photo-urls" name="photos" rows="3" placeholder="One public image URL per line">${escapeHTML(siteSettings.photos.join("\n"))}</textarea>
          <small>Upload photos below or add secure https image URLs.</small>
        </label>
        <label class="site-editor-field site-editor-wide">Upload photos<input id="site-photo-upload" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple><small>JPEG, PNG, WebP, GIF, or AVIF images up to 10 MB each.</small></label>
        <label class="site-editor-field site-editor-wide">Video URLs<textarea id="site-video-urls" name="videos" rows="3" placeholder="YouTube, Vimeo, or uploaded video URLs">${escapeHTML(siteSettings.videos.join("\n"))}</textarea><small>Add YouTube/Vimeo links or upload MP4, WebM, and Ogg clips below.</small></label>
        <label class="site-editor-field site-editor-wide">Upload videos<input id="site-video-upload" type="file" accept="video/mp4,video/webm,video/ogg" multiple><small>MP4, WebM, or Ogg clips, up to 50 MB each.</small></label>
      </div>
      <div class="site-editor-actions"><button class="button button-primary" type="submit" ${siteSettingsUnavailable ? "disabled" : ""}>Save and publish website</button></div>
    </form>
    <div class="it-support-grid">
      <section class="panel">
        <div class="panel-header"><div><h2 class="panel-title">Workspace health</h2><p class="panel-caption">Hosted company data and browser appearance controls</p></div></div>
        <div class="health-list">
          <div class="health-item"><span class="health-icon">◎</span><span><strong>Refresh workspace</strong><small>Reload company records through authenticated access</small></span><button class="button button-small" data-action="refresh-workspace">Refresh</button></div>
          <div class="health-item"><span class="health-icon">↻</span><span><strong>Export app data</strong><small>Download an authorized JSON copy of current workspace records</small></span><button class="button button-small" data-action="export">Export</button></div>
          <div class="health-item"><span class="health-icon">↻</span><span><strong>Refresh company records</strong><small>Reload customer, job, inventory, and invoice data</small></span><button class="button button-small" data-action="refresh-workspace">Refresh</button></div>
        </div>
      </section>
    </div>
    <section class="panel table-panel">
      <div class="panel-header"><div><h2 class="panel-title">App maintenance</h2><p class="panel-caption">Company workspace tools</p></div></div>
      <div class="maintenance-actions">
        <button class="button" data-page="team">Manage team</button>
        <button class="button" data-page="customers">Manage customers</button>
        <button class="button" data-page="inventory">Manage inventory</button>
        <button class="button" data-page="invoices">Manage invoices</button>
        <button class="button" data-page="reports">View reports</button>
      </div>
    </section>`;
}

function hrPayrollPage() {
  if (!["owner", "hr"].includes(currentRole)) {
    return `${pageHeader("HR & Payroll", "Confidential employee pay periods and payroll records.", "Restricted", "no-action")}
      <section class="panel"><div class="table-empty">Payroll permissions are unchanged and remain limited to owner and HR roles.</div></section>`;
  }
  const totals = data.payroll.reduce((sum, record) => sum + record.net, 0);
  const paid = data.payroll.filter((record) => record.status === "paid").reduce((sum, record) => sum + record.net, 0);
  const rows = data.payroll.length ? `<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Pay period</th><th>Basic</th><th>Allowances</th><th>Deductions</th><th>Net pay</th><th>Status</th></tr></thead><tbody>${data.payroll.map((record) => `<tr><td class="customer-cell">${escapeHTML(record.employee)}</td><td>${escapeHTML(record.periodStart)} to ${escapeHTML(record.periodEnd)}</td><td>${money(record.basic)}</td><td>${money(record.allowances)}</td><td>${money(record.deductions)}</td><td class="invoice-amount">${money(record.net)}</td><td>${statusBadge(record.status === "paid" ? "Paid" : "Draft")}</td></tr>`).join("")}</tbody></table></div>` : '<div class="table-empty">No payroll records have been created.</div>';
  return `${pageHeader("HR & Payroll", "Confidential employee pay periods and payroll records.", "", "")}
    ${payrollUnavailable ? '<section class="panel"><div class="table-empty">Payroll records are unavailable. Apply the latest payroll database migration and reload.</div></section>' : ""}
    <section class="stats-grid">${statCard("Net payroll", money(totals), "This period", "All visible payroll records", "R")}${statCard("Paid", money(paid), "Processed", "Completed payroll records", "✓")}${statCard("Employees", data.payroll.length ? new Set(data.payroll.map((record) => record.employee)).size : 0, "Payroll entries", "Unique employee names", "♧")}${statCard("Access", "Owner & HR", "Restricted", "Confidential role-based access", "◉")}</section>
    <section class="panel">
      <div class="panel-header"><div><h2 class="panel-title">Create payroll record</h2><p class="panel-caption">Confidential HR information</p></div></div>
      <form class="payroll-form" id="payroll-form">
        <label>Employee name<input name="employeeName" maxlength="120" required></label>
        <label>Period start<input name="periodStart" type="date" required></label>
        <label>Period end<input name="periodEnd" type="date" required></label>
        <label>Basic salary<input name="basicSalary" type="number" min="0" step="0.01" value="0" required></label>
        <label>Allowances<input name="allowances" type="number" min="0" step="0.01" value="0" required></label>
        <label>Deductions<input name="deductions" type="number" min="0" step="0.01" value="0" required></label>
        <label>Status<select name="status"><option value="draft">Draft</option><option value="paid">Paid</option></select></label>
        <button class="button button-primary" type="submit">Save payroll record</button>
      </form>
    </section>
    <section class="panel table-panel"><div class="panel-header"><div><h2 class="panel-title">Payroll register</h2><p class="panel-caption">Salary periods and net payments</p></div></div>${rows}</section>`;
}

const pageRenderers = { overview: overviewPage, jobs: jobsPage, customers: customersPage, inventory: inventoryPage, invoices: invoicesPage, team: teamPage, inspections: inspectionsPage, reports: reportsPage, hr: hrPayrollPage, admin: adminPage, "it-support": itSupportPage };
const pageNames = { overview: "Overview", jobs: "Job cards", customers: "Customers", inventory: "Inventory", invoices: "Invoices", team: "Team", inspections: "Inspections", reports: "Reports", hr: "HR & Payroll", admin: "Admin insights", "it-support": "Website & IT" };

function render() {
  if (!canAccessPage(currentPage)) {
    currentPage = "overview";
    storeWorkspacePage();
  }
  const pendingEmail = data.team.find((member) => member.userId === currentUserId)?.pendingWorkEmail;
  pageContent.innerHTML = `${pendingEmail ? `<section class="pending-email-notice"><div><strong>Confirm your login email change</strong><span>${escapeHTML(pendingEmail)} is pending. Your current login remains active until you verify it.</span></div><button class="button button-small" type="button" data-send-email-verification="${escapeHTML(pendingEmail)}">Send verification email</button></section>` : ""}${pageRenderers[currentPage]()}`;
  document.getElementById("breadcrumb-current").textContent = pageNames[currentPage];
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === currentPage));
  const adminLink = document.querySelector(".admin-nav-link");
  adminLink.hidden = !canAccessPage("admin");
  const itLink = document.querySelector(".it-nav-link");
  itLink.hidden = !canAccessPage("it-support");
  const hrLink = document.querySelector(".hr-nav-link");
  hrLink.hidden = !canAccessPage("hr");
  document.querySelectorAll(".nav-link[data-page]").forEach((link) => {
    link.hidden = !canAccessPage(link.dataset.page);
  });
  if (currentRole === "advertising") {
    document.getElementById("breadcrumb-current").textContent = "Share website";
    const overviewLink = document.querySelector('.nav-link[data-page="overview"]');
    if (overviewLink) overviewLink.innerHTML = '<span class="nav-icon">↗</span>Share website';
  }
  const profileName = currentUserId ? currentUserName || "Company account" : "Company account";
  const profileRole = currentUserId ? currentRole || "Member" : "Sign in required";
  document.getElementById("role-avatar").textContent = initials(profileName);
  document.getElementById("role-copy").innerHTML = currentUserId
    ? `${escapeHTML(profileName)}<span>${escapeHTML(profileRole)} · Authenticated</span>`
    : `${escapeHTML(profileName)}<span>${escapeHTML(profileRole)}</span>`;
  const profileButton = document.getElementById("role-toggle");
  profileButton.setAttribute("aria-label", `Profile for ${profileName}`);
  profileButton.title = `Profile — ${profileName}`;
  document.getElementById("profile-menu-name").textContent = profileName;
  document.getElementById("profile-menu-role").textContent = profileRole;
  document.title = `${siteSettings.brandName} — Workshop workspace`;
  document.querySelector(".brand-name").textContent = siteSettings.brandName;
  document.querySelector(".shop-name").innerHTML = `${escapeHTML(siteSettings.brandName)}<span>Independent garage</span>`;
  document.querySelector(".auth-brand strong").textContent = siteSettings.brandName;
  applyCompanyLogo();
  document.getElementById("job-nav-count").textContent = data.jobs.filter((job) => job.status !== "Ready for pickup").length;
  const notificationDot = document.getElementById("notification-dot");
  notificationDot.hidden = workspaceNotifications().length === 0;
  bindPageEvents();
}

function workspaceNotifications() {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const alerts = [];
  if (canAccessPage("jobs")) {
    data.jobs.filter((job) => job.dueAt && job.dueAt < today && !["Ready for pickup", "Completed", "Cancelled"].includes(job.status))
      .forEach((job) => alerts.push({ title: `${job.id} is overdue`, detail: `${job.customer} · ${job.service}`, page: "jobs", icon: "◷" }));
  }
  if (canAccessPage("inventory")) {
    data.inventory.filter((item) => Number(item.stock) <= Number(item.minimum))
      .forEach((item) => alerts.push({ title: `${item.name} is low`, detail: `${item.stock} in stock · reorder level ${item.minimum}`, page: "inventory", icon: "⚙" }));
  }
  if (canAccessPage("invoices")) {
    data.invoices.filter((invoice) => invoice.status === "Overdue")
      .forEach((invoice) => alerts.push({ title: `${invoice.id} is overdue`, detail: `${invoice.customer} · ${money(invoice.balance)} outstanding`, page: "invoices", icon: "▧" }));
  }
  return alerts;
}

function openNotifications() {
  const alerts = workspaceNotifications();
  dialogContent.innerHTML = `<section class="notification-center" aria-labelledby="notification-title">
    <header class="notification-center-header"><div><p class="eyebrow">WORKSPACE ALERTS</p><h2 id="notification-title">Notifications</h2></div><button class="icon-button" type="button" data-close-notifications aria-label="Close notifications">×</button></header>
    ${alerts.length ? `<div class="notification-list">${alerts.map((alert, index) => `<button class="notification-item" type="button" data-notification-page="${alert.page}" data-notification-index="${index}"><span class="notification-item-icon" aria-hidden="true">${alert.icon}</span><span><strong>${escapeHTML(alert.title)}</strong><small>${escapeHTML(alert.detail)}</small></span><span class="notification-chevron" aria-hidden="true">›</span></button>`).join("")}</div>` : `<div class="notification-empty"><span aria-hidden="true">✓</span><strong>You’re all caught up</strong><p>There are no current workshop alerts.</p></div>`}
    <footer class="notification-center-footer"><span>${alerts.length} active alert${alerts.length === 1 ? "" : "s"}</span><button class="button button-small" type="button" data-close-notifications>Done</button></footer>
  </section>`;
  dialog.showModal();
  dialogContent.querySelectorAll("[data-close-notifications]").forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialogContent.querySelectorAll("[data-notification-page]").forEach((button) => button.addEventListener("click", () => {
    const page = button.dataset.notificationPage;
    dialog.close();
    navigate(page);
  }));
}

function navigate(page) {
  if (!pageRenderers[page] || !canAccessPage(page)) return;
  currentPage = page;
  storeWorkspacePage();
  document.getElementById("sidebar").classList.remove("open");
  render();
  if (page === "admin") refreshSupportInbox();
}

function bindPageEvents() {
  pageContent.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.page)));
  pageContent.querySelectorAll("[data-share-public-site]").forEach((button) => button.addEventListener("click", () => {
    if (currentRole !== "advertising") return;
    void sharePublicWebsite(button.dataset.sharePublicSite);
  }));
  const payrollForm = document.getElementById("payroll-form");
  if (payrollForm) payrollForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!["owner", "hr"].includes(currentRole)) {
      toast("Payroll access is restricted to authorized company roles.");
      return;
    }
    const submitButton = payrollForm.querySelector("[type='submit']");
    submitButton.disabled = true;
    try {
      const formData = new FormData(payrollForm);
      const periodStart = String(formData.get("periodStart"));
      const periodEnd = String(formData.get("periodEnd"));
      if (periodEnd < periodStart) throw new Error("The pay period end date must be after the start date.");
      const { error } = await supabaseClient.from("payroll_records").insert({
        shop_id: currentShopId,
        employee_name: String(formData.get("employeeName")).trim(),
        period_start: periodStart,
        period_end: periodEnd,
        basic_salary: Number(formData.get("basicSalary")),
        allowances: Number(formData.get("allowances")),
        deductions: Number(formData.get("deductions")),
        status: String(formData.get("status")),
        created_by: currentUserId,
      });
      if (error) throw error;
      await loadWorkspaceData(currentRole);
      render();
      toast("Payroll record saved.");
    } catch (error) {
      console.error("Could not save payroll record.", error);
      toast(error.message || "Payroll record could not be saved.");
    } finally {
      submitButton.disabled = false;
    }
  });
  pageContent.querySelectorAll("[data-action^='new-']").forEach((button) => button.addEventListener("click", () => {
    openForm(button.dataset.action === "new-purchase-order" ? "purchase-orders" : currentPage);
  }));
  pageContent.querySelectorAll("[data-member-access]").forEach((button) => button.addEventListener("click", async () => {
    const active = button.dataset.active !== "true";
    const action = active ? "restore access to" : "remove access for";
    if (!window.confirm(`Are you sure you want to ${action} this member?`)) return;
    const confirmationPassword = window.prompt(`Enter your current password to confirm ${action} this member.`);
    if (confirmationPassword === null) return;
    button.disabled = true;
    try {
      const { data: result, error } = await supabaseClient.functions.invoke("set-company-user-access", {
        body: {
          shopId: currentShopId,
          userId: button.dataset.userId,
          active,
          confirmationPassword,
        },
      });
      if (error) throw error;
      if (result?.error) throw new Error(result.error);
      if (!active && button.dataset.userId === currentUserId) {
        window.location.reload();
        return;
      }
      await loadWorkspaceData(currentRole);
      render();
      toast(result?.message || "Workspace access updated.");
    } catch (error) {
      console.error("Could not update company member access.", error);
      toast(error.message || "Could not update workspace access.");
      button.disabled = false;
    }
  }));
  pageContent.querySelectorAll(".role-assignment").forEach((form) => form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector("[type='submit']");
    submitButton.disabled = true;
    submitButton.textContent = "Saving...";
    try {
      const { data: result, error } = await supabaseClient.functions.invoke("update-company-user-role", {
        body: {
          shopId: currentShopId,
          userId: form.dataset.userId,
          fullName: new FormData(form).get("fullName"),
          workEmail: new FormData(form).get("workEmail"),
          role: form.querySelector('select[name="role"]').value,
          confirmationPassword: new FormData(form).get("confirmationPassword"),
        },
      });
      if (error) throw error;
      if (result?.error) throw new Error(result.error);
      if (form.dataset.userId === currentUserId) {
        window.location.reload();
        return;
      }
      await loadWorkspaceData(currentRole);
      render();
      toast(result?.message || "Company role updated.");
    } catch (error) {
      console.error("Could not update company member role.", error);
      toast(error.message || "Could not update company role.");
    } finally {
      form.querySelector('[name="confirmationPassword"]').value = "";
      if (submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = "Save changes";
      }
    }
  }));
  pageContent.querySelectorAll(".page-access-form").forEach((form) => form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submitButton = form.querySelector("[type='submit']");
    submitButton.disabled = true;
    submitButton.textContent = "Saving...";
    try {
      const { data: result, error } = await supabaseClient.functions.invoke("update-company-user-role", {
        body: {
          shopId: currentShopId,
          userId: form.dataset.userId,
          role: form.dataset.role,
          allowedPages: [...form.querySelectorAll('input[name="allowedPages"]:checked')].map((input) => input.value),
          confirmationPassword: new FormData(form).get("confirmationPassword"),
        },
      });
      if (error) throw error;
      if (result?.error) throw new Error(result.error);
      await loadWorkspaceData(currentRole);
      render();
      toast(result?.message || "Workspace page access updated.");
    } catch (error) {
      console.error("Could not update workspace page access.", error);
      toast(error.message || "Could not update workspace page access.");
    } finally {
      form.querySelector('[name="confirmationPassword"]').value = "";
      if (submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = "Save page access";
      }
    }
  }));
  pageContent.querySelectorAll("[data-theme]").forEach((button) => button.addEventListener("click", () => {
    siteSettings.appTheme = button.dataset.theme;
    pageContent.querySelectorAll("[data-theme]").forEach((option) => {
      const selected = option === button;
      option.classList.toggle("selected", selected);
      option.setAttribute("aria-checked", String(selected));
      option.querySelector(".theme-check")?.remove();
      if (selected) option.insertAdjacentHTML("beforeend", '<span class="theme-check">✓</span>');
    });
    applyTheme(siteSettings.appTheme, siteSettings.appFont);
  }));
  const fontSelector = document.getElementById("site-app-font");
  if (fontSelector) fontSelector.addEventListener("change", () => {
    siteSettings.appFont = fontSelector.value;
    applyTheme(siteSettings.appTheme, siteSettings.appFont);
  });
  const siteForm = document.getElementById("site-content-form");
  if (siteForm) siteForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(siteForm);
    const submitButton = siteForm.querySelector("[type='submit']");
    submitButton.disabled = true;
    submitButton.textContent = "Publishing...";
    try {
      const services = String(formData.get("services") || "").split(/\r?\n/).map((line) => {
        const [name, ...descriptionParts] = line.split("|");
        return { name: name.trim(), description: descriptionParts.join("|").trim() };
      }).filter((service) => service.name || service.description);
      if (services.some((service) => !service.name || !service.description)) {
        throw new Error("Each catalogue line needs a service name and description separated by |.");
      }
      const settings = {
        ...siteSettings,
        brandName: String(formData.get("brandName") || "").trim(),
        logoUrl: parseLogoUrl(formData.get("logoUrl")),
        heroTitle: String(formData.get("heroTitle") || "").trim(),
        heroDescription: String(formData.get("heroDescription") || "").trim(),
        catalogueTitle: String(formData.get("catalogueTitle") || "").trim(),
        catalogueDescription: String(formData.get("catalogueDescription") || "").trim(),
        contactPhone: String(formData.get("contactPhone") || "").trim(),
        location: String(formData.get("location") || "").trim(),
        layout: websiteLayouts.includes(formData.get("layout")) ? String(formData.get("layout")) : "classic",
        services,
        photos: parsePhotoUrls(formData.get("photos")),
        videos: parseVideoUrls(formData.get("videos")),
        appFont: fontSelector.value,
      };
      const nextMedia = new Set([...settings.photos, ...settings.videos, settings.logoUrl].filter(Boolean));
      const obsoleteMediaPaths = [...new Set(
        [...siteSettings.photos, ...siteSettings.videos, siteSettings.logoUrl]
          .filter(Boolean)
          .filter((url) => !nextMedia.has(url))
          .map(getWebsiteMediaObjectPath)
          .filter(Boolean),
      )];
      if (!settings.brandName || !settings.heroTitle || !settings.heroDescription ||
          !settings.catalogueTitle || !settings.catalogueDescription) {
        throw new Error("Business name, homepage text, and catalogue heading are required.");
      }
      const { error } = await supabaseClient.from("site_content").upsert({
        shop_id: currentShopId,
        settings,
        is_published: true,
      }, { onConflict: "shop_id" });
      if (error) throw error;
      let cleanupFailed = false;
      if (obsoleteMediaPaths.length) {
        try {
          const { error: cleanupError } = await supabaseClient.storage.from("website-media").remove(obsoleteMediaPaths);
          if (cleanupError) {
            cleanupFailed = true;
            console.error("Website was published, but removed media could not be deleted.", cleanupError);
          }
        } catch (cleanupError) {
          cleanupFailed = true;
          console.error("Website was published, but removed media could not be deleted.", cleanupError);
        }
      }
      siteSettings = settings;
      applyTheme(siteSettings.appTheme, siteSettings.appFont);
      render();
      toast(cleanupFailed
        ? "Website published, but some removed media could not be deleted from storage."
        : "Website changes saved and published.");
    } catch (error) {
      console.error("Could not save public website content.", error);
      toast(error.message || "Website changes could not be saved.");
    } finally {
      if (submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = "Save and publish website";
      }
    }
  });
  const logoUpload = document.getElementById("site-logo-upload");
  if (logoUpload) logoUpload.addEventListener("change", async () => {
    const logoField = document.getElementById("site-logo-url");
    const file = logoUpload.files[0];
    let uploadedPath = null;
    try {
      if (!file) return;
      const extension = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/gif": "gif",
        "image/avif": "avif",
      }[file.type];
      if (!extension) throw new Error("Upload a JPEG, PNG, WebP, GIF, or AVIF company logo.");
      if (file.size > 5 * 1024 * 1024) throw new Error("The company logo must be 5 MB or smaller.");
      uploadedPath = `${currentShopId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabaseClient.storage.from("website-media").upload(uploadedPath, file, {
        cacheControl: "3600",
        contentType: file.type,
        upsert: false,
      });
      if (error) throw error;
      const { data: publicUrl } = supabaseClient.storage.from("website-media").getPublicUrl(uploadedPath);
      logoField.value = publicUrl.publicUrl;
      toast("Logo uploaded. Save and publish to apply it.");
    } catch (error) {
      if (uploadedPath) {
        try {
          const { error: cleanupError } = await supabaseClient.storage.from("website-media").remove([uploadedPath]);
          if (cleanupError) console.error("Could not clean up the failed company logo upload.", cleanupError);
        } catch (cleanupError) {
          console.error("Could not clean up the failed company logo upload.", cleanupError);
        }
      }
      console.error("Could not upload the company logo.", error);
      toast(error.message || "Company logo could not be uploaded.");
    } finally {
      logoUpload.value = "";
    }
  });
  const photoUpload = document.getElementById("site-photo-upload");
  if (photoUpload) photoUpload.addEventListener("change", async () => {
    const photosField = document.getElementById("site-photo-urls");
    const uploadedUrls = [];
    const uploadedPaths = [];
    try {
      for (const file of photoUpload.files) {
        if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"].includes(file.type)) {
          throw new Error("Upload a JPEG, PNG, WebP, GIF, or AVIF photo.");
        }
        if (file.size > 10 * 1024 * 1024) throw new Error("Each photo must be 10 MB or smaller.");
        const extension = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/gif": "gif",
          "image/avif": "avif",
        }[file.type];
        const path = `${currentShopId}/${crypto.randomUUID()}.${extension}`;
        const { error } = await supabaseClient.storage.from("website-media").upload(path, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false,
        });
        if (error) throw error;
        uploadedPaths.push(path);
        const { data: publicUrl } = supabaseClient.storage.from("website-media").getPublicUrl(path);
        uploadedUrls.push(publicUrl.publicUrl);
      }
      photosField.value = [...photosField.value.split(/\r?\n/).map((url) => url.trim()).filter(Boolean), ...uploadedUrls].join("\n");
      if (uploadedUrls.length) toast(`${uploadedUrls.length} photo${uploadedUrls.length === 1 ? "" : "s"} uploaded. Save and publish to show them.`);
    } catch (error) {
      if (uploadedPaths.length) {
        try {
          const { error: cleanupError } = await supabaseClient.storage.from("website-media").remove(uploadedPaths);
          if (cleanupError) console.error("Could not clean up partially uploaded website photos.", cleanupError);
        } catch (cleanupError) {
          console.error("Could not clean up partially uploaded website photos.", cleanupError);
        }
      }
      console.error("Could not upload website photos.", error);
      toast(error.message || "Photos could not be uploaded.");
    } finally {
      photoUpload.value = "";
    }
  });
  const videoUpload = document.getElementById("site-video-upload");
  if (videoUpload) videoUpload.addEventListener("change", async () => {
    const videosField = document.getElementById("site-video-urls");
    const uploadedUrls = [];
    const uploadedPaths = [];
    try {
      for (const file of videoUpload.files) {
        const extension = { "video/mp4": "mp4", "video/webm": "webm", "video/ogg": "ogv" }[file.type];
        if (!extension) throw new Error("Upload an MP4, WebM, or Ogg video.");
        if (file.size > 50 * 1024 * 1024) throw new Error("Each video must be 50 MB or smaller.");
        const path = `${currentShopId}/${crypto.randomUUID()}.${extension}`;
        const { error } = await supabaseClient.storage.from("website-media").upload(path, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false,
        });
        if (error) throw error;
        uploadedPaths.push(path);
        const { data: publicUrl } = supabaseClient.storage.from("website-media").getPublicUrl(path);
        uploadedUrls.push(publicUrl.publicUrl);
      }
      videosField.value = [...videosField.value.split(/\r?\n/).map((url) => url.trim()).filter(Boolean), ...uploadedUrls].join("\n");
      if (uploadedUrls.length) toast(`${uploadedUrls.length} video${uploadedUrls.length === 1 ? "" : "s"} uploaded. Save and publish to show them.`);
    } catch (error) {
      if (uploadedPaths.length) {
        try {
          const { error: cleanupError } = await supabaseClient.storage.from("website-media").remove(uploadedPaths);
          if (cleanupError) console.error("Could not clean up partially uploaded website videos.", cleanupError);
        } catch (cleanupError) {
          console.error("Could not clean up partially uploaded website videos.", cleanupError);
        }
      }
      console.error("Could not upload website videos.", error);
      toast(error.message || "Videos could not be uploaded.");
    } finally {
      videoUpload.value = "";
    }
  });
  const jobSearch = document.getElementById("job-search");
  if (jobSearch) jobSearch.addEventListener("input", () => {
    const query = jobSearch.value.toLowerCase();
    const filtered = data.jobs.filter((job) => (jobFilter === "All jobs" || job.status === jobFilter) && Object.values(job).some((value) => String(value).toLowerCase().includes(query)));
    document.getElementById("jobs-table").innerHTML = jobTable(filtered, true);
    bindJobCompletionEvents();
  });
  const jobStatus = document.getElementById("job-filter");
  if (jobStatus) jobStatus.addEventListener("change", () => { jobFilter = jobStatus.value; render(); });
  const customerSearch = document.getElementById("customer-search");
  if (customerSearch) customerSearch.addEventListener("input", () => {
    const query = customerSearch.value.toLowerCase();
    document.getElementById("customers-table").innerHTML = customerTable(data.customers.filter((person) => Object.values(person).some((value) => String(value).toLowerCase().includes(query))));
  });
  const inventorySearch = document.getElementById("inventory-search");
  if (inventorySearch) inventorySearch.addEventListener("input", () => {
    const query = inventorySearch.value.toLowerCase();
    document.getElementById("inventory-table").innerHTML = inventoryTable(data.inventory.filter((item) => Object.values(item).some((value) => String(value).toLowerCase().includes(query))));
  });
  const invoiceSearch = document.getElementById("invoice-search");
  if (invoiceSearch) invoiceSearch.addEventListener("input", () => {
    const query = invoiceSearch.value.toLowerCase();
    document.getElementById("invoices-table").innerHTML = invoiceTable(data.invoices.filter((invoice) => Object.values(invoice).some((value) => String(value).toLowerCase().includes(query))));
    bindPayments();
  });
  bindPayments();
  bindJobCompletionEvents();
  bindPurchaseOrderEvents();
  pageContent.querySelectorAll("[data-action='export']").forEach((button) => button.addEventListener("click", exportData));
  pageContent.querySelectorAll("[data-action='download-report']").forEach((button) => button.addEventListener("click", downloadReport));
  pageContent.querySelectorAll("[data-action='scan-barcode']").forEach((button) => button.addEventListener("click", () => toast("Barcode scanning is not implemented. Enter the SKU manually.")));
  pageContent.querySelectorAll("[data-action='assign-job']").forEach((button) => button.addEventListener("click", () => openForm("jobs")));
  pageContent.querySelectorAll("[data-action='start-inspection']").forEach((button) => button.addEventListener("click", () => openForm("inspections")));
  pageContent.querySelectorAll("[data-theme]").forEach((button) => button.addEventListener("click", () => {
    applyTheme(button.dataset.theme);
    render();
    toast(`${button.querySelector("strong").textContent} theme applied.`);
  }));
  pageContent.querySelectorAll("[data-action='refresh-workspace']").forEach((button) => button.addEventListener("click", async () => {
    try {
      await loadWorkspaceData(currentRole);
      render();
      toast("Company records refreshed.");
    } catch (error) {
      console.error("Could not refresh company records.", error);
      toast(error.message || "Company records could not be refreshed.");
    }
  }));
  pageContent.querySelectorAll("[data-support-conversation]").forEach((button) => button.addEventListener("click", () => {
    openSupportChat(button.dataset.supportConversation, true);
  }));
  pageContent.querySelectorAll("[data-action='refresh-support']").forEach((button) => button.addEventListener("click", refreshSupportInbox));
  pageContent.querySelectorAll("[data-ticket-status]").forEach((select) => select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      const { error } = await supabaseClient.from("support_tickets")
        .update({ status: select.value }).eq("shop_id", currentShopId).eq("id", select.dataset.ticketStatus);
      if (error) throw error;
      await refreshSupportInbox();
      toast("Support ticket status updated.");
    } catch (error) {
      console.error("Could not update support ticket status.", error);
      toast(error.message || "Could not update ticket status.");
      select.disabled = false;
    }
  }));
}

function bindPayments() {
  pageContent.querySelectorAll("[data-pay]").forEach((button) => button.addEventListener("click", () => openForm("payments", button.dataset.pay)));
  pageContent.querySelectorAll("[data-payfast-checkout]:not(:disabled)").forEach((button) => button.addEventListener("click", () => beginPayFastCheckout(button)));
}

async function beginPayFastCheckout(button) {
  button.disabled = true;
  button.textContent = "Preparing...";
  try {
    const { data: checkout, error } = await supabaseClient.functions.invoke("payfast-checkout", {
      body: { shopId: currentShopId, invoiceId: button.dataset.payfastCheckout },
    });
    if (error) throw error;
    const allowedUrls = [
      "https://sandbox.payfast.co.za/eng/process",
      "https://www.payfast.co.za/eng/process",
    ];
    if (!checkout || !allowedUrls.includes(checkout.url) || !checkout.fields || typeof checkout.fields !== "object") {
      throw new Error("The checkout service returned an invalid payment form.");
    }
    const form = document.createElement("form");
    form.method = "post";
    form.action = checkout.url;
    for (const [name, value] of Object.entries(checkout.fields)) {
      if (typeof value !== "string") throw new Error("The checkout service returned invalid payment fields.");
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = name;
      input.value = value;
      form.append(input);
    }
    document.body.append(form);
    form.submit();
  } catch (error) {
    console.error("Could not start online invoice checkout.", error);
    toast(error.message || "Online checkout could not be started.");
    button.disabled = false;
    button.textContent = "Pay online";
  }
}

function bindJobCompletionEvents() {
  pageContent.querySelectorAll("[data-complete-job]").forEach((button) => button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Saving...";
    try {
      const { error } = await supabaseClient.from("job_cards")
        .update({ status: "completed" })
        .eq("shop_id", currentShopId)
        .eq("id", button.dataset.completeJob);
      if (error) throw error;
      await loadWorkspaceData(currentRole);
      render();
      toast("Job completed and turnaround time recorded.");
    } catch (error) {
      console.error("Could not complete the job card.", error);
      toast(error.message || "Could not complete the job card.");
      button.disabled = false;
      button.textContent = "Mark completed";
    }
  }));
}

function bindPurchaseOrderEvents() {
  pageContent.querySelectorAll("[data-receive-order]").forEach((button) => button.addEventListener("click", async () => {
    const order = data.purchaseOrders.find((item) => item.id === button.dataset.receiveOrder);
    if (!order) return;
    const items = order.items
      .filter((item) => item.received < item.ordered)
      .map((item) => ({ item_id: item.id, quantity: item.ordered - item.received }));
    button.disabled = true;
    button.textContent = "Receiving...";
    try {
      if (!items.length) throw new Error("This purchase order has no remaining quantities to receive.");
      const { error } = await supabaseClient.rpc("receive_purchase_order", {
        target_shop_id: currentShopId,
        target_order_id: order.id,
        received_items: items,
      });
      if (error) throw error;
      await loadWorkspaceData(currentRole);
      render();
      toast(`${order.number} received and inventory updated.`);
    } catch (error) {
      console.error("Could not receive the purchase order.", error);
      toast(error.message || "Could not receive the purchase order.");
      button.disabled = false;
      button.textContent = "Receive remaining";
    }
  }));
}

function openForm(kind, selectedInvoiceId = null) {
  const config = {
    overview: ["New job card", "jobs"],
    jobs: ["New job card", "jobs"],
    customers: ["Add customer", "customers"],
    inventory: ["Add inventory item", "inventory"],
    invoices: ["Create invoice", "invoices"],
    "purchase-orders": ["Create purchase order", "purchase_orders"],
    team: ["Create company user", "team"],
    inspections: ["New inspection", "inspections"],
    payments: ["Record invoice payment", "payments"],
  };
  const [title, type] = config[kind] || config.jobs;
  const field = (name, label, placeholder = "", typeName = "text", required = false) => `<div class="form-field"><label for="field-${name}">${label}${required ? " *" : ""}</label><input id="field-${name}" name="${name}" type="${typeName}" placeholder="${placeholder}" ${required ? "required" : ""}></div>`;
  let fields = "";
  const customerOptions = `<option value="">Select a customer</option>${data.customers.map((customer) => `<option value="${escapeHTML(customer.id)}">${escapeHTML(customer.name)}</option>`).join("")}`;
  const vehicleOptions = data.vehicles.map((vehicle) => {
    const customer = data.customers.find((item) => item.id === vehicle.customer_id);
    return `<option value="${escapeHTML(vehicle.id)}" data-customer="${escapeHTML(vehicle.customer_id)}">${escapeHTML(`${vehicle.make} ${vehicle.model}${vehicle.registration ? ` · ${vehicle.registration}` : ""}${customer ? ` · ${customer.name}` : ""}`)}</option>`;
  }).join("");
  const purchaseItemOptions = data.inventory.map((item) =>
    `<option value="${escapeHTML(item.id)}">${escapeHTML(`${item.name} · ${item.sku}`)}</option>`
  ).join("");
  const purchaseOrderLine = (index) => `<div class="purchase-order-line">
    <div class="form-field"><label for="po-item-${index}">Inventory item *</label><select id="po-item-${index}" name="purchaseItem" required><option value="">Select an item</option>${purchaseItemOptions}</select></div>
    <div class="form-field"><label for="po-quantity-${index}">Quantity *</label><input id="po-quantity-${index}" name="purchaseQuantity" type="number" min="1" step="1" value="1" required></div>
    <div class="form-field"><label for="po-cost-${index}">Unit cost (ZAR) *</label><input id="po-cost-${index}" name="purchaseUnitCost" type="number" min="0" step="0.01" value="0" required></div>
    <button class="button button-small" type="button" data-remove-po-line>Remove item</button>
  </div>`;
  const inspectionChecklist = (templateId) => {
    const template = data.inspectionTemplates.find((item) => item.id === templateId);
    if (!template) return '<p class="form-help">No inspection template is available.</p>';
    return template.items.map((item) => `<div class="form-field"><label for="result-${escapeHTML(item.id)}">${escapeHTML(item.label)} *</label><select id="result-${escapeHTML(item.id)}" name="result-${escapeHTML(item.id)}" required><option value="">Select result</option><option value="pass">Pass</option><option value="attention">Needs attention</option><option value="fail">Fail</option><option value="not_applicable">Not applicable</option></select></div>`).join("");
  };
  if (type === "jobs") fields = `<div class="form-field"><label for="field-customer">Customer *</label><select id="field-customer" name="customer" required>${customerOptions}</select></div>
    <div class="form-field"><label for="field-vehicle">Vehicle</label><select id="field-vehicle" name="vehicle"><option value="">No vehicle linked</option>${vehicleOptions}</select></div>
    ${field("service", "Service / repair summary", "What needs doing?", "text", true)}
    <div class="form-field"><label for="field-priority">Priority</label><select id="field-priority" name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
    <div class="form-field"><label for="field-status">Status</label><select id="field-status" name="status"><option value="in_progress">In progress</option><option value="awaiting_parts">Awaiting parts</option><option value="ready_for_pickup">Ready for pickup</option></select></div>
    <label class="form-field"><span>Due date</span><input name="due" type="date"></label>
    <label class="form-field"><span>Assignment</span><select name="assignment"><option value="">Unassigned</option><option value="me">Assign to me</option></select></label>`;
  if (type === "customers") fields = `${field("name", "Full name", "Customer name", "text", true)}${field("phone", "Phone number", "+27 82 000 0000", "tel")}${field("email", "Email address", "name@email.com", "email")}
    <div class="form-field"><label for="field-make">Vehicle make</label><input id="field-make" name="make" placeholder="e.g. Toyota"></div>
    <div class="form-field"><label for="field-model">Vehicle model</label><input id="field-model" name="model" placeholder="e.g. Corolla"></div>
    ${field("year", "Model year", "2022", "number")}${field("registration", "Registration", "e.g. CA 123-456")}`;
  if (type === "inventory") fields = `${field("name", "Part name", "e.g. Oil filter", "text", true)}${field("sku", "SKU / barcode", "Scan or enter code", "text", true)}${field("category", "Category", "e.g. Filters")}${field("stock", "Quantity in stock", "0", "number", true)}${field("minimum", "Minimum stock level", "5", "number")}${field("price", "Unit price (ZAR)", "0", "number", true)}`;
  if (type === "invoices") fields = `<div class="form-field"><label for="field-customer">Customer *</label><select id="field-customer" name="customer" required>${customerOptions}</select></div>${field("description", "Line item description", "Service or parts", "text", true)}${field("amount", "Amount (ZAR)", "0.00", "number", true)}<div class="form-field"><label for="field-due">Due date</label><input id="field-due" name="due" type="date"></div><p class="form-help">Tax is set to 0% until your company tax settings are confirmed.</p>`;
  if (type === "purchase_orders") fields = `<div class="form-field"><label for="field-supplier">Supplier *</label><input id="field-supplier" name="supplier" required maxlength="200" placeholder="Supplier or parts provider"></div>
    <div class="form-field"><label for="field-order-notes">Notes</label><textarea id="field-order-notes" name="orderNotes" rows="2"></textarea></div>
    <div id="purchase-order-lines">${purchaseOrderLine(0)}</div>
    <button class="button button-small" id="add-purchase-order-line" type="button" ${data.inventory.length ? "" : "disabled"}>＋ Add another item</button>
    ${data.inventory.length ? "" : '<p class="form-help">Add an inventory item before creating a purchase order.</p>'}`;
  if (type === "payments") {
    const invoice = data.invoices.find((item) => item.dbId === selectedInvoiceId);
    fields = `<div class="form-field"><label>Invoice</label><input value="${escapeHTML(invoice?.id || "")} · ${escapeHTML(invoice?.customer || "")} · Balance ${money(invoice?.balance || 0)}" disabled></div>
      ${field("amount", "Amount received (ZAR)", "0.00", "number", true)}
      <div class="form-field"><label for="field-provider">Payment method</label><select id="field-provider" name="provider"><option value="cash">Cash received</option><option value="eft">EFT / bank transfer</option><option value="card">Card terminal</option><option value="other">Other</option></select></div>
      ${field("reference", "Receipt / provider reference", "Reference only — never enter card or bank credentials")}
      <p class="form-help">Only cash can be confirmed here. EFT and card references remain pending until independently reconciled. Use the invoice's PayFast checkout when configured. Never enter card numbers or bank login details.</p>`;
  }
  if (type === "team") {
    const roles = [
      ["advertising", "Advertising"],
      ["sales", "Sales"],
      ["service_advisor", "Service Advisor"],
      ["front_desk", "Front Desk"],
      ["receptionist", "Receptionist"],
      ["technician", "Technician"],
      ["bodyshop", "Bodyshop"],
      ["painter", "Painter"],
      ["panel_beater", "Panel Beater"],
      ["quality_controller", "Quality Controller"],
      ["parts_storekeeper", "Parts / Storekeeper"],
      ["inventory_controller", "Inventory Controller"],
      ["procurement", "Procurement"],
      ["driver", "Driver"],
      ["supervisor", "Supervisor"],
      ["accounts", "Accounts"],
      ["hr", "HR"],
      ["manager", "Manager"],
      ...( ["owner", "admin", "it_support"].includes(currentRole) ? [["it_support", "IT support"], ["admin", "Admin"]] : []),
      ...( ["owner", "admin"].includes(currentRole) ? [["owner", "Owner"]] : []),
    ];
    fields = `${field("name", "Full name", "e.g. Alex Morgan", "text", true)}${field("email", "Work email", "name@company.co.za", "email", true)}
      <div class="form-field"><label for="field-role">Company role *</label><select id="field-role" name="role" required>${roles.map(([role, label]) => `<option value="${role}">${label}</option>`).join("")}</select></div>
      <div class="form-field"><label for="field-confirmation-password">Your current password *</label><input id="field-confirmation-password" name="confirmationPassword" type="password" autocomplete="off" required></div>
      ${["owner", "admin", "it_support"].includes(currentRole) ? `${field("password", "Initial password", "At least 12 characters", "password")}<p class="form-help">Owner, admin, and IT support can set an initial password. Leave blank to send an email invitation instead.</p><div class="form-field"><label for="field-confirm-password">Confirm initial password</label><input id="field-confirm-password" name="confirmPassword" type="password" minlength="12" autocomplete="new-password"></div>` : '<p class="form-help">Leave password setup to an owner, admin, or IT support account. This account will send an email invitation.</p>'}`;
  }
  if (type === "inspections") {
    const templates = data.inspectionTemplates;
    fields = `<div class="form-field"><label for="field-template">Inspection template *</label><select id="field-template" name="template" required>${templates.map((template) => `<option value="${escapeHTML(template.id)}">${escapeHTML(template.name)}</option>`).join("")}</select></div>
      <div class="form-field"><label for="field-customer">Customer *</label><select id="field-customer" name="customer" required>${customerOptions}</select></div>
      <div class="form-field"><label for="field-vehicle">Vehicle</label><select id="field-vehicle" name="vehicle"><option value="">No vehicle linked</option>${vehicleOptions}</select></div>
      <div id="inspection-checklist" class="form-grid">${inspectionChecklist(templates[0]?.id)}</div>
      <div class="form-field"><label for="field-inspection-notes">Inspection notes</label><textarea id="field-inspection-notes" name="inspectionNotes" rows="3"></textarea></div>
      <label class="form-field"><span><input type="checkbox" name="complete" value="yes"> Mark inspection complete</span></label>`;
  }
  const saveLabel = { jobs: "job card", customers: "customer", inventory: "item", invoices: "invoice", purchase_orders: "purchase order", payments: "payment record", team: "team member", inspections: "inspection" }[type];
  dialogContent.innerHTML = `<form class="form-dialog" method="dialog" id="entry-form"><div class="dialog-header"><h2>${title}</h2><button class="dialog-close" type="button" aria-label="Close dialog">×</button></div><div class="dialog-form"><div class="form-grid">${fields}</div><div class="dialog-actions"><button class="button" type="button" data-cancel>Cancel</button><button class="button button-primary" type="submit">Save ${saveLabel}</button></div></div></form>`;
  dialogContent.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialogContent.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  const addPurchaseOrderLine = dialogContent.querySelector("#add-purchase-order-line");
  if (addPurchaseOrderLine) addPurchaseOrderLine.addEventListener("click", () => {
    const lines = dialogContent.querySelectorAll(".purchase-order-line");
    dialogContent.querySelector("#purchase-order-lines").insertAdjacentHTML("beforeend", purchaseOrderLine(lines.length));
  });
  dialogContent.querySelector("#purchase-order-lines")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-remove-po-line]")) {
      const lines = dialogContent.querySelectorAll(".purchase-order-line");
      if (lines.length > 1) event.target.closest(".purchase-order-line").remove();
    }
  });
  dialogContent.querySelector("#field-template")?.addEventListener("change", (event) => {
    dialogContent.querySelector("#inspection-checklist").innerHTML = inspectionChecklist(event.target.value);
  });
  dialogContent.querySelector("#entry-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const value = (name) => String(formData.get(name) || "").trim();
    if (["jobs", "customers", "inventory", "invoices", "payments", "purchase_orders", "inspections"].includes(type)) {
      if (!supabaseClient || !currentShopId) {
        toast("Sign in to a company workspace before saving records.");
        return;
      }
      const submitButton = event.currentTarget.querySelector("[type='submit']");
      submitButton.disabled = true;
      submitButton.textContent = "Saving...";
      try {
        const amount = Number(value("amount"));
        if (type === "customers") {
          const hasVehicleDetails = ["make", "model", "year", "registration"].some((key) => value(key));
          if (hasVehicleDetails && (!value("make") || !value("model"))) {
            throw new Error("Enter both vehicle make and model, or leave all vehicle fields blank.");
          }
          const year = value("year") ? Number(value("year")) : null;
          if (year && (!Number.isInteger(year) || year < 1886 || year > 2200)) {
            throw new Error("Enter a valid vehicle model year.");
          }
          const { data: customer, error } = await supabaseClient.from("customers").insert({
            shop_id: currentShopId,
            full_name: value("name"),
            email: value("email") || null,
            phone: value("phone") || null,
          }).select("id").single();
          if (error) throw error;
          if (value("make") || value("model")) {
            const { error: vehicleError } = await supabaseClient.from("vehicles").insert({
              shop_id: currentShopId,
              customer_id: customer.id,
              make: value("make"),
              model: value("model"),
              model_year: year,
              registration: value("registration") || null,
            });
            if (vehicleError) {
              const { error: customerCleanupError } = await supabaseClient.from("customers").delete()
                .eq("id", customer.id).eq("shop_id", currentShopId);
              if (customerCleanupError) console.error("Could not remove customer after vehicle creation failed.", customerCleanupError);
              throw vehicleError;
            }
          }
        } else if (type === "jobs") {
          const customerId = value("customer");
          if (!customerId) throw new Error("Add a customer before creating a job card.");
          const vehicleOption = dialogContent.querySelector("#field-vehicle").selectedOptions[0];
          if (value("vehicle") && vehicleOption.dataset.customer !== customerId) {
            throw new Error("Choose a vehicle belonging to the selected customer.");
          }
          const due = value("due");
          const { error } = await supabaseClient.from("job_cards").insert({
            shop_id: currentShopId,
            customer_id: customerId,
            vehicle_id: value("vehicle") || null,
            summary: value("service"),
            status: value("status") || "in_progress",
            priority: value("priority") || "normal",
            assigned_to: value("assignment") === "me" ? currentUserId : null,
            due_at: due ? new Date(`${due}T23:59:59`).toISOString() : null,
            created_by: currentUserId,
          });
          if (error) throw error;
        } else if (type === "inventory") {
          const stock = Number(value("stock"));
          const minimum = Number(value("minimum") || 0);
          const price = Number(value("price"));
          if (!Number.isInteger(stock) || stock < 0 || !Number.isInteger(minimum) || minimum < 0 || !Number.isFinite(price) || price < 0) {
            throw new Error("Enter valid non-negative stock, reorder quantity, and unit price.");
          }
          const { data: item, error } = await supabaseClient.from("inventory_items").insert({
            shop_id: currentShopId,
            name: value("name"),
            sku: value("sku"),
            category: value("category") || "General",
            quantity_on_hand: 0,
            reorder_level: minimum,
            unit_price: price,
          }).select("id").single();
          if (error) throw error;
          if (stock > 0) {
            const { error: movementError } = await supabaseClient.from("inventory_movements").insert({
              shop_id: currentShopId,
              inventory_item_id: item.id,
              quantity_delta: stock,
              reason: "Opening stock received",
              created_by: currentUserId,
            });
            if (movementError) {
              const { error: itemCleanupError } = await supabaseClient.from("inventory_items").delete()
                .eq("id", item.id).eq("shop_id", currentShopId);
              if (itemCleanupError) console.error("Could not remove inventory item after opening stock failed.", itemCleanupError);
              throw movementError;
            }
          }
        } else if (type === "invoices") {
          if (!Number.isFinite(amount) || amount <= 0) throw new Error("Invoice amount must be greater than zero.");
          const dueDate = value("due");
          const { error } = await supabaseClient.rpc("create_issued_invoice", {
            target_shop_id: currentShopId,
            target_customer_id: value("customer"),
            item_description: value("description"),
            item_quantity: 1,
            item_unit_price: amount,
            invoice_due_at: dueDate ? new Date(`${dueDate}T23:59:59`).toISOString() : null,
          });
          if (error) throw error;
        } else if (type === "payments") {
          const invoice = data.invoices.find((item) => item.dbId === selectedInvoiceId);
          if (!invoice) throw new Error("The selected invoice is no longer available.");
          if (!Number.isFinite(amount) || amount <= 0 || amount > invoice.balance) {
            throw new Error(`Payment must be greater than zero and no more than the remaining balance (${money(invoice.balance)}).`);
          }
          const provider = value("provider");
          const { error } = await supabaseClient.from("payments").insert({
            shop_id: currentShopId,
            invoice_id: invoice.dbId,
            provider,
            provider_reference: value("reference") || null,
            status: provider === "cash" ? "confirmed" : "pending",
            amount,
            currency: "ZAR",
          });
          if (error) throw error;
        } else if (type === "purchase_orders") {
          const items = [...event.currentTarget.querySelectorAll(".purchase-order-line")].map((line) => ({
            inventory_item_id: line.querySelector("[name='purchaseItem']").value,
            quantity: Number(line.querySelector("[name='purchaseQuantity']").value),
            unit_cost: Number(line.querySelector("[name='purchaseUnitCost']").value),
          }));
          if (!items.length || items.some((item) => !item.inventory_item_id ||
              !Number.isInteger(item.quantity) || item.quantity < 1 ||
              !Number.isFinite(item.unit_cost) || item.unit_cost < 0)) {
            throw new Error("Choose inventory items and enter valid quantities and unit costs.");
          }
          const { error } = await supabaseClient.rpc("create_purchase_order", {
            target_shop_id: currentShopId,
            supplier_name: value("supplier"),
            requested_items: items,
            order_notes: value("orderNotes") || null,
          });
          if (error) throw error;
        } else if (type === "inspections") {
          const customerId = value("customer");
          const vehicleId = value("vehicle") || null;
          const vehicleOption = dialogContent.querySelector("#field-vehicle").selectedOptions[0];
          if (vehicleId && vehicleOption.dataset.customer !== customerId) {
            throw new Error("Choose a vehicle belonging to the selected customer.");
          }
          const template = data.inspectionTemplates.find((item) => item.id === value("template"));
          if (!template || !customerId) throw new Error("Select an inspection template and customer.");
          const results = template.items.map((item) => ({
            item_id: item.id,
            result: value(`result-${item.id}`),
          }));
          if (results.some((result) => !result.result)) {
            throw new Error("Select a result for every inspection checklist item.");
          }
          const { error } = await supabaseClient.rpc("create_inspection_run", {
            target_shop_id: currentShopId,
            target_template_id: template.id,
            target_customer_id: customerId,
            target_vehicle_id: vehicleId,
            target_job_card_id: null,
            result_items: results,
            inspection_notes: value("inspectionNotes") || null,
            mark_complete: value("complete") === "yes",
          });
          if (error) throw error;
        }
        await loadWorkspaceData(currentRole);
        dialog.close();
        render();
        toast(`${saveLabel.charAt(0).toUpperCase()}${saveLabel.slice(1)} saved to the company database.`);
      } catch (error) {
        console.error(`Could not save ${type} to the company database.`, error);
        toast(error.message || `Could not save ${saveLabel}.`);
      } finally {
        submitButton.disabled = false;
        submitButton.textContent = `Save ${saveLabel}`;
      }
      return;
    }
    if (type === "jobs") {
      data.jobs.unshift({ id: `JC-${String(data.jobs.length + 1).padStart(4, "0")}`, customer: value("customer"), vehicle: value("vehicle"), plate: value("plate") || "—", service: value("service"), status: "In progress", tech: value("tech") || "Unassigned", due: value("due") || "Today", priority: "Normal" });
    } else if (type === "customers") {
      data.customers.unshift({ name: value("name"), email: value("email") || "—", phone: value("phone"), vehicles: value("vehicles") || "—", visits: 0, spent: 0 });
    } else if (type === "inventory") {
      data.inventory.unshift({ name: value("name"), sku: value("sku"), category: value("category") || "General", stock: Number(value("stock")), minimum: Number(value("minimum")) || 0, price: Number(value("price")) });
    } else if (type === "team") {
      if (!supabaseClient || !currentShopId) {
        toast("Authentication and a company workspace are required to create users.");
        return;
      }
      const password = value("password");
      const confirmPassword = value("confirmPassword");
      if (password || confirmPassword) {
        if (password !== confirmPassword) {
          toast("The initial passwords do not match.");
          return;
        }
        if (password.length < 12) {
          toast("The initial password must contain at least 12 characters.");
          return;
        }
      }
      const submitButton = event.currentTarget.querySelector("[type='submit']");
      const form = event.currentTarget;
      submitButton.disabled = true;
      submitButton.textContent = "Creating...";
      try {
        const { data: result, error } = await supabaseClient.functions.invoke("create-company-user", {
          body: {
            fullName: value("name"),
            email: value("email"),
            role: value("role"),
            shopId: currentShopId,
            password: password || undefined,
            confirmationPassword: value("confirmationPassword"),
            redirectTo: appRedirectUrl(),
          },
        });
        if (error) throw error;
        if (result?.error) throw new Error(result.error);
        await loadWorkspaceData(currentRole);
        dialog.close();
        render();
        toast(result?.message || "Company invitation sent.");
      } catch (error) {
        console.error("Could not create company user.", error);
        toast(error.message || "The user could not be created. Check the user-creation function deployment.");
      } finally {
        form.querySelector('[name="confirmationPassword"]').value = "";
        if (submitButton.isConnected) {
          submitButton.disabled = false;
          submitButton.textContent = "Save team member";
        }
      }
      return;
    } else {
      const id = `INV-${String(data.invoices.length + 1).padStart(4, "0")}`;
      const due = new Date();
      due.setDate(due.getDate() + 7);
      data.invoices.unshift({ id, customer: value("customer"), date: new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(new Date()), due: `Due ${new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short" }).format(due)}`, amount: Number(value("amount")), status: "Unpaid" });
    }
    dialog.close();
    render();
    toast(`${saveLabel.charAt(0).toUpperCase()}${saveLabel.slice(1)} saved successfully.`);
  });
  dialog.showModal();
}

function openRecordEditForm(type, id) {
  if (!canEditWorkspaceData()) {
    toast("Only the owner, admin, or IT support can edit these workspace records.");
    return;
  }
  const record = {
    customer: data.customers.find((item) => item.id === id),
    vehicle: data.vehicles.find((item) => item.id === id),
    job: data.jobs.find((item) => item.dbId === id),
    inventory: data.inventory.find((item) => item.id === id),
    "purchase-order": data.purchaseOrders.find((item) => item.id === id),
    inspection: data.inspections.find((item) => item.id === id),
  }[type];
  if (!record) {
    toast("That workspace record is no longer available. Reload the page and try again.");
    return;
  }
  const escapeValue = (value) => escapeHTML(value ?? "");
  const input = (name, label, value, inputType = "text", required = false, extra = "") =>
    `<div class="form-field"><label for="edit-${name}">${label}${required ? " *" : ""}</label><input id="edit-${name}" name="${name}" type="${inputType}" value="${escapeValue(value)}" ${required ? "required" : ""} ${extra}></div>`;
  const textarea = (name, label, value, rows = 3) =>
    `<div class="form-field"><label for="edit-${name}">${label}</label><textarea id="edit-${name}" name="${name}" rows="${rows}">${escapeValue(value)}</textarea></div>`;
  const options = (items, selected, emptyLabel = null) =>
    `${emptyLabel === null ? "" : `<option value="">${escapeValue(emptyLabel)}</option>`}${items.map(([value, label]) => `<option value="${escapeValue(value)}" ${String(value) === String(selected ?? "") ? "selected" : ""}>${escapeValue(label)}</option>`).join("")}`;
  let title = "Edit record";
  let fields = "";

  if (type === "customer") {
    title = "Edit customer";
    fields = `${input("fullName", "Full name", record.name, "text", true, "maxlength='160'")}
      ${input("email", "Email address", record.email === "—" ? "" : record.email, "email")}
      ${input("phone", "Phone number", record.phone === "—" ? "" : record.phone, "tel")}`;
  } else if (type === "vehicle") {
    title = "Edit vehicle";
    fields = `<div class="form-field"><label for="edit-customer">Customer *</label><select id="edit-customer" name="customer" required>${options(data.customers.map((item) => [item.id, item.name]), record.customer_id)}</select></div>
      ${input("make", "Make", record.make, "text", true, "maxlength='80'")}
      ${input("model", "Model", record.model, "text", true, "maxlength='80'")}
      ${input("modelYear", "Model year", record.modelYear || "", "number", false, "min='1886' max='2200' step='1'")}
      ${input("registration", "Registration", record.registration || "", "text", false, "maxlength='32'")}
      ${input("vin", "VIN", record.vin || "", "text", false, "maxlength='32'")}`;
  } else if (type === "job") {
    title = `Edit job card ${record.id}`;
    fields = `<div class="form-field"><label for="edit-customer">Customer *</label><select id="edit-customer" name="customer" required>${options(data.customers.map((item) => [item.id, item.name]), record.customerId)}</select></div>
      <div class="form-field"><label for="edit-vehicle">Vehicle</label><select id="edit-vehicle" name="vehicle">${options(data.vehicles.map((item) => [item.id, `${item.make} ${item.model}${item.registration ? ` · ${item.registration}` : ""}`]), record.vehicleId, "No vehicle linked")}</select></div>
      ${input("summary", "Service / repair summary", record.summary || record.service, "text", true, "maxlength='500'")}
      ${textarea("description", "Job description", record.description || "")}
      <div class="form-field"><label for="edit-status">Status</label><select id="edit-status" name="status">${options(Object.entries(dbStatusLabels).map(([value, label]) => [value, label]), dbStatusValues[record.status] || record.status)}</select></div>
      <div class="form-field"><label for="edit-priority">Priority</label><select id="edit-priority" name="priority">${options([["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]], (record.priority || "Normal").toLowerCase())}</select></div>
      ${input("dueAt", "Due date", record.dueAt || "", "date")}
      <div class="form-field"><label for="edit-assignment">Assigned to</label><select id="edit-assignment" name="assignment">${options(data.team.filter((member) => member.isActive).map((member) => [member.userId, member.name]), record.assignedTo, "Unassigned")}</select></div>`;
  } else if (type === "inventory") {
    title = "Edit inventory item";
    fields = `${input("name", "Item name", record.name, "text", true, "maxlength='160'")}
      ${input("sku", "SKU / barcode", record.sku, "text", true, "maxlength='80'")}
      ${input("category", "Category", record.category || "General", "text", false, "maxlength='80'")}
      ${input("minimum", "Reorder level", record.minimum, "number", true, "min='0' step='1'")}
      ${input("price", "Unit price (ZAR)", record.price, "number", true, "min='0' step='0.01'")}
      <p class="form-help">On-hand stock is maintained through inventory movements and purchase-order receiving. Use those workflows to adjust quantities.</p>`;
  } else if (type === "purchase-order") {
    title = `Edit ${record.number}`;
    fields = `${input("supplier", "Supplier", record.supplier, "text", true, "maxlength='200'")}
      ${textarea("orderNotes", "Notes", record.notes || "", 2)}
      ${record.items.map((item) => `<div class="purchase-order-line" data-item-id="${escapeValue(item.id)}">
        <div class="form-field"><label>${escapeValue(item.name)} · ${escapeValue(item.sku)}</label><input value="${escapeValue(item.name)}" disabled></div>
        <div class="form-field"><label for="edit-quantity-${escapeValue(item.id)}">Quantity ordered</label><input id="edit-quantity-${escapeValue(item.id)}" name="quantity-${escapeValue(item.id)}" type="number" min="${item.received}" step="1" value="${item.ordered}" required></div>
        <div class="form-field"><label for="edit-cost-${escapeValue(item.id)}">Unit cost (ZAR)</label><input id="edit-cost-${escapeValue(item.id)}" name="cost-${escapeValue(item.id)}" type="number" min="0" step="0.01" value="${item.unitCost}" required></div>
        <p class="form-help">Already received: ${item.received}</p>
      </div>`).join("")}
      <p class="form-help">Received items and inventory history cannot be changed here. Cancelled or fully received orders are read-only.</p>`;
  } else if (type === "inspection") {
    title = `Edit ${record.template}`;
    const template = data.inspectionTemplates.find((item) => item.id === record.templateId);
    if (!template) {
      toast("The inspection template is no longer available, so this record cannot be edited.");
      return;
    }
    const resultByItem = new Map(record.results.map((item) => [item.template_item_id, item]));
    fields = `${textarea("inspectionNotes", "Inspection notes", record.notes)}
      ${template.items.map((item) => {
        const savedResult = resultByItem.get(item.id);
        const resultOptions = [["pass", "Pass"], ["attention", "Needs attention"], ["fail", "Fail"], ["not_applicable", "Not applicable"]];
        return `<div class="form-field"><label for="edit-result-${escapeValue(item.id)}">${escapeValue(item.label)}</label><select id="edit-result-${escapeValue(item.id)}" name="result-${escapeValue(item.id)}" required>${options(resultOptions, savedResult?.result)}</select>${textarea(`result-notes-${item.id}`, "Checklist notes", savedResult?.notes || "", 2)}</div>`;
      }).join("")}
      <p class="form-help">Inspection status and completion history are preserved.</p>`;
  }

  dialogContent.innerHTML = `<form class="form-dialog" id="record-edit-form"><div class="dialog-header"><h2>${escapeValue(title)}</h2><button class="dialog-close" type="button" aria-label="Close dialog">×</button></div><div class="dialog-form"><div class="form-grid">${fields}</div><div class="dialog-actions"><button class="button" type="button" data-cancel>Cancel</button><button class="button button-primary" type="submit">Save changes</button></div></div></form>`;
  dialogContent.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialogContent.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  const form = dialogContent.querySelector("#record-edit-form");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const value = (name) => String(formData.get(name) || "").trim();
    const saveButton = form.querySelector("[type='submit']");
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
    try {
      let response;
      if (type === "customer") {
        response = await supabaseClient.from("customers").update({
          full_name: value("fullName"),
          email: value("email") || null,
          phone: value("phone") || null,
        }).eq("shop_id", currentShopId).eq("id", id).select("id").maybeSingle();
      } else if (type === "vehicle") {
        const year = value("modelYear") ? Number(value("modelYear")) : null;
        if (year !== null && (!Number.isInteger(year) || year < 1886 || year > 2200)) throw new Error("Enter a valid model year.");
        response = await supabaseClient.from("vehicles").update({
          customer_id: value("customer"),
          make: value("make"),
          model: value("model"),
          model_year: year,
          registration: value("registration") || null,
          vin: value("vin") || null,
        }).eq("shop_id", currentShopId).eq("id", id).select("id").maybeSingle();
      } else if (type === "job") {
        const vehicleId = value("vehicle") || null;
        if (vehicleId && !data.vehicles.some((vehicle) => vehicle.id === vehicleId && vehicle.customer_id === value("customer"))) {
          throw new Error("Choose a vehicle belonging to the selected customer.");
        }
        const dueDate = value("dueAt");
        response = await supabaseClient.from("job_cards").update({
          customer_id: value("customer"),
          vehicle_id: vehicleId,
          summary: value("summary"),
          description: value("description") || null,
          status: value("status"),
          priority: value("priority"),
          assigned_to: value("assignment") || null,
          due_at: dueDate ? new Date(`${dueDate}T23:59:59`).toISOString() : null,
        }).eq("shop_id", currentShopId).eq("id", id).select("id").maybeSingle();
      } else if (type === "inventory") {
        const minimum = Number(value("minimum"));
        const price = Number(value("price"));
        if (!Number.isInteger(minimum) || minimum < 0 || !Number.isFinite(price) || price < 0) {
          throw new Error("Enter a valid non-negative reorder level and unit price.");
        }
        response = await supabaseClient.from("inventory_items").update({
          name: value("name"),
          sku: value("sku"),
          category: value("category") || "General",
          reorder_level: minimum,
          unit_price: price,
        }).eq("shop_id", currentShopId).eq("id", id).select("id").maybeSingle();
      } else if (type === "purchase-order") {
        const items = record.items.map((item) => ({
          item_id: item.id,
          quantity: Number(value(`quantity-${item.id}`)),
          unit_cost: Number(value(`cost-${item.id}`)),
        }));
        if (items.some((item, index) => !Number.isInteger(item.quantity) || item.quantity < record.items[index].received || !Number.isFinite(item.unit_cost) || item.unit_cost < 0)) {
          throw new Error("Order quantities must be whole numbers no lower than quantities already received, and costs cannot be negative.");
        }
        response = await supabaseClient.rpc("update_purchase_order", {
          target_shop_id: currentShopId,
          target_order_id: id,
          target_supplier_name: value("supplier"),
          target_notes: value("orderNotes") || null,
          requested_items: items,
        });
      } else {
        const resultItems = data.inspectionTemplates.find((item) => item.id === record.templateId).items.map((item) => ({
          template_item_id: item.id,
          result: value(`result-${item.id}`),
          notes: value(`result-notes-${item.id}`) || null,
        }));
        response = await supabaseClient.rpc("update_inspection_run", {
          target_shop_id: currentShopId,
          target_run_id: id,
          inspection_notes: value("inspectionNotes") || null,
          result_items: resultItems,
        });
      }
      if (response.error) throw response.error;
      if (response.data === null && ["customer", "vehicle", "job", "inventory"].includes(type)) {
        throw new Error("The record was not updated. It may have been removed or your access changed.");
      }
      await loadWorkspaceData(currentRole);
      dialog.close();
      render();
      toast("Workspace record updated.");
    } catch (error) {
      console.error(`Could not update ${type} record.`, error);
      toast(error.message || "The record could not be updated.");
      saveButton.disabled = false;
      saveButton.textContent = "Save changes";
    }
  });
  dialog.showModal();
}

pageContent.addEventListener("click", (event) => {
  const verifyButton = event.target.closest("[data-send-email-verification]");
  if (verifyButton) {
    sendPendingEmailVerification(verifyButton);
    return;
  }
  const button = event.target.closest("[data-edit-record]");
  if (button) openRecordEditForm(button.dataset.editRecord, button.dataset.recordId);
});

async function sendPendingEmailVerification(button) {
  if (!supabaseClient || !button.dataset.sendEmailVerification) return;
  button.disabled = true;
  button.textContent = "Sending...";
  try {
    const { error } = await supabaseClient.auth.updateUser(
      { email: button.dataset.sendEmailVerification },
      { emailRedirectTo: appRedirectUrl() },
    );
    if (error) throw error;
    toast("Verification email sent. Your current login remains active until you confirm the new address.");
  } catch (error) {
    console.error("Could not send login email verification.", error);
    toast(error.message || "Could not send login email verification.");
    button.disabled = false;
    button.textContent = "Send verification email";
  }
}

function exportData() {
  openExportDialog("data");
}

function downloadReport() {
  openExportDialog("report");
}

function createWorkspaceReport() {
  const confirmedPayments = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  const outstandingBalance = data.invoices.reduce((sum, invoice) =>
    sum + (["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) ? invoice.balance || 0 : 0), 0);
  const services = data.jobs.reduce((counts, job) => {
    counts[job.service] = (counts[job.service] || 0) + 1;
    return counts;
  }, {});
  return {
    generatedAt: new Date().toISOString(),
    metrics: [
      { Metric: "Customers", Value: data.customers.length },
      { Metric: "Vehicles", Value: data.vehicles.length },
      { Metric: "Job cards", Value: data.jobs.length },
      { Metric: "Confirmed payments (ZAR)", Value: confirmedPayments },
      { Metric: "Outstanding balance (ZAR)", Value: outstandingBalance },
      { Metric: "Inventory value (ZAR)", Value: data.inventory.reduce((sum, item) => sum + item.stock * item.price, 0) },
    ],
    services: Object.entries(services).map(([service, jobCards]) => ({ Service: service, "Job cards": jobCards })),
  };
}

function getExportSections(kind) {
  if (kind === "report") {
    const report = createWorkspaceReport();
    return [
      { title: "Workspace summary", rows: [{ "Generated at": report.generatedAt }, ...report.metrics] },
      { title: "Service summary", rows: report.services },
    ];
  }
  return Object.entries(data).map(([title, rows]) => ({
    title,
    rows: Array.isArray(rows) ? rows : [{ Value: rows }],
  }));
}

function exportFieldNames(sections) {
  return [...new Set(sections.flatMap((section) =>
    section.rows.flatMap((row) => row && typeof row === "object" && !Array.isArray(row) ? Object.keys(row) : ["Value"])
  ))].sort((a, b) => a.localeCompare(b));
}

function exportCellValue(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function createCsvExport(sections) {
  const fields = exportFieldNames(sections);
  const rows = [["Dataset", "Record", ...fields]];
  for (const section of sections) {
    section.rows.forEach((record, index) => {
      const values = record && typeof record === "object" && !Array.isArray(record)
        ? record
        : { Value: record };
      rows.push([section.title, index + 1, ...fields.map((field) => values[field])]);
    });
  }
  const csvCell = (value) => {
    const original = exportCellValue(value);
    const safeValue = typeof value === "string" && /^[\t\r\n ]*[=+\-@]/.test(original)
      ? `'${original}`
      : original;
    return `"${safeValue.replaceAll('"', '""')}"`;
  };
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

function createWordDocument(sections, title) {
  const content = sections.map((section) => {
    const fields = exportFieldNames([{ rows: section.rows }]);
    if (!section.rows.length) return `<h2>${escapeHTML(section.title)}</h2><p>No records.</p>`;
    const headings = fields.map((field) => `<th>${escapeHTML(field)}</th>`).join("");
    const rows = section.rows.map((record) => {
      const values = record && typeof record === "object" && !Array.isArray(record)
        ? record
        : { Value: record };
      return `<tr>${fields.map((field) => `<td>${escapeHTML(exportCellValue(values[field]))}</td>`).join("")}</tr>`;
    }).join("");
    return `<h2>${escapeHTML(section.title)}</h2><table><thead><tr>${headings}</tr></thead><tbody>${rows}</tbody></table>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHTML(title)}</title>
    <style>body{font-family:Arial,sans-serif;color:#24342b;margin:32px}h1{font-size:22px}h2{font-size:16px;margin-top:26px}table{border-collapse:collapse;width:100%;margin:10px 0 20px;font-size:10pt}th,td{border:1px solid #cbd5cd;padding:6px;text-align:left;vertical-align:top}th{background:#edf3ee}td{overflow-wrap:anywhere}p{color:#66736a}</style>
    </head><body><h1>${escapeHTML(title)}</h1>${content}</body></html>`;
}

function downloadExport(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function openExportDialog(kind) {
  const label = kind === "report" ? "Workspace report" : "All workspace data";
  dialogContent.innerHTML = `<form class="form-dialog" id="export-format-form">
    <div class="dialog-header"><h2>Export ${escapeHTML(label)}</h2><button class="dialog-close" type="button" aria-label="Close dialog">×</button></div>
    <div class="dialog-form"><div class="form-grid">
      <div class="form-field full"><label for="export-format">Save format</label><select id="export-format" name="format" required>
        <option value="json">JSON data file</option><option value="csv">CSV spreadsheet</option>
        <option value="word">Word-compatible document (.doc)</option><option value="pdf">PDF (print or save as PDF)</option>
      </select></div>
      <p class="form-help full">The export includes only information available to your signed-in role.</p>
    </div><div class="dialog-actions"><button class="button" type="button" data-cancel>Cancel</button><button class="button button-primary" type="submit">Continue</button></div></div>
  </form>`;
  dialogContent.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
  dialogContent.querySelector("[data-cancel]").addEventListener("click", () => dialog.close());
  dialogContent.querySelector("#export-format-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const format = String(new FormData(event.currentTarget).get("format"));
    const date = new Date().toISOString().slice(0, 10);
    const sections = getExportSections(kind);
    const title = kind === "report" ? "Ndlovu Automotives Workspace Report" : "Ndlovu Automotives Workspace Data";
    try {
      if (format === "pdf") {
        const printWindow = window.open("", "_blank");
        if (!printWindow) throw new Error("Allow pop-ups to open the print dialog, then choose Save as PDF.");
        printWindow.document.open();
        printWindow.document.write(createWordDocument(sections, title));
        printWindow.document.close();
        printWindow.focus();
        setTimeout(() => printWindow.print(), 300);
      } else if (format === "word") {
        downloadExport(
          new Blob([`\uFEFF${createWordDocument(sections, title)}`], { type: "application/msword;charset=utf-8" }),
          `ndlovu-automotives-${kind}-${date}.doc`,
        );
      } else if (format === "csv") {
        downloadExport(
          new Blob([createCsvExport(sections)], { type: "text/csv;charset=utf-8" }),
          `ndlovu-automotives-${kind}-${date}.csv`,
        );
      } else if (format === "json") {
        const payload = kind === "report" ? createWorkspaceReport() : data;
        downloadExport(
          new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }),
          `ndlovu-automotives-${kind}-${date}.json`,
        );
      } else {
        throw new Error("Choose a supported export format.");
      }
      dialog.close();
      if (format !== "pdf") toast(`${label} exported as ${format.toUpperCase()}.`);
    } catch (error) {
      console.error("Could not export workspace data.", error);
      toast(error.message || "Could not export workspace data.");
    }
  });
  if (!dialog.open) dialog.showModal();
}

document.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", () => navigate(link.dataset.page)));

function applyTheme(theme, fontFamily = siteSettings.appFont) {
  const selected = window.NDLOVU_THEME_PALETTES[theme] || window.NDLOVU_THEME_PALETTES.forest;
  const fontStack = window.NDLOVU_FONT_STACKS[fontFamily] || window.NDLOVU_FONT_STACKS["DM Sans"];
  const variables = {
    "--green": selected.primary,
    "--green-dark": selected.dark,
    "--green-pale": selected.pale,
    "--canvas": selected.canvas,
    "--white": selected.surface,
    "--surface-alt": selected.surfaceAlt,
    "--line": selected.line,
    "--ink": selected.ink,
    "--muted": selected.muted,
    "--sidebar": selected.sidebar,
    "--sidebar-hover": selected.sidebarHover,
    "--sidebar-active": selected.sidebarActive,
    "--site-primary": selected.primary,
    "--site-dark": selected.dark,
    "--site-pale": selected.pale,
    "--site-background": selected.siteBackground,
    "--site-surface": selected.siteSurface,
    "--site-surface-alt": selected.siteSurfaceAlt,
    "--site-line": selected.line,
    "--site-text": selected.ink,
    "--site-muted": selected.muted,
    "--site-hero-start": selected.siteHeroStart,
    "--site-hero-mid": selected.siteHeroMid,
    "--site-hero-end": selected.siteHeroEnd,
    "--font-body": fontStack,
    "--font-heading": fontStack,
  };
  for (const [name, value] of Object.entries(variables)) {
    document.documentElement.style.setProperty(name, value);
  }
}

function appRedirectUrl() {
  const redirectUrl = new URL(window.location.href);
  redirectUrl.search = "";
  redirectUrl.hash = "";
  return redirectUrl.href;
}

async function signOutWithConfirmation() {
  if (!supabaseClient || !window.confirm("Are you sure you want to log out?")) return;
  try {
    const { error } = await supabaseClient.auth.signOut();
    if (error) throw error;
  } catch (error) {
    console.error("Could not sign out.", error);
    toast(error.message || "Could not log out. Please try again.");
  }
}

applyTheme(siteSettings.appTheme, siteSettings.appFont);

document.getElementById("role-toggle").addEventListener("click", () => {
  const menu = document.getElementById("profile-options");
  const expanded = document.getElementById("role-toggle").getAttribute("aria-expanded") === "true";
  menu.hidden = expanded;
  document.getElementById("role-toggle").setAttribute("aria-expanded", String(!expanded));
});
document.getElementById("profile-sign-out").addEventListener("click", () => {
  document.getElementById("profile-options").hidden = true;
  document.getElementById("role-toggle").setAttribute("aria-expanded", "false");
  signOutWithConfirmation();
});
document.addEventListener("click", (event) => {
  const profileMenu = document.getElementById("profile-menu-wrap");
  if (!profileMenu.contains(event.target)) {
    document.getElementById("profile-options").hidden = true;
    document.getElementById("role-toggle").setAttribute("aria-expanded", "false");
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    document.getElementById("profile-options").hidden = true;
    document.getElementById("role-toggle").setAttribute("aria-expanded", "false");
  }
});
document.getElementById("mobile-menu").addEventListener("click", () => document.getElementById("sidebar").classList.toggle("open"));
document.getElementById("support-button").addEventListener("click", () => {
  if (isAdmin) navigate("admin");
  else openSupportChat();
});
document.getElementById("team-chat-button").addEventListener("click", openTeamChat);
document.getElementById("today-date").textContent = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" }).format(new Date());

const authScreen = document.getElementById("auth-screen");
const authForm = document.getElementById("auth-form");
const passwordSetupForm = document.getElementById("auth-password-setup");
const authError = document.getElementById("auth-error");
const passwordSetupError = document.getElementById("password-setup-error");
const authSubmit = document.getElementById("auth-submit");
const authResetPassword = document.getElementById("auth-reset-password");
const passwordSetupSubmit = document.getElementById("password-setup-submit");
const topAvatar = document.getElementById("top-avatar");
let passwordSetupRequired = /(?:type=invite|type=recovery)/i.test(window.location.hash);

const supabaseConfig = window.NDLOVU_SUPABASE || {};
const supabaseReady = Boolean(
  supabaseConfig.url &&
  supabaseConfig.anonKey &&
  window.supabase &&
  typeof window.supabase.createClient === "function"
);
const supabaseClient = supabaseReady
  ? window.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

function authIdentityLabel(user) {
  const name = user?.user_metadata?.full_name || user?.email || "Company account";
  currentUserName = name;
  topAvatar.textContent = initials(name);
  topAvatar.title = `Sign out ${name}`;
  topAvatar.setAttribute("aria-label", `Sign out ${name}`);
  document.getElementById("role-copy").innerHTML = `${escapeHTML(name)}<span>Authenticated company account</span>`;
}

async function loadCompanyMembership(user) {
  if (!supabaseClient || !user) return false;
  let membershipResult = await supabaseClient
    .from("shop_memberships")
    .select("shop_id, role, allowed_pages, shops(name)")
    .eq("user_id", user.id)
    .limit(1);
  if (isMissingAllowedPagesColumn(membershipResult.error)) {
    noteMissingAllowedPagesColumn();
    membershipResult = await supabaseClient
      .from("shop_memberships")
      .select("shop_id, role, shops(name)")
      .eq("user_id", user.id)
      .limit(1);
  }
  const { data: memberships, error } = membershipResult;
  if (error) {
    console.error("Could not load company membership.", error);
    authError.textContent = "Signed in, but your company access could not be loaded.";
    return false;
  }
  if (!memberships?.length) {
    authError.textContent = "This account is not assigned to a company workspace.";
    await supabaseClient.auth.signOut();
    return false;
  }
  const membership = memberships[0];
  currentShopId = membership.shop_id || memberships[0].shop_id;
  currentRole = membership.role;
  currentPageAccess = Array.isArray(membership.allowed_pages) ? membership.allowed_pages : null;
  currentUserId = user.id;
  currentUserName = user.user_metadata?.full_name || user.email || "Company account";
  isAdmin = ["owner", "admin", "it_support", "manager", "supervisor"].includes(membership.role);
  isITSupport = membership.role === "it_support";
  document.getElementById("role-avatar").textContent = initials(user.email || "Company");
  document.getElementById("role-copy").innerHTML =
    `${escapeHTML(membership.shops?.name || "Ndlovu Automotives")}<span>${escapeHTML(membership.role)} · Authenticated</span>`;
  try {
    await loadWorkspaceData(membership.role);
  } catch (error) {
    console.error("Could not load the company workspace.", error);
    authError.textContent = error.message || "Could not load company records.";
    return false;
  }
  if (membership.role === "advertising") {
    siteSettings = { ...window.NDLOVU_SITE_DEFAULTS };
    applyTheme(siteSettings.appTheme, siteSettings.appFont);
  } else {
    try {
      await loadSiteSettings();
    } catch (error) {
      console.error("Could not load website settings.", error);
      siteSettingsUnavailable = true;
      siteSettings = { ...window.NDLOVU_SITE_DEFAULTS };
      applyTheme(siteSettings.appTheme, siteSettings.appFont);
    }
  }
  restoreWorkspacePage(user.id, currentShopId);
  render();
  return true;
}

async function showAuthenticatedState(session) {
  authIdentityLabel(session.user);
  if (passwordSetupRequired) {
    passwordSetupForm.hidden = false;
    authForm.hidden = true;
    authScreen.classList.remove("hidden");
    return;
  }
  const hasMembership = await loadCompanyMembership(session.user);
  if (!hasMembership) return;
  authForm.reset();
  authError.textContent = "";
  document.querySelector(".app-shell").inert = false;
  authScreen.classList.add("hidden");
}

if (!supabaseReady) {
  authError.textContent = "Authentication is not configured. Add the Supabase anon/publishable key.";
  authSubmit.disabled = true;
} else {
  supabaseClient.auth.getSession().then(({ data: { session } }) => {
    if (session) showAuthenticatedState(session);
  });
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") passwordSetupRequired = true;
    if (session) showAuthenticatedState(session);
    else {
      authForm.reset();
      isAdmin = false;
      isITSupport = false;
      currentShopId = null;
      currentRole = null;
      currentPageAccess = null;
      currentUserId = null;
      currentUserName = null;
      currentPage = "overview";
      membershipPageAccessUnavailable = false;
      document.body.classList.remove("page-access-unavailable");
      data = emptyWorkspace();
      supportInbox = { conversations: [], tickets: [], loading: false, error: null };
      if (teamChatChannel) {
        const channel = teamChatChannel;
        teamChatChannel = null;
        void supabaseClient.removeChannel(channel);
      }
      document.getElementById("profile-options").hidden = true;
      document.getElementById("role-toggle").setAttribute("aria-expanded", "false");
      topAvatar.textContent = initials("Company");
      topAvatar.title = "Sign in required";
      topAvatar.setAttribute("aria-label", "Sign in required");
      if (dialog.open) dialog.close();
      dialogContent.replaceChildren();
      siteSettingsUnavailable = false;
      siteSettings = { ...window.NDLOVU_SITE_DEFAULTS };
      applyTheme(siteSettings.appTheme, siteSettings.appFont);
      document.querySelector(".app-shell").inert = true;
      authScreen.classList.remove("hidden");
      passwordSetupForm.hidden = true;
      authForm.hidden = false;
      document.getElementById("role-copy").innerHTML = `Sign in<span>Company account required</span>`;
      render();
    }
  });
}

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) return;
  authError.textContent = "";
  authError.style.color = "";
  authSubmit.disabled = true;
  authSubmit.textContent = "Signing in...";
  const formData = new FormData(authForm);
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) {
      authError.textContent = error.message || "Sign-in failed. Check your email and password.";
      return;
    }
  } catch (error) {
    console.error("Could not sign in.", error);
    authError.textContent = error instanceof Error ? error.message : "Could not sign in. Please try again.";
  } finally {
    authSubmit.disabled = false;
    authSubmit.textContent = "Sign in";
  }
});

authResetPassword.addEventListener("click", async () => {
  if (!supabaseClient) return;
  const email = document.getElementById("auth-email").value.trim();
  if (!email) {
    authError.textContent = "Enter your work email before requesting a reset.";
    return;
  }
  try {
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
      redirectTo: appRedirectUrl(),
    });
    authError.style.color = error ? "#b15d53" : "#558764";
    authError.textContent = error ? error.message : "If the account exists, a password reset email has been sent.";
  } catch (error) {
    console.error("Could not request a password reset.", error);
    authError.style.color = "#b15d53";
    authError.textContent = error instanceof Error ? error.message : "Could not request a password reset. Please try again.";
  }
});

passwordSetupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) return;
  passwordSetupError.textContent = "";
  const password = document.getElementById("new-password").value;
  const confirmation = document.getElementById("confirm-password").value;
  if (password.length < 12) {
    passwordSetupError.textContent = "Use at least 12 characters.";
    return;
  }
  if (password !== confirmation) {
    passwordSetupError.textContent = "The passwords do not match.";
    return;
  }
  passwordSetupSubmit.disabled = true;
  passwordSetupSubmit.textContent = "Saving...";
  const { error } = await supabaseClient.auth.updateUser({ password });
  passwordSetupSubmit.disabled = false;
  passwordSetupSubmit.textContent = "Save password";
  if (error) {
    passwordSetupError.textContent = error.message || "Password could not be saved.";
    return;
  }
  passwordSetupRequired = false;
  passwordSetupForm.hidden = true;
  authForm.hidden = false;
  const { data: { session } } = await supabaseClient.auth.getSession();
  if (session && await loadCompanyMembership(session.user)) {
    document.querySelector(".app-shell").inert = false;
    authScreen.classList.add("hidden");
    toast("Password saved. Your company account is ready.");
  }
});

topAvatar.addEventListener("click", signOutWithConfirmation);

document.getElementById("notifications-button").addEventListener("click", openNotifications);

render();
