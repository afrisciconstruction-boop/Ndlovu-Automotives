const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[char]);

function videoEmbedUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      const videoId = url.searchParams.get("v") || url.pathname.match(/^\/embed\/([A-Za-z0-9_-]+)/)?.[1];
      return videoId ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}` : null;
    }
    if (url.hostname === "youtu.be") {
      const videoId = url.pathname.slice(1).split("/")[0];
      return videoId ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}` : null;
    }
    if (["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(url.hostname)) {
      const videoId = url.pathname.match(/\/(?:video\/)?(\d+)/)?.[1];
      return videoId ? `https://player.vimeo.com/video/${videoId}` : null;
    }
  } catch {
    return null;
  }
  return null;
}

function applyWebsiteSettings(settings) {
  const palettes = window.NDLOVU_THEME_PALETTES;
  const palette = palettes[settings.appTheme] || palettes.forest;
  const fontStack = window.NDLOVU_FONT_STACKS[settings.appFont] || window.NDLOVU_FONT_STACKS["DM Sans"];
  document.documentElement.style.setProperty("--site-primary", palette.primary);
  document.documentElement.style.setProperty("--site-dark", palette.dark);
  document.documentElement.style.setProperty("--site-pale", palette.pale);
  document.documentElement.style.setProperty("--site-background", palette.siteBackground);
  document.documentElement.style.setProperty("--site-surface", palette.siteSurface);
  document.documentElement.style.setProperty("--site-surface-alt", palette.siteSurfaceAlt);
  document.documentElement.style.setProperty("--site-line", palette.line);
  document.documentElement.style.setProperty("--site-text", palette.ink);
  document.documentElement.style.setProperty("--site-muted", palette.muted);
  document.documentElement.style.setProperty("--site-hero-start", palette.siteHeroStart);
  document.documentElement.style.setProperty("--site-hero-mid", palette.siteHeroMid);
  document.documentElement.style.setProperty("--site-hero-end", palette.siteHeroEnd);
  document.documentElement.style.setProperty("--font-body", fontStack);
  document.documentElement.style.setProperty("--font-heading", fontStack);
}

function safeLogoUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" ||
      (url.origin === window.location.origin && /(?:^|\/)website-assets\//.test(url.pathname))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function renderBrandLogo(image, fallback, settings) {
  const url = safeLogoUrl(settings.logoUrl);
  image.hidden = !url;
  fallback.hidden = Boolean(url);
  image.alt = url ? `${settings.brandName} logo` : "";
  if (url) image.src = url;
  else image.removeAttribute("src");
}

