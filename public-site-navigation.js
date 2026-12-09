const appReturnKey = "ndlovu-app-return";
const siteParams = new URLSearchParams(window.location.search);

const publicPages = [
  { href: "website.html", label: "Home", home: true },
  { href: "services.html", label: "Services" },
  { href: "about.html", label: "About" },
  { href: "contact.html", label: "Contact" },
  { href: "advertise.html", label: "Advertise" },
  { href: "links.html", label: "Quick links" },
];

function buildPublicNavigation() {
  const header = document.querySelector(".site-header");
  if (!header) return;
  if (!document.querySelector(".site-motion-background")) {
    const backdrop = document.createElement("div");
    backdrop.className = "site-motion-background";
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.innerHTML = `<video autoplay muted loop playsinline preload="metadata" poster="website-assets/garage-service.jpg"><source src="website-assets/catalogue-workshop-tour.webm" type="video/webm"><source src="website-assets/catalogue-workshop-tour.mp4" type="video/mp4"></video><span class="site-motion-wash"></span>`;
    document.body.prepend(backdrop);
  }
  let nav = header.querySelector("nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Main navigation");
    header.append(nav);
  }

  const currentFile = window.location.pathname.split("/").pop() || "index.html";
  const onHome = currentFile === "index.html" || currentFile === "website.html";
  nav.innerHTML = publicPages.map(({ href, label, home }) => {
    const active = home ? onHome : currentFile === href;
    return `<a href="${home ? "./" : href}"${active ? ' aria-current="page"' : ""}>${label}</a>`;
  }).join("");
  const appLink = document.createElement("a");
  appLink.href = "app.html";
  appLink.className = "nav-cta";
  appLink.textContent = "Staff app";
  nav.append(appLink);
}

buildPublicNavigation();

if (siteParams.get("from") === "app") {
  window.sessionStorage.setItem(appReturnKey, "true");
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete("from");
  window.history.replaceState(null, "", cleanUrl);
}

if (window.sessionStorage.getItem(appReturnKey) === "true") {
  const siteNavigation = document.querySelector(".site-header nav");
  if (siteNavigation) {
    document.documentElement.classList.add("has-app-return");
    const returnLink = document.createElement("a");
    returnLink.href = "app.html";
    returnLink.className = "nav-cta";
    returnLink.textContent = "Back to app";
    returnLink.addEventListener("click", () => {
      window.sessionStorage.removeItem(appReturnKey);
    });
    siteNavigation.prepend(returnLink);
  }
}
