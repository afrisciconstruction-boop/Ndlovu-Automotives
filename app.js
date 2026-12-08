let data = { jobs: [], customers: [], vehicles: [], inventory: [], invoices: [], payments: [], team: [], inspections: [], inspectionTemplates: [], purchaseOrders: [], payroll: [] };
let isAdmin = false;
let isITSupport = false;
let currentShopId = null;
let currentRole = null;
let currentUserId = null;
let currentUserName = null;
let currentPage = "overview";
let jobFilter = "All jobs";
let supportInbox = { conversations: [], tickets: [], loading: false, error: null };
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
  owner: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin", "it-support"],
  admin: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin", "it-support"],
  manager: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin"],
  supervisor: ["overview", "jobs", "customers", "inventory", "invoices", "team", "inspections", "reports", "admin"],
  technician: ["overview", "jobs", "customers", "inspections"],
  accounts: ["overview", "jobs", "customers", "inventory", "invoices", "reports"],
  hr: ["overview", "team", "hr"],
  it_support: ["overview", "team", "it-support"],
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
const canAccessPage = (page) => Boolean(currentRole && (roleTools[currentRole] || []).includes(page));

async function loadWorkspaceData(role) {
  if (!supabaseClient || !currentShopId) throw new Error("Company database connection is not ready.");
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
    supabaseClient.from("vehicles").select("id,customer_id,make,model,model_year,registration").eq("shop_id", currentShopId).order("created_at"),
    supabaseClient.from("job_cards").select("id,job_number,customer_id,vehicle_id,summary,status,priority,assigned_to,due_at,created_at,completed_at").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    supabaseClient.from("inventory_items").select("id,sku,name,category,quantity_on_hand,reorder_level,unit_price").eq("shop_id", currentShopId).order("name"),
    supabaseClient.from("shop_memberships").select("user_id,display_name,work_email,role").eq("shop_id", currentShopId).order("display_name"),
    supabaseClient.from("inspection_templates").select("id,name,vehicle_type").eq("shop_id", currentShopId).order("name"),
    supabaseClient.from("inspection_template_items").select("id,template_id,label,sort_order").eq("shop_id", currentShopId).order("sort_order"),
    supabaseClient.from("inspection_runs").select("id,template_id,customer_id,vehicle_id,status,notes,created_at,completed_at,completed_by").eq("shop_id", currentShopId).order("created_at", { ascending: false }),
    supabaseClient.from("inspection_results").select("inspection_run_id,result").eq("shop_id", currentShopId),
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
  if (role === "hr") {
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
    results.push(result.result);
    resultsByInspection.set(result.inspection_run_id, results);
  }
  const inventoryById = new Map((inventoryResult.data || []).map((item) => [item.id, item]));
  const purchaseItemsByOrder = new Map();
  for (const item of purchaseOrderItemsResult.data || []) {
    const items = purchaseItemsByOrder.get(item.purchase_order_id) || [];
    const inventoryItem = inventoryById.get(item.inventory_item_id);
    items.push({
      id: item.id,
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
  data.vehicles = vehiclesResult.data || [];
  data.jobs = (jobsResult.data || []).map((job) => {
    const customer = customersById.get(job.customer_id);
    const vehicle = vehiclesById.get(job.vehicle_id);
    return {
      id: `JC-${String(job.job_number).padStart(4, "0")}`,
      dbId: job.id,
      customerId: job.customer_id,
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
    role: member.role,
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
    template: templatesById.get(run.template_id)?.name || "Inspection",
    customer: customersById.get(run.customer_id)?.full_name || "Customer",
    vehicle: vehiclesById.get(run.vehicle_id)
      ? `${vehiclesById.get(run.vehicle_id).make} ${vehiclesById.get(run.vehicle_id).model}`
      : "—",
    date: new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(run.created_at)),
    status: run.status === "in_progress" ? "In progress" : run.status === "completed" ? "Completed" : "Shared",
    resultCount: (resultsByInspection.get(run.id) || []).length,
    attentionCount: (resultsByInspection.get(run.id) || []).filter((result) => result === "attention" || result === "fail").length,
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
  return ["owner", "admin", "manager", "supervisor", "technician"].includes(currentRole);
}

function canManagePurchaseOrders() {
  return ["owner", "admin", "manager", "accounts"].includes(currentRole);
}

function canCreateInspections() {
  return ["owner", "admin", "manager", "supervisor", "technician"].includes(currentRole);
}

function jobTable(jobs, showAction = false) {
  if (!jobs.length) return `<div class="table-empty">Nothing here yet. Add a job card to get started.</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>Job ID</th><th>Customer / vehicle</th><th>Service</th><th>Technician</th><th>Status</th>${showAction ? "<th>Due / action</th>" : ""}</tr></thead><tbody>${jobs.map((job) => `<tr><td class="job-id">${escapeHTML(job.id)}</td><td><span class="customer-cell">${escapeHTML(job.customer)}</span><br><span class="vehicle-cell">${escapeHTML(job.vehicle)} <span class="vehicle-tag">${escapeHTML(job.plate)}</span></span></td><td>${escapeHTML(job.service)}${job.priority === "High" ? '<br><span class="priority high">↑ High priority</span>' : ""}</td><td>${escapeHTML(job.tech)}</td><td>${statusBadge(job.status)}</td>${showAction ? `<td>${job.status === "Ready for pickup" && canCompleteJobs() ? `<button class="button button-small" data-complete-job="${escapeHTML(job.dbId)}">Mark completed</button>` : escapeHTML(job.due)}</td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

function customerTable(customers) {
  return `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>Vehicle(s)</th><th>Visits</th><th>Total spend</th><th>Contact</th></tr></thead><tbody>${customers.map((person) => `<tr><td><div class="customer-summary"><span class="customer-avatar">${initials(escapeHTML(person.name))}</span><span class="customer-detail"><strong>${escapeHTML(person.name)}</strong><span>${escapeHTML(person.email)}</span></span></div></td><td>${escapeHTML(person.vehicles)}</td><td>${person.visits}</td><td class="invoice-amount">${money(person.spent)}</td><td>${escapeHTML(person.phone)}</td></tr>`).join("")}</tbody></table></div>`;
}

function inventoryTable(items) {
  return `<div class="table-wrap"><table><thead><tr><th>Part / item</th><th>SKU / barcode</th><th>Category</th><th>In stock</th><th>Unit price</th><th>Stock status</th></tr></thead><tbody>${items.map((item) => `<tr><td class="customer-cell">${escapeHTML(item.name)}</td><td class="job-id">${escapeHTML(item.sku)}</td><td>${escapeHTML(item.category)}</td><td>${item.stock} units</td><td class="invoice-amount">${money(item.price)}</td><td>${item.stock <= item.minimum ? '<span class="status status-low-stock">Low stock</span>' : '<span class="status">In stock</span>'}</td></tr>`).join("")}</tbody></table></div>`;
}

function purchaseOrderTable(orders) {
  if (!orders.length) return '<div class="table-empty">No purchase orders have been created yet.</div>';
  const statusLabels = { ordered: "Ordered", partially_received: "Partially received", received: "Received", cancelled: "Cancelled" };
  return `<div class="table-wrap"><table><thead><tr><th>Purchase order</th><th>Supplier</th><th>Items and receiving</th><th>Status</th><th>Action</th></tr></thead><tbody>${orders.map((order) => {
      const itemText = order.items.map((item) => `${escapeHTML(item.name)} (${item.received}/${item.ordered})`).join("<br>");
    const remaining = order.items.some((item) => item.received < item.ordered);
      return `<tr><td class="job-id">${escapeHTML(order.number)}</td><td class="customer-cell">${escapeHTML(order.supplier)}</td><td>${itemText || "—"}</td><td>${statusBadge(statusLabels[order.status] || order.status)}</td><td>${remaining && order.status !== "cancelled" && canManagePurchaseOrders() ? `<button class="button button-small" data-receive-order="${escapeHTML(order.id)}">Receive remaining</button>` : "—"}</td></tr>`;
  }).join("")}</tbody></table></div>`;
}

function invoiceTable(invoices) {
  if (!invoices.length) return '<div class="table-empty">No invoices have been created for this company yet.</div>';
  const canCheckout = window.NDLOVU_SUPABASE?.payfastCheckoutEnabled === true;
  return `<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Issued</th><th>Due date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Action</th></tr></thead><tbody>${invoices.map((invoice) => `<tr><td class="job-id">${escapeHTML(invoice.id)}</td><td class="customer-cell">${escapeHTML(invoice.customer)}</td><td>${escapeHTML(invoice.date)}</td><td class="${invoice.status === "Overdue" ? "invoice-balance" : ""}">${escapeHTML(invoice.due)}</td><td class="invoice-amount">${money(invoice.amount)}</td><td>${money(invoice.amountPaid || 0)}</td><td>${money(invoice.balance ?? invoice.amount)}</td><td>${statusBadge(invoice.status)}</td><td>${["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) && invoice.balance > 0 ? `<button class="button button-small" data-pay="${escapeHTML(invoice.dbId)}">Record payment</button> <button class="button button-small" data-payfast-checkout="${escapeHTML(invoice.dbId)}" ${canCheckout ? "" : "disabled"}>${canCheckout ? "Pay online" : "Pay online (setup required)"}</button>` : '<span class="vehicle-cell">—</span>'}</td></tr>`).join("")}</tbody></table></div>`;
}

function overviewPage() {
  const activeJobs = data.jobs.filter((job) => job.status !== "Ready for pickup").length;
  const todayJobs = data.jobs.filter((job) => job.due === "Today");
  const lowStock = data.inventory.filter((item) => item.stock <= item.minimum);
  const recentJobs = data.jobs.slice(0, 3);
  const paidTotal = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  return `${pageHeader("Workshop overview", "Live records for your company workspace.", "New job card")}
    <section class="stats-grid">
      ${statCard("Active job cards", activeJobs, "Live records", "Excludes ready, completed, and cancelled", "▤")}
      ${statCard("Confirmed payments", money(paidTotal), "Hosted records", "Confirmed invoice payments", "↗")}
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

function jobsPage() {
  const filtered = jobFilter === "All jobs" ? data.jobs : data.jobs.filter((job) => job.status === jobFilter);
  const turnaround = turnaroundMetrics();
  return `${pageHeader("Job cards", "Manage repairs, inspections, and technician assignments.", "New job card")}
    <section class="stats-grid">${statCard("Open jobs", data.jobs.filter((job) => !["Ready for pickup", "Completed", "Cancelled"].includes(job.status)).length, "In workshop", "Currently being worked on", "▤")}${statCard("Awaiting parts", data.jobs.filter((job) => job.status === "Awaiting parts").length, "Parts on order", "Keep customers in the loop", "◷")}${statCard("Ready for pickup", data.jobs.filter((job) => job.status === "Ready for pickup").length, "Notify customers", "Complete jobs awaiting collection", "✓")}${statCard("Average turnaround", turnaround.average, `${turnaround.completed.length} timed jobs`, "From job creation to completion", "↗")}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">All job cards <span style="color:#99a39b;font-weight:400">(${filtered.length})</span></h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="job-search" placeholder="Search jobs..." aria-label="Search jobs"></label><select class="filter-select" id="job-filter" aria-label="Filter job status">${["All jobs", "Open", "In progress", "Awaiting parts", "Ready for pickup", "Completed", "Cancelled"].map((status) => `<option ${status === jobFilter ? "selected" : ""}>${status}</option>`).join("")}</select></div></div><div id="jobs-table">${jobTable(filtered, true)}</div></section>`;
}

function customersPage() {
  return `${pageHeader("Customers", "Your customer relationships, all in one place.", "Add customer")}
    <section class="stats-grid">${statCard("Total customers", data.customers.length.toLocaleString(), "Company records", "Live from the hosted workspace", "♙")}${statCard("Vehicles", data.vehicles.length, "Registered", "Linked to company customers", "↻")}${statCard("Paid invoice value", money(data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0)), "Recorded", "From saved invoice payments", "↗")}${statCard("Customer directory", "Live", "Company-scoped", "Visible to authorized staff", "☆")}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">Customer directory</h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="customer-search" placeholder="Search customers..." aria-label="Search customers"></label></div></div><div id="customers-table">${customerTable(data.customers)}</div></section>`;
}

function inventoryPage() {
  return `${pageHeader("Inventory", "Track parts, suppliers, and stock levels.", "Add inventory")}
    <section class="stats-grid">${statCard("Parts & supplies", data.inventory.length, "Across categories", "Your current catalog", "▦")}${statCard("Inventory value", money(data.inventory.reduce((sum, item) => sum + item.stock * item.price, 0)), "At cost price", "Current stock valuation", "↗")}${statCard("Low stock items", data.inventory.filter((item) => item.stock <= item.minimum).length, "Reorder soon", "Below your minimum level", "⚠")}${statCard("Open purchase orders", data.purchaseOrders.filter((order) => ["ordered", "partially_received"].includes(order.status)).length, "Supplier orders", "Awaiting stock receipt", "▤")}</section>
    <div class="secondary-heading"><h2>Purchase orders</h2>${canManagePurchaseOrders() ? '<button class="button button-small" data-action="new-purchase-order">＋ Create purchase order</button>' : ""}</div>
    <section class="panel table-panel">${purchaseOrderTable(data.purchaseOrders)}</section>
    <section class="panel table-panel"><div class="table-toolbar"><div class="toolbar-left"><h2 class="panel-title">Parts catalog</h2></div><div class="toolbar-right"><label class="search-box"><input type="search" id="inventory-search" placeholder="Search parts or SKU..." aria-label="Search inventory"></label></div></div><div id="inventory-table">${inventoryTable(data.inventory)}</div></section>`;
}

function invoicesPage() {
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
  const canAssignOwnerRole = ["owner", "admin"].includes(currentRole);
  const roles = [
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
    <div class="secondary-heading"><h2>Company members</h2><span>Manage accounts and assignments</span></div><section class="team-grid">${data.team.length ? data.team.map((member) => `<article class="team-card"><div class="team-card-top"><span class="customer-avatar">${initials(member.name)}</span><div><h3>${escapeHTML(member.name)}</h3><span class="team-role">${escapeHTML(member.email)}</span><span class="team-role">${escapeHTML(member.role)}</span></div></div><div class="team-stats"><span>Active jobs<br><strong>${member.jobs}</strong></span><span>Hours today<br><strong>${escapeHTML(member.hours)}</strong></span><span>Account<br><strong>Member</strong></span></div>${canInvite && member.userId !== currentUserId && member.role !== "owner" && (canAssignElevatedRoles || !["admin", "it_support"].includes(member.role)) ? `<form class="role-assignment" data-user-id="${escapeHTML(member.userId)}"><label for="name-${escapeHTML(member.userId)}">Member name</label><input id="name-${escapeHTML(member.userId)}" name="fullName" value="${escapeHTML(member.name)}" required><label for="role-${escapeHTML(member.userId)}">Company role</label><div><select id="role-${escapeHTML(member.userId)}" name="role" aria-label="Role for ${escapeHTML(member.name)}">${roles.map(([role, label]) => `<option value="${role}" ${role === member.role ? "selected" : ""}>${label}</option>`).join("")}</select><button class="button button-small" type="submit">Save changes</button></div></form>` : ""}</article>`).join("") : '<div class="table-empty">No company memberships are visible to this account.</div>'}</section>
    <div class="secondary-heading"><h2>Active jobs</h2><span>Company workload</span></div><section class="panel">${jobTable(data.jobs.filter((job) => !["Completed", "Cancelled"].includes(job.status)))}</section>`;
}

function inspectionsPage() {
  const templateCards = data.inspectionTemplates.map((template) => `<article class="inspection-card"><div class="inspection-top"><div><h3>${escapeHTML(template.name)}</h3><p>${escapeHTML(template.vehicle_type)} · ${template.items.length} checklist items</p></div><span class="vehicle-tag">${escapeHTML(template.vehicle_type)}</span></div><div class="checklist">${template.items.map((item) => `<span>${escapeHTML(item.label)}</span>`).join("")}</div></article>`).join("");
  return `${pageHeader("Digital inspections", "Record checklist results against a customer and vehicle.", canCreateInspections() ? "New inspection" : "Contact an administrator", canCreateInspections() ? "new-inspections" : "no-action")}
    <div class="secondary-heading"><h2>Inspection templates</h2><span>Saved for this workshop</span></div><section class="inspection-grid">${templateCards || '<div class="table-empty">No inspection templates are available.</div>'}</section>
    <div class="secondary-heading"><h2>Recent inspections</h2><span>${data.inspections.length} saved records</span></div>
    <section class="panel table-panel">${data.inspections.length ? `<div class="table-wrap"><table><thead><tr><th>Inspection</th><th>Customer</th><th>Vehicle</th><th>Date</th><th>Results</th><th>Status</th></tr></thead><tbody>${data.inspections.map((inspection) => `<tr><td class="customer-cell">${escapeHTML(inspection.template)}</td><td>${escapeHTML(inspection.customer)}</td><td>${escapeHTML(inspection.vehicle)}</td><td>${escapeHTML(inspection.date)}</td><td>${inspection.attentionCount} attention · ${inspection.resultCount} checked</td><td>${statusBadge(inspection.status)}</td></tr>`).join("")}</tbody></table></div>` : '<div class="table-empty">No inspections have been saved yet.</div>'}</section>`;
}

function reportsPage() {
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
    <section class="report-highlight"><span class="stat-icon">↗</span><div><span>Confirmed payment records</span><strong>${money(paidTotal)}</strong></div></section>
    <section class="stats-grid" style="margin-top:16px">
      ${statCard("Customers", data.customers.length, "Live records", "Company customer directory", "♙")}
      ${statCard("Job cards", data.jobs.length, "Live records", "Across all statuses", "▤")}
      ${statCard("Outstanding balance", money(outstanding), "Issued invoices", "Based on payment records", "◷")}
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
  return `${pageHeader("Admin insights", "A live summary of the workshop records in this browser.", "Export all data", "export")}
    <section class="stats-grid">
      ${statCard("Active job cards", activeJobs.length, "Across all jobs", "Excludes ready, completed, and cancelled", "▤")}
      ${statCard("Customers", data.customers.length, "Customer records", "From the Customers tab", "♙")}
      ${statCard("Invoices issued", money(invoiceTotal), `${data.invoices.length} records`, "Total of invoices in this browser", "▧")}
      ${statCard("Outstanding invoices", money(outstanding), "Not marked paid", "From the Invoices tab", "◷")}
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
      <article class="panel">
        <div class="panel-header"><div><h2 class="panel-title">Invoice status summary</h2><p class="panel-caption">All invoice records</p></div><button class="text-link" data-page="invoices">Open invoices&nbsp; →</button></div>
        <div class="inventory-list">${invoiceStatuses.map((status) => {
          const invoices = data.invoices.filter((invoice) => invoice.status === status);
          const total = invoices.reduce((sum, invoice) => sum + Number(invoice.amount || 0), 0);
          return `<div class="inventory-item"><span class="part-copy"><strong>${escapeHTML(status)}</strong></span><span class="stock-level"><strong>${invoices.length}</strong><span>${money(total)}</span></span></div>`;
        }).join("")}</div>
      </article>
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
      <div class="panel-header"><div><h2 class="panel-title">App theme and font</h2><p class="panel-caption">Choose the shared appearance for the staff app and public site.</p></div></div>
      <div class="theme-options" role="radiogroup" aria-label="App theme">
        ${Object.entries(window.NDLOVU_THEME_PALETTES).map(([key, palette]) => `<button class="theme-option ${theme === key ? "selected" : ""}" type="button" data-theme="${key}" role="radio" aria-checked="${theme === key}">
          <span class="theme-swatch" style="background:${palette.primary}"></span><strong>${key.charAt(0).toUpperCase() + key.slice(1)}</strong>${theme === key ? '<span class="theme-check">✓</span>' : ""}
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
  const totals = data.payroll.reduce((sum, record) => sum + record.net, 0);
  const paid = data.payroll.filter((record) => record.status === "paid").reduce((sum, record) => sum + record.net, 0);
  const rows = data.payroll.length ? `<div class="table-wrap"><table><thead><tr><th>Employee</th><th>Pay period</th><th>Basic</th><th>Allowances</th><th>Deductions</th><th>Net pay</th><th>Status</th></tr></thead><tbody>${data.payroll.map((record) => `<tr><td class="customer-cell">${escapeHTML(record.employee)}</td><td>${escapeHTML(record.periodStart)} to ${escapeHTML(record.periodEnd)}</td><td>${money(record.basic)}</td><td>${money(record.allowances)}</td><td>${money(record.deductions)}</td><td class="invoice-amount">${money(record.net)}</td><td>${statusBadge(record.status === "paid" ? "Paid" : "Draft")}</td></tr>`).join("")}</tbody></table></div>` : '<div class="table-empty">No payroll records have been created.</div>';
  return `${pageHeader("HR & Payroll", "Confidential employee pay periods and payroll records.", "", "")}
    ${payrollUnavailable ? '<section class="panel"><div class="table-empty">Payroll records are unavailable. Apply the latest payroll database migration and reload.</div></section>' : ""}
    <section class="stats-grid">${statCard("Net payroll", money(totals), "This period", "All visible payroll records", "R")}${statCard("Paid", money(paid), "Processed", "Completed payroll records", "✓")}${statCard("Employees", data.payroll.length ? new Set(data.payroll.map((record) => record.employee)).size : 0, "Payroll entries", "Unique employee names", "♧")}${statCard("Access", "HR only", "Restricted", "Visible to the HR role", "◉")}</section>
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
  if (!canAccessPage(currentPage)) currentPage = "overview";
  pageContent.innerHTML = pageRenderers[currentPage]();
  document.getElementById("breadcrumb-current").textContent = pageNames[currentPage];
  document.querySelectorAll(".nav-link").forEach((link) => link.classList.toggle("active", link.dataset.page === currentPage));
  const adminLink = document.querySelector(".admin-nav-link");
  adminLink.hidden = !isAdmin;
  const itLink = document.querySelector(".it-nav-link");
  itLink.hidden = !canManageWebsite();
  const hrLink = document.querySelector(".hr-nav-link");
  hrLink.hidden = currentRole !== "hr";
  document.querySelectorAll(".nav-link[data-page]").forEach((link) => {
    link.hidden = !canAccessPage(link.dataset.page);
  });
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
  bindPageEvents();
}

function navigate(page) {
  if (!pageRenderers[page] || !canAccessPage(page)) return;
  currentPage = page;
  document.getElementById("sidebar").classList.remove("open");
  render();
  if (page === "admin") refreshSupportInbox();
}

function bindPageEvents() {
  pageContent.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.page)));
  const payrollForm = document.getElementById("payroll-form");
  if (payrollForm) payrollForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (currentRole !== "hr") {
      toast("Payroll access is restricted to the HR role.");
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
          role: new FormData(form).get("role"),
        },
      });
      if (error) throw error;
      if (result?.error) throw new Error(result.error);
      await loadWorkspaceData(currentRole);
      render();
      toast(result?.message || "Company role updated.");
    } catch (error) {
      console.error("Could not update company member role.", error);
      toast(error.message || "Could not update company role.");
    } finally {
      if (submitButton.isConnected) {
        submitButton.disabled = false;
        submitButton.textContent = "Save changes";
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
      submitButton.disabled = true;
      submitButton.textContent = "Creating...";
      const { data: result, error } = await supabaseClient.functions.invoke("create-company-user", {
        body: {
          fullName: value("name"),
          email: value("email"),
          role: value("role"),
          shopId: currentShopId,
          password: password || undefined,
          redirectTo: appRedirectUrl(),
        },
      });
      submitButton.disabled = false;
      submitButton.textContent = "Save team member";
      if (error) {
        toast(error.message || "The user could not be created.");
        return;
      }
      if (result?.error) {
        toast(result.error);
        return;
      }
      await loadWorkspaceData(currentRole);
      dialog.close();
      render();
      toast(result?.message || "Company invitation sent.");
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

function exportData() {
  const payload = JSON.stringify(data, null, 2);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([payload], { type: "application/json" }));
  link.download = "ndlovu-automotives-workshop-data.json";
  link.click();
  URL.revokeObjectURL(link.href);
  toast("Workshop data exported.");
}

function downloadReport() {
  const confirmedPayments = data.invoices.reduce((sum, invoice) => sum + (invoice.amountPaid || 0), 0);
  const outstandingBalance = data.invoices.reduce((sum, invoice) =>
    sum + (["Unpaid", "Partially paid", "Overdue"].includes(invoice.status) ? invoice.balance || 0 : 0), 0);
  const services = data.jobs.reduce((counts, job) => {
    counts[job.service] = (counts[job.service] || 0) + 1;
    return counts;
  }, {});
  const rows = [
    ["Ndlovu Automotives workspace report", new Date().toISOString()],
    ["Metric", "Value"],
    ["Customers", data.customers.length],
    ["Vehicles", data.vehicles.length],
    ["Job cards", data.jobs.length],
    ["Confirmed payments (ZAR)", confirmedPayments],
    ["Outstanding balance (ZAR)", outstandingBalance],
    ["Inventory value (ZAR)", data.inventory.reduce((sum, item) => sum + item.stock * item.price, 0)],
    [],
    ["Service summary", "Job cards"],
    ...Object.entries(services),
  ];
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `ndlovu-automotives-report-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("Workshop report downloaded.");
}

document.querySelectorAll(".nav-link").forEach((link) => link.addEventListener("click", () => navigate(link.dataset.page)));

function applyTheme(theme, fontFamily = siteSettings.appFont) {
  const selected = window.NDLOVU_THEME_PALETTES[theme] || window.NDLOVU_THEME_PALETTES.forest;
  const fontStack = window.NDLOVU_FONT_STACKS[fontFamily] || window.NDLOVU_FONT_STACKS["DM Sans"];
  document.documentElement.style.setProperty("--green", selected.primary);
  document.documentElement.style.setProperty("--green-dark", selected.dark);
  document.documentElement.style.setProperty("--green-pale", selected.pale);
  document.documentElement.style.setProperty("--font-body", fontStack);
  document.documentElement.style.setProperty("--font-heading", fontStack);
  document.documentElement.style.setProperty("--site-primary", selected.primary);
  document.documentElement.style.setProperty("--site-dark", selected.dark);
  document.documentElement.style.setProperty("--site-pale", selected.pale);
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
  const { data: memberships, error } = await supabaseClient
    .from("shop_memberships")
    .select("shop_id, role, shops(name)")
    .eq("user_id", user.id)
    .limit(1);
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
  currentUserId = user.id;
  currentUserName = user.user_metadata?.full_name || user.email || "Company account";
  isAdmin = ["owner", "admin", "manager", "supervisor"].includes(membership.role);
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
  try {
    await loadSiteSettings();
  } catch (error) {
    console.error("Could not load website settings.", error);
    siteSettingsUnavailable = true;
    siteSettings = { ...window.NDLOVU_SITE_DEFAULTS };
    applyTheme(siteSettings.appTheme, siteSettings.appFont);
  }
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
      isAdmin = false;
      isITSupport = false;
      currentShopId = null;
      currentRole = null;
      currentUserId = null;
      currentUserName = null;
      currentPage = "overview";
      data = emptyWorkspace();
      supportInbox = { conversations: [], tickets: [], loading: false, error: null };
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
  authSubmit.disabled = true;
  authSubmit.textContent = "Signing in...";
  const formData = new FormData(authForm);
  const email = String(formData.get("email") || "").trim();
  const password = String(formData.get("password") || "");
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  authSubmit.disabled = false;
  authSubmit.textContent = "Sign in";
  if (error) {
    authError.textContent = error.message || "Sign-in failed. Check your email and password.";
    return;
  }
  if (data.session) await showAuthenticatedState(data.session);
});

authResetPassword.addEventListener("click", async () => {
  if (!supabaseClient) return;
  const email = document.getElementById("auth-email").value.trim();
  if (!email) {
    authError.textContent = "Enter your work email before requesting a reset.";
    return;
  }
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: appRedirectUrl(),
  });
  authError.style.color = error ? "#b15d53" : "#558764";
  authError.textContent = error ? error.message : "If the account exists, a password reset email has been sent.";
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

render();