function renderWebsite(settings) {
  applyWebsiteSettings(settings);
  document.body.dataset.layout = ["classic", "centered", "editorial"].includes(settings.layout)
    ? settings.layout
    : "classic";
  document.title = `${settings.brandName} — Automotive services`;
  document.querySelector('meta[name="description"]').content = settings.heroDescription;
  document.getElementById("public-brand").textContent = settings.brandName;
  document.getElementById("footer-brand-name").textContent = settings.brandName;
  renderBrandLogo(
    document.getElementById("public-brand-logo"),
    document.querySelector(".site-header .brand-mark"),
    settings,
  );
  renderBrandLogo(
    document.getElementById("footer-brand-logo"),
    document.querySelector(".footer-brand .brand-mark"),
    settings,
  );
  document.getElementById("site-hero-title").textContent = settings.heroTitle;
  document.getElementById("site-hero-description").textContent = settings.heroDescription;
  document.getElementById("catalogue-title").textContent = settings.catalogueTitle;
  document.getElementById("catalogue-description").textContent = settings.catalogueDescription;

  const serviceCatalog = document.getElementById("service-catalog");
  serviceCatalog.innerHTML = settings.services.length
    ? settings.services.map((service) => `<article class="service-card"><h3>${escapeHTML(service.name)}</h3><p>${escapeHTML(service.description)}</p></article>`).join("")
    : '<p class="catalogue-empty">Please contact us to discuss your vehicle service needs.</p>';

  const photos = settings.photos.map((value) => {
    try {
      const url = new URL(value, window.location.href);
      return url.protocol === "https:" ||
        (url.origin === window.location.origin && /(?:^|\/)website-assets\//.test(url.pathname))
        ? url.href
        : null;
    } catch { return null; }
  }).filter(Boolean);
  const videos = settings.videos.map((value) => {
    try {
      const url = new URL(value);
      const projectHost = new URL((window.NDLOVU_SUPABASE || {}).url).hostname;
      if (url.protocol === "https:" && url.hostname === projectHost &&
          url.pathname.startsWith("/storage/v1/object/public/website-media/")) {
        const extension = url.pathname.match(/\.(mp4|webm|ogv)$/i)?.[1]?.toLowerCase();
        const type = { mp4: "video/mp4", webm: "video/webm", ogv: "video/ogg" }[extension];
        if (type) return `<video autoplay muted loop playsinline controls preload="metadata"><source src="${escapeHTML(url.href)}" type="${type}">Your browser does not support this video.</video>`;
      }
    } catch {
      return videoEmbedUrl(value)
        ? `<iframe src="${escapeHTML(videoEmbedUrl(value))}" title="${escapeHTML(settings.brandName)} service video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`
        : "";
    }
    const embedUrl = videoEmbedUrl(value);
    return embedUrl
      ? `<iframe src="${escapeHTML(embedUrl)}" title="${escapeHTML(settings.brandName)} service video" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`
      : "";
  }).filter(Boolean);
  const stockMedia = (window.NDLOVU_CATALOGUE_MEDIA || []).map((media) => {
    const src = new URL(media.src, window.location.href).href;
    const credit = `Media by <a href="${escapeHTML(media.creatorUrl)}" target="_blank" rel="noopener noreferrer">${escapeHTML(media.creator)}</a> · <a href="${escapeHTML(media.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a> · <a href="${escapeHTML(media.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHTML(media.license)}</a>`;
    const mediaElement = media.type === "video"
      ? `<video autoplay muted loop playsinline controls preload="metadata" poster="website-assets/catalogue-motorcycle-service.jpg"><source src="${escapeHTML(src)}" type="video/webm"><source src="${escapeHTML(new URL("website-assets/catalogue-workshop-tour.mp4", window.location.href).href)}" type="video/mp4">${escapeHTML(media.alt)}</video>`
      : `<img src="${escapeHTML(src)}" alt="${escapeHTML(media.alt)}" loading="lazy">`;
    return `<figure class="gallery-card">${mediaElement}<figcaption><strong>${escapeHTML(media.title)}</strong><small>${credit}</small></figcaption></figure>`;
  });
  document.getElementById("site-gallery").innerHTML = [
    ...stockMedia,
    ...photos.map((url) => `<figure class="gallery-card"><img src="${escapeHTML(url)}" alt="${escapeHTML(settings.brandName)} workshop or service photo" loading="lazy"><figcaption><strong>Workshop photo</strong></figcaption></figure>`),
    ...videos.map((video) => `<figure class="gallery-card">${video}<figcaption><strong>Workshop video</strong></figcaption></figure>`),
  ].join("");

  const contactDetails = [
    settings.contactPhone ? `<a href="tel:${escapeHTML(settings.contactPhone.replace(/[^\d+]/g, ""))}">${escapeHTML(settings.contactPhone)}</a>` : "",
    settings.location ? `<span>${escapeHTML(settings.location)}</span>` : "",
  ].filter(Boolean).join(" · ");
  const contactContent = contactDetails || "Contact details will be available soon.";
  document.getElementById("hero-contact").innerHTML = contactContent;
  document.getElementById("contact").innerHTML = `<strong>Contact Ndlovu Automotives</strong><br>${contactContent}`;
}

async function loadPublicSiteContent() {
  const settings = { ...window.NDLOVU_SITE_DEFAULTS };
  const config = window.NDLOVU_SUPABASE || {};
  if (!config.url || !config.anonKey || !window.supabase?.createClient) {
    renderWebsite(settings);
    return;
  }

  const client = window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client
    .from("site_content")
    .select("settings")
    .eq("is_published", true)
    .limit(1)
    .maybeSingle();
  if (error) {
    console.error("Could not load the published service catalogue.", error);
    renderWebsite(settings);
    document.getElementById("catalogue-description").textContent =
      "The latest catalogue is unavailable. Please contact the business directly.";
    return;
  }

  const saved = data?.settings || {};
  renderWebsite({
    ...settings,
    ...saved,
    services: Array.isArray(saved.services) ? saved.services : settings.services,
    logoUrl: typeof saved.logoUrl === "string" ? saved.logoUrl : settings.logoUrl,
    photos: Array.isArray(saved.photos) ? saved.photos : settings.photos,
    videos: Array.isArray(saved.videos) ? saved.videos : [],
  });
}

loadPublicSiteContent();
