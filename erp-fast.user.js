// ==UserScript==
// @name         ERP — Dock, fast search, faster Work Orders and Planning
// @namespace    adztrz
// @icon         https://raw.githubusercontent.com/Adztrz/erp-script/main/icons/dock.png
// @version      3.56.0
// @description  Work Orders: loads the newest 500 of each list instead of 8,000 (1000 or All any time). Approvals: shows the first 50 waiting reports (100 or All any time), and a Review queue that goes through them from the keyboard on the ERP's own review window, or approves the ones you tick. Planning: reuses the 11 MB of network assets for 15 minutes, and a district picker keeps the cable route lists short so the form stops lagging; Bulk SPK makes one SPK per FDT → FAT route from a pasted message, or a set number of activation SPKs per technician ("Budi santoso 10 spk"), no form needed. LDN Radius → Pelanggan and Finance → Invoices: instant search as you type, any word order, spacing and punctuation ignored, forgiving of spelling (winna = wina).
// @match        https://*/*
// @run-at       document-start
// @grant        none
// @homepageURL  https://github.com/Adztrz/erp-script
// @updateURL    https://raw.githubusercontent.com/Adztrz/erp-script/main/erp-fast.user.js
// @downloadURL  https://raw.githubusercontent.com/Adztrz/erp-script/main/erp-fast.user.js
// ==/UserScript==

(() => {
  "use strict";
  // Runs only on the one ERP site: its hostname's FNV-1a hash is kept here instead of the address itself.
  // Anywhere else the script stops at this line.
  const SITE = "bd1fa6a8";
  let h = 0x811c9dc5;
  for (const c of location.hostname) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  if (h.toString(16) !== SITE) return;
  if (window.name === "erp-dock-bg") return; // the Dock's own unseen Tiket page (Tiket NOC actions): the page alone

  // ---------- no "Versi baru aplikasi" bar ----------
  // The ERP is deployed many times an hour, and each deploy raised a blue bar asking to reload (or reloaded an idle page
  // by itself). Two triggers, both switched off here, before the page's own scripts run:
  // - its version check (every 30 min and on returning to the tab) stays quiet while its own "Nanti" snooze is set, so the
  //   snooze is set far ahead, for this tab;
  // - a new service worker taking over fires "controllerchange", which shows the bar and reloads; the page's listener for
  //   that event is never added.
  // The new version still arrives with any reload or new tab you open yourself.
  try { sessionStorage.setItem("sw_update_snooze_until", String(Date.now() + 10 * 365 * 864e5)); } catch {}
  try {
    const sw = navigator.serviceWorker, add = sw && sw.addEventListener;
    if (add) sw.addEventListener = function (type, fn, opts) { if (type === "controllerchange") return; return add.call(this, type, fn, opts); };
  } catch {}


  // ---------- no "Aktifkan Izin Dulu" screen ----------
  // The ERP covers the whole page with a dark "Aktifkan Izin Dulu" screen (data-layar-wajib) when the browser has
  // Location or Notifications blocked. A desk needs neither, so the screen is hidden (not removed, so the page's own
  // code keeps working) and the page scrolls as usual under it. Allowing both in the browser still works the same.
  // The red "Alarm Insiden Kritis" screen uses the same mark but has an aria-label, so it stays.
  try {
    const css = document.createElement("style"), izin = "[data-layar-wajib]:not([aria-label])";
    css.textContent = `${izin}{display:none!important}html:has(${izin}),body:has(${izin}){overflow:auto!important}`;
    (document.head || document.documentElement).append(css);
  } catch {}

  // ---------- the critical alarm, without its siren ----------
  // "Alarm Insiden Kritis" also plays a square-wave siren (880/620 Hz, every 450 ms) and vibrates until someone presses
  // Matikan Alarm. The red screen and its buttons stay; only the siren is muted: while that screen is up, nothing
  // reaches the speakers through Web Audio, and the vibration is skipped. The Dock's own soft chime for the alarm
  // (285) goes through the browser's connect, kept here as rawConnect.
  const alarmUp = () => !!document.querySelector('[data-layar-wajib][aria-label="Alarm insiden kritis"]');
  const rawConnect = typeof AudioNode === "function" ? AudioNode.prototype.connect : null;
  try {
    const connect = rawConnect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode && alarmUp()) return to;
      return connect.call(this, to, ...rest);
    };
    const vibrate = navigator.vibrate;
    if (vibrate) navigator.vibrate = function (p) { return alarmUp() && p ? true : vibrate.call(this, p); };
  } catch {}
  // ---------- one palette for every Dock surface ----------
  // The Dock, its switch, the LDN fast search, the aktivasi card, the chat and the Jam jaga pill all draw from these. CSS
  // reads them as custom properties (TOKENS, set on each surface's root); canvas and SVG code reads INK directly, since a
  // canvas can't read a CSS variable. red is for fills and dots; red-ink is the lighter red for small text on the dark
  // panels (≈6.4:1 where red is ≈4.6:1).
  const INK = Object.freeze({ canvas: "#07090b", card: "#090b0c", raised: "#1a1d1e", edge: "#363738", hair: "#262727", bone: "#e9e1dc",
    paper: "#efefed", body: "#b3b0af", muted: "#8a8b8a", green: "#55bc82", red: "#f12614", redInk: "#ff6a5c", amber: "#e0b252", blue: "#3e7edf" });
  const TOKENS = Object.entries(INK).map(([k, v]) => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${v};`).join(" ");
  // ---------- Monochrome: the whole site in Faust's black and bone (Dock → the half-circle button) ----------
  // The ERP is shadcn: its colours are HSL variables (--background, --primary, …), swapped here for Faust's palette:
  // near-black canvas #07090b, graphite cards, bone #e9e1dc as the one "colour" (primary buttons, focus, links).
  // Panels that hard-code Tailwind blues/violets/cyans (BOQ box, route cards, badges) are rewritten from the site's own
  // stylesheets: every such colour becomes a warm grey of the same lightness. Red, green and amber stay, slightly muted,
  // so errors and status still read. Applied at page start (no flash) and to each stylesheet a page loads later.
  const MONO = "erpDock.mono";
  const monoOn = () => { try { return localStorage.getItem(MONO) === "1"; } catch { return false; } };
  const MONO_VARS = `
    html.erp-mono, html.erp-mono.dark { color-scheme: dark;
      --background: 210 22% 4%; --foreground: 40 8% 93%; --card: 200 14% 4.5%; --card-foreground: 40 8% 93%;
      --popover: 200 14% 5%; --popover-foreground: 40 8% 93%;
      --primary: 23 23% 89%; --primary-foreground: 210 22% 4%; --primary-text: 23 23% 89%; --primary-text-terang: 23 23% 89%; --primary-text-gelap: 23 23% 89%;
      --secondary: 200 7% 11%; --secondary-foreground: 40 8% 93%; --muted: 200 5% 13%; --muted-foreground: 20 3% 62%;
      --accent: 200 6% 16%; --accent-foreground: 40 8% 93%;
      --destructive: 5 70% 50%; --destructive-foreground: 0 0% 98%; --danger-foreground: 5 100% 75%; --danger-muted: 5 30% 13%;
      --success: 146 42% 53%; --success-foreground: 146 40% 72%; --success-muted: 146 20% 12%;
      --warning: 40 69% 60%; --warning-foreground: 40 70% 76%; --warning-muted: 40 25% 12%;
      --info: 23 10% 70%; --info-foreground: 23 15% 82%; --info-muted: 200 5% 13%;
      --border: 180 1% 15%; --border-strong: 210 2% 22%; --input: 200 5% 14%; --ring: 23 23% 89%;
      --sidebar-background: 200 14% 4%; --sidebar-foreground: 40 8% 90%; --sidebar-primary: 23 23% 89%; --sidebar-primary-foreground: 210 22% 4%;
      --sidebar-accent: 200 7% 11%; --sidebar-accent-foreground: 40 8% 96%; --sidebar-border: 180 1% 14%; --sidebar-ring: 23 23% 89%; }
    html.erp-mono body { background: #07090b; }
    html.erp-mono ::selection { background: rgba(233,225,220,.25); }
    /* status dots (LDN's INET column and its legend): sky "online through the router only" would turn into a grey
       darker than offline's, so online reads bright and offline dim: green = online in RADIUS LDN, bone = online
       through the router only, dark grey = offline, near-black with its red ring = not monitored */
    html.erp-mono .rounded-full.bg-sky-500 { background-color: #e9e1dc !important; }
    html.erp-mono .rounded-full.bg-gray-400 { background-color: #4a4d4f !important; }
    html.erp-mono .rounded-full.bg-gray-300 { background-color: #1f2223 !important; }
    /* "primary" is bone here, so white text on it (the MRTG report's header bar, banners) turns into the dark ink */
    html.erp-mono .bg-primary.text-white, html.erp-mono .from-primary.text-white { color: hsl(var(--primary-foreground)) !important; }
    /* a white or near-white box the ERP gives no dark-mode colour (QR boxes, printed reports, 66 places in all) keeps its
       light fill, so its text and the text inside it take dark ink instead of Monochrome's light text */
    html.erp-mono :is(.bg-white, .bg-slate-50, .bg-gray-50, .bg-zinc-50, .bg-neutral-50, .bg-slate-100, .bg-gray-100):not([class*="dark:bg-"]) {
      --foreground: 210 22% 8%; --card-foreground: 210 22% 8%; --muted-foreground: 20 3% 36%; color: hsl(210 22% 8%); }
    ${monoTints()}`;
  // a pale see-through tint the ERP gives no dark colour (Papan Pengumuman's cards are bg-amber-50/40) lay a muddy beige
  // over the black card under light grey text: amber/red/green ones become that status's dark wash, the rest a quiet
  // graphite, and their dark ink (text-amber-900, …) the page's light text. Only a plain bg- token counts, not hover:bg-.
  function monoTints() {
    const tok = (hues, steps) => hues.flatMap((h) => steps.flatMap((s) => [`[class^="bg-${h}-${s}/"]`, `[class*=" bg-${h}-${s}/"]`])).join(", ");
    const groups = [[["amber", "yellow", "orange"], "hsl(var(--warning-muted))"], [["red", "rose"], "hsl(var(--danger-muted))"],
      [["green", "emerald", "lime", "teal"], "hsl(var(--success-muted))"],
      [["blue", "sky", "cyan", "indigo", "violet", "purple", "fuchsia", "pink", "slate", "gray", "zinc", "neutral", "stone"], "hsl(var(--muted) / .6)"]];
    return groups.map(([hues, bg]) => { const box = `html.erp-mono :is(${tok(hues, [50, 100])}):not([class*="dark:bg-"])`;
      return `${box} { background-color: ${bg} !important; }\n    ${box} :is([class*="text-"][class*="-800"], [class*="text-"][class*="-900"]), ${box}:is([class*="text-"][class*="-800"], [class*="text-"][class*="-900"]) { color: hsl(var(--foreground)) !important; }`; }).join("\n    ");
  }
  let monoSheet = null;
  const monoDone = new WeakSet();
  // a colour literal → its warm-grey twin, unless it is red, green or amber (those are only toned down a little)
  function monoColour(r, g, b, a) {
    const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2, d = max - min;
    if (d < 0.08) return null; // already grey
    let hue = 0; const R = r / 255, G = g / 255, B = b / 255;
    hue = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4; hue = (hue * 60 + 360) % 360;
    const keep = hue < 50 || hue >= 335 || (hue >= 85 && hue < 170); // red/orange/amber, green
    if (keep) return null;
    const L = Math.round(l * 100);
    return `hsl(30 ${L > 50 ? 6 : 4}% ${L}%${a != null && a !== "1" ? ` / ${a}` : ""})`;
  }
  const hexRgb = (h) => { h = h.slice(1); if (h.length <= 4) h = [...h].map((c) => c + c).join(""); const n = parseInt(h.slice(0, 6), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255, h.length === 8 ? String(+(parseInt(h.slice(6), 16) / 255).toFixed(3)) : null]; };
  function monoValue(v) {
    let changed = false;
    const out = v.replace(/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([^)]+))?\)/gi, (m, r, g, b, a) => {
      const [R, G, B, A] = r ? [+r, +g, +b, a?.trim() ?? null] : hexRgb(m);
      const t = monoColour(R, G, B, A); if (!t) return m; changed = true; return t;
    });
    return changed ? out : null;
  }
  function monoSweep() {
    if (!monoOn() || !monoSheet) return;
    const add = [];
    const walk = (rules, wrap) => {
      for (const r of rules) {
        if (r.cssRules && !r.selectorText) { const cond = r.conditionText || r.media?.mediaText; walk(r.cssRules, cond && r.constructor.name.includes("Media") ? `@media ${cond}` : wrap); continue; }
        if (!r.selectorText || !r.style) continue;
        const decl = [];
        for (const prop of r.style) { const v = r.style.getPropertyValue(prop); if (!/#|rgb/i.test(v)) continue; const t = monoValue(v); if (t) decl.push(`${prop}: ${t}${r.style.getPropertyPriority(prop) ? " !important" : ""}`); }
        if (!decl.length) continue;
        const sel = r.selectorText.split(/,(?![^(]*\))/).map((x) => /^\s*(html|:root)\b/.test(x) ? x.replace(/^\s*(html|:root)/, "html.erp-mono") : `html.erp-mono ${x.trim()}`).join(", ");
        const rule = `${sel} { ${decl.join("; ")} }`;
        add.push(wrap ? `${wrap} { ${rule} }` : rule);
      }
    };
    for (const sh of document.styleSheets) {
      if (sh.ownerNode?.id?.startsWith("erp-") || monoDone.has(sh)) continue;
      try { walk(sh.cssRules, null); monoDone.add(sh); } catch { /* another origin's sheet: skipped */ }
    }
    if (add.length) monoSheet.textContent += "\n" + add.join("\n");
  }
  function monoApply() {
    const on = monoOn(), root = document.documentElement;
    root.classList.toggle("erp-mono", on);
    if (on && !monoSheet) {
      // !important: the ERP also writes its brand colours inline on <html> (tenant theme), which beats a plain rule
      monoSheet = document.createElement("style"); monoSheet.id = "erp-mono"; monoSheet.textContent = MONO_VARS.replace(/(--[\w-]+: [^;]+);/g, "$1 !important;");
      (document.head || root).append(monoSheet);
    }
    if (on) monoSweep();
  }
  monoApply();
  // pages load more stylesheets as you move around: sweep each once it has loaded
  new MutationObserver((ms) => { if (!monoOn()) return; for (const m of ms) for (const n of m.addedNodes) if (n.tagName === "LINK" || n.tagName === "STYLE") { n.tagName === "LINK" ? n.addEventListener("load", monoSweep, { once: true }) : setTimeout(monoSweep, 0); } })
    .observe(document.documentElement, { childList: true, subtree: true });
  addEventListener("load", () => monoApply());
  const monoToggle = () => { try { localStorage.setItem(MONO, monoOn() ? "0" : "1"); } catch {} monoApply(); };

  // Measured on 10 Nov 2026: Work Orders asked for limit=5000 (all recent) and limit=3000 (open), 11.6 MB, drew 6,347 rows
  // (205,000 elements) and froze the tab ~4.9 s. With 500 of each: 589 rows, 19,000 elements, ~0.4 s.
  // Planning downloads networkAssets twice (7.4 MB backbone + 3.8 MB OLT/ODP/…) every visit.
  const KEY = "erpFast.limit";          // "500" | "1000" | "all"
  const TTL = 15 * 60 * 1000;           // how long Planning's asset lists are reused
  const CACHE = "erp-fast-assets";
  const limit = () => { try { return localStorage.getItem(KEY) || "500"; } catch { return "500"; } };
  // Measured 11 Nov 2026: Technical → Approvals draws every waiting report (275 rows, 8,300 elements) and redraws them all on
  // each click, freezing ~0.3 s per filter open. Showing the first 50 (rest hidden, data untouched) brings that to ~0.05 s.
  const ROWS = "erpFast.rows";          // "50" | "100" | "all"
  const rowsShown = () => { try { return localStorage.getItem(ROWS) || "50"; } catch { return "50"; } };
  const onApprovals = () => location.pathname.startsWith("/technical/approvals");

  const realFetch = window.fetch;
  let lastAuth = null; // the page's latest sign-in header (memory only)
  let payingNow = 0;   // Dock payments in flight: the update reload waits for them
  let staleSince = 0;  // when a newer ERP build was first seen (0 = this page is current); see "ERP updated" below
  let staleOk = 0;     // when you last chose to save on an old build anyway
  let touched = Date.now(); // your last click, key or scroll wheel
  window.fetch = async function (input, init) {
    let url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const u = new URL(url, location.href);

    // a save from a page that's been out of date for over an hour: ask first (the page and the server may no longer agree)
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    // (only right after a click or key, so the page's own background requests never raise it)
    if (method !== "GET" && method !== "HEAD" && u.origin === location.origin && staleSince && Date.now() - touched < 5000 && Date.now() - staleSince > 3600e3 && Date.now() - staleOk > 600e3
        && !u.pathname.startsWith("/api/version") && !u.pathname.startsWith("/api/auth")) {
      if (!confirm("The ERP was updated over an hour ago and this page is still the old version.\n\nSaving from an old page can fail or save something wrongly. Press Cancel, copy anything you typed, then reload the page (F5) and save there.\n\nPress OK to save anyway.")) {
        throw new TypeError("Not sent: this page is an old version of the ERP. Reload the page (F5) and try again.");
      }
      staleOk = Date.now();
    }

    // fast search: the page's own sign-in and which month it shows (see fastSearch below)
    if (u.pathname.startsWith("/api/")) {
      const auth = init?.headers ? new Headers(init.headers).get("authorization") : input instanceof Request ? input.headers.get("authorization") : null;
      if (auth) lastAuth = auth;
      for (const seen of searches) seen(u, auth);
    }

    // Work Orders: ask for fewer rows (only ever lower than what the page asked for)
    if (u.pathname === "/api/pg-read/workOrders" && limit() !== "all") {
      const want = Number(limit()), asked = Number(u.searchParams.get("limit") || 0);
      if (!asked || asked > want) {
        u.searchParams.set("limit", String(want));
        input = typeof input === "string" || input instanceof URL ? u.href : new Request(u.href, input);
        noteTrimmed();
      }
      return realFetch.call(this, input, init);
    }

    // Planning: network assets reused for a while (same URL, GET only)
    if (u.pathname === "/api/pg-read/networkAssets" && location.pathname.startsWith("/planning") && (init?.method ?? "GET").toUpperCase() === "GET" && "caches" in window) {
      try {
        const box = await caches.open(CACHE), hit = await box.match(u.href);
        const at = Number(hit?.headers.get("x-erp-fast-at") || 0);
        if (hit && Date.now() - at < TTL) { showAssets(at); return narrow(u, hit); }
        const res = await realFetch.call(this, input, init);
        if (res.ok) {
          const body = await res.clone().blob(), h = new Headers(res.headers);
          h.set("x-erp-fast-at", String(Date.now()));
          await box.put(u.href, new Response(body, { status: res.status, statusText: res.statusText, headers: h }));
        }
        showAssets(Date.now());
        return narrow(u, res);
      } catch { /* no cache: plain fetch */ }
    }
    return realFetch.call(this, input, init);
  };

  // Planning → Rute Tarikan Kabel: "DARI Aset" and "KE Aset" each list every OLT/FDT/ODP/FAT/pole/ODC (5,095 on
  // 11 Nov 2026) and the page redraws both lists on every key pressed anywhere in the form (~0.13 s a key, 2.1 s to show
  // the section, ~3 s to open a list). Picking a district in the bar keeps that district's assets plus every OLT and ODC,
  // so the lists hold a few hundred. Only the page's copy is narrowed; nothing is written anywhere.
  const AREA = "erpFast.area";          // "" = all districts, else a kecamatan
  const area = () => { try { return localStorage.getItem(AREA) || ""; } catch { return ""; } };
  let areas = null;                     // [[kecamatan, count]] from the last full list
  let areaKept = 0, areaAll = 0;
  async function narrow(u, res) {
    if (!res.ok || !/\bOLT\b/.test(u.searchParams.get("in") || "")) return res;
    try {
      const j = await res.clone().json();
      if (!Array.isArray(j?.data)) return res;
      // 1,948 of 5,095 have no kecamatan: placed by their village (1,414), else the nearest placed asset (140); the 394
      // with neither are kept, except poles (372 of them), which a cable route never starts or ends at without a place
      const low = (v) => String(v ?? "").trim().toLowerCase();
      const names = new Map(), byDesa = new Map(), placed = [];
      for (const a of j.data) if (a.kecamatan) {
        names.set(low(a.kecamatan), names.get(low(a.kecamatan)) || String(a.kecamatan).trim());
        if (a.desa) byDesa.set(low(a.desa), low(a.kecamatan));
        if (a.lokasiKoordinat?.latitude != null) placed.push(a);
      }
      const where = (a) => {
        if (a.kecamatan) return low(a.kecamatan);
        if (byDesa.has(low(a.desa))) return byDesa.get(low(a.desa));
        const p = a.lokasiKoordinat; if (p?.latitude == null) return "";
        let best = Infinity, k = "";
        for (const b of placed) { const q = b.lokasiKoordinat, d = (q.latitude - p.latitude) ** 2 + (q.longitude - p.longitude) ** 2; if (d < best) { best = d; k = low(b.kecamatan); } }
        return k;
      };
      const tally = new Map(), at = j.data.map((a) => { const k = where(a); if (k) tally.set(k, (tally.get(k) || 0) + 1); return k; });
      areas = [...tally].map(([k, n]) => [names.get(k), n]).sort((x, y) => x[0].localeCompare(y[0], "id"));
      areaAll = j.data.length;
      const want = area().toLowerCase();
      if (!want || !tally.has(want)) { areaKept = 0; draw(); return res; }
      j.data = j.data.filter((a, i) => a.tipeAset === "OLT" || a.tipeAset === "ODC" || at[i] === want || (!at[i] && a.tipeAset !== "Tiang"));
      if ("count" in j) j.count = j.data.length;
      areaKept = j.data.length; draw();
      const h = new Headers(res.headers); h.delete("content-length"); h.set("content-type", "application/json");
      return new Response(JSON.stringify(j), { status: res.status, statusText: res.statusText, headers: h });
    } catch { return res; }
  }

  // ---------- the little switch, bottom-right ----------
  let assetsAt = 0;
  function noteTrimmed() { draw(); }
  // Approvals has no request to hook, so the bar follows page changes and the row count on its own (cheap: one count a second)
  let lastPath = "", rowCount = -1;
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    const moved = location.pathname !== lastPath; lastPath = location.pathname;
    if (moved ? onApprovals() || document.getElementById("erp-fast-rows") || document.getElementById("erp-fast")?.getAttribute("aria-label")?.startsWith("Approval")
      : onApprovals() && document.querySelectorAll("main table tbody > tr").length !== rowCount) draw();
  }, 1000);
  function showAssets(at) { assetsAt = at; draw(); }

  // Faust's Night Ledger: a ledger card floating on the page (the Float shadow, 8px corners), a bone tag-with-dot label,
  // 8px segment buttons with the active one in raised graphite, transit-blue focus, the soft Column curve on entry.
  const css = `
    #erp-fast, #erp-review-hud { ${TOKENS} }
    #erp-fast {
      position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; display: flex; align-items: center; gap: 12px;
      padding: 6px 6px 6px 14px; border-radius: 8px; background: var(--card); color: var(--body);
      font: 400 14px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-feature-settings: "cv11", "tnum";
      box-shadow: inset 0 0 0 1px var(--edge), 0 40px 32px rgba(0,0,0,.18), 0 22px 18px rgba(0,0,0,.2), 0 12px 10px rgba(0,0,0,.2),
        0 6px 5px rgba(0,0,0,.18), 0 2px 2px rgba(0,0,0,.2);
      animation: erp-fast-in .7s cubic-bezier(.1, 0, .1, 1) both; -webkit-font-smoothing: antialiased; }
    @keyframes erp-fast-in { from { opacity: 0; transform: translateY(12px); filter: blur(2px); } }
    #erp-fast .tag { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 500; letter-spacing: .06em;
      text-transform: uppercase; color: var(--muted); white-space: nowrap; }
    #erp-fast .tag::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--bone); }
    #erp-fast .tag b { font-size: 13px; font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--paper); }
    #erp-fast select { height: 30px; max-width: 210px; padding: 0 8px; border: 0; border-radius: 6px; background: var(--canvas); color: var(--paper);
      box-shadow: inset 0 0 0 1px var(--edge); font: inherit; font-size: 13px; cursor: pointer; }
    #erp-fast select:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    #erp-bulk-spk { ${TOKENS}
      position: fixed; right: 16px; bottom: 70px; z-index: 2147483000; width: min(420px, calc(100vw - 32px)); max-height: calc(100vh - 110px);
      display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 8px; background: var(--card); color: var(--body); overflow: auto;
      font: 400 14px/1.5 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-feature-settings: "cv11", "tnum";
      box-shadow: inset 0 0 0 1px var(--edge), 0 40px 32px rgba(0,0,0,.18), 0 22px 18px rgba(0,0,0,.2), 0 12px 10px rgba(0,0,0,.2), 0 2px 2px rgba(0,0,0,.2);
      animation: erp-fast-in .5s cubic-bezier(.1, 0, .1, 1) both; -webkit-font-smoothing: antialiased; }
    #erp-bulk-spk .hd { display: flex; justify-content: space-between; align-items: center; }
    #erp-bulk-spk .tag { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
    #erp-bulk-spk .tag::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--bone); }
    #erp-bulk-spk select { width: 100%; height: 32px; padding: 0 8px; border: 0; border-radius: 6px; background: var(--canvas); color: var(--paper);
      box-shadow: inset 0 0 0 1px var(--hair); font: 13px Inter, ui-sans-serif, system-ui, sans-serif; }
    #erp-bulk-spk select:focus { outline: 2px solid var(--blue); outline-offset: 1px; } #erp-bulk-spk select:disabled { opacity: .55; }
    #erp-bulk-spk .row > span { min-width: 56px; }
    #erp-bulk-spk textarea, #erp-bulk-spk input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 0; border-radius: 6px; background: var(--canvas);
      color: var(--paper); box-shadow: inset 0 0 0 1px var(--hair); font: 13px/1.5 "JetBrains Mono", ui-monospace, monospace; resize: vertical; }
    #erp-bulk-spk textarea:focus, #erp-bulk-spk input:focus { outline: 2px solid var(--blue); outline-offset: 1px; }
    #erp-bulk-spk textarea:disabled, #erp-bulk-spk input:disabled { opacity: .55; }
    #erp-bulk-spk .row { display: grid; grid-template-columns: auto 1fr; gap: 10px; align-items: center; font-size: 13px; color: var(--muted); }
    #erp-bulk-spk .hint { margin: 0; font-size: 12px; color: var(--muted); }
    #erp-bulk-spk .guide summary { cursor: pointer; font-size: 12px; color: var(--muted); }
    #erp-bulk-spk .guide summary:hover { color: var(--paper); }
    #erp-bulk-spk .guide .ex { max-height: 150px; overflow: auto; overscroll-behavior: contain; margin-top: 6px; padding: 8px 10px; border-radius: 6px;
      background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); display: grid; gap: 4px; }
    #erp-bulk-spk .guide b { font-size: 12px; font-weight: 500; color: var(--paper); } #erp-bulk-spk .guide b:not(:first-child) { margin-top: 6px; }
    #erp-bulk-spk .guide pre { margin: 0; font: 12px/1.5 "JetBrains Mono", ui-monospace, monospace; color: var(--body); white-space: pre-wrap; }
    #erp-bulk-spk .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; padding: 2px; border-radius: 8px; background: var(--canvas); }
    #erp-bulk-spk .seg button { height: 28px; box-shadow: none; color: var(--muted); } #erp-bulk-spk .seg button.on { background: var(--raised); color: var(--paper); }
    #erp-bulk-spk .man { display: grid; gap: 6px; }
    #erp-bulk-spk .mr { display: grid; grid-template-columns: minmax(0, 1fr) 64px 32px; gap: 6px; align-items: center; padding: 6px; border-radius: 8px; background: var(--canvas); }
    #erp-bulk-spk .mr select[aria-label="Type"] { grid-column: 1 / -1; } #erp-bulk-spk .mr select, #erp-bulk-spk .mr input { background: var(--raised); }
    #erp-bulk-spk .mr input.tf, #erp-bulk-spk .rt input.tf { text-align: left; } #erp-bulk-spk .rt input.tf { grid-column: 2; font-size: 13px; color: var(--paper); margin-top: 4px; height: 28px; padding: 0 8px; }
    #erp-bulk-spk .mr input { height: 32px; padding: 0 8px; text-align: right; font-variant-numeric: tabular-nums; }
    #erp-bulk-spk .mr .s { grid-column: 1 / -1; font-size: 12px; color: var(--muted); } #erp-bulk-spk .mr .bad { color: var(--red-ink); }
    #erp-bulk-spk button.add { justify-self: start; }
    #erp-bulk-spk .note { margin: 0; padding: 8px 10px; border-radius: 6px; font-size: 13px; color: var(--paper); box-shadow: inset 0 0 0 1px rgba(224,178,82,.4); background: rgba(224,178,82,.07); }
    #erp-bulk-spk .list { display: grid; gap: 2px; }
    #erp-bulk-spk .rt { display: grid; grid-template-columns: 28px 1fr; gap: 0 8px; padding: 6px 8px; border-radius: 6px; background: var(--canvas); }
    #erp-bulk-spk .rt .n { font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); padding-top: 1px; }
    #erp-bulk-spk .rt .t { color: var(--paper); font-size: 13px; font-weight: 500; overflow-wrap: anywhere; }
    #erp-bulk-spk .rt .s { grid-column: 2; font-size: 12px; color: var(--muted); }
    #erp-bulk-spk .rt select.s { margin-top: 4px; height: 28px; color: var(--paper); }
    #erp-bulk-spk .rt.ok .n, #erp-bulk-spk .rt.form .n { color: var(--green); } #erp-bulk-spk .rt.err .n, #erp-bulk-spk .rt.err .s { color: var(--red-ink); }
    #erp-bulk-spk .ft { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    #erp-bulk-spk .steps { flex-basis: 100%; margin: 0; padding-left: 18px; font-size: 13px; color: var(--body); }
    #erp-bulk-spk .steps li + li { margin-top: 4px; }
    #erp-bulk-spk button { height: 32px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--paper); box-shadow: inset 0 0 0 1px var(--edge);
      font: 500 13px/1 Inter, ui-sans-serif, system-ui, sans-serif; cursor: pointer; }
    #erp-bulk-spk button:hover { box-shadow: inset 0 0 0 1px #696a68; }
    #erp-bulk-spk button.primary { background: var(--bone); color: var(--canvas); box-shadow: none; }
    #erp-bulk-spk button:disabled { opacity: .4; cursor: default; }
    #erp-bulk-spk button.x { width: 32px; padding: 0; box-shadow: none; color: var(--muted); }
    #erp-bulk-spk button:focus-visible, #erp-bulk-spk .lnk:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    #erp-bulk-spk .lnk { color: var(--paper); font-size: 13px; }
    @media (prefers-reduced-motion: reduce) { #erp-bulk-spk { animation: none; } }
    #erp-review-hud { position: fixed; left: 50%; top: 12px; transform: translateX(-50%); z-index: 2147483001; pointer-events: none;
      width: max-content; max-width: calc(100vw - 32px); padding: 8px 14px; border-radius: 8px; background: var(--card); color: var(--body);
      font: 400 13px/1.5 Inter, ui-sans-serif, system-ui, sans-serif; font-feature-settings: "cv11", "tnum"; -webkit-font-smoothing: antialiased;
      box-shadow: inset 0 0 0 1px var(--edge), 0 12px 10px rgba(0,0,0,.25), 0 2px 2px rgba(0,0,0,.2); }
    #erp-review .pick { max-height: 300px; overflow: auto; overscroll-behavior: contain; }
    #erp-review .pick .rt { grid-template-columns: 20px 1fr; cursor: pointer; } #erp-review .pick input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: #e9e1dc; }
    #erp-review-hud b { color: var(--paper); font-weight: 500; } #erp-review-hud .k { color: var(--muted); font-size: 12px; }
    #erp-review-hud kbd { display: inline-block; min-width: 16px; padding: 0 4px; border-radius: 4px; background: var(--raised); color: var(--paper); font: 12px/18px "JetBrains Mono", ui-monospace, monospace; text-align: center; }
    #erp-review-hud .m { color: var(--amber); } #erp-review-hud .m:empty { display: none; }
    #erp-fast .of { padding-right: 8px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
    #erp-fast .seg { display: inline-flex; padding: 3px; gap: 2px; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); }
    #erp-fast button { height: 30px; min-width: 44px; padding: 0 12px; border: 0; border-radius: 6px; background: none; color: var(--muted);
      font-family: inherit; font-size: 13px; font-weight: 500; line-height: 1; font-variant-numeric: tabular-nums; cursor: pointer;
      transition: color .2s cubic-bezier(.22, 1, .36, 1), background .2s cubic-bezier(.22, 1, .36, 1), transform .1s; }
    #erp-fast button:hover { color: var(--paper); background: rgba(255,255,255,.03); }
    #erp-fast button:active { transform: scale(.96); }
    #erp-fast .tag::before { animation: erp-fast-dot 2.4s cubic-bezier(.1, 0, .1, 1) 1; }
    @keyframes erp-fast-dot { 30% { transform: scale(1.8); opacity: .5; } }
    #erp-fast button[aria-pressed="true"] { background: var(--raised); color: var(--paper); }
    #erp-fast .solo { box-shadow: inset 0 0 0 1px var(--edge); color: var(--paper); }
    #erp-fast .solo:hover { box-shadow: inset 0 0 0 1px #696a68; }
    #erp-fast button:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; }
    @media (max-width: 760px) { #erp-fast { left: 16px; right: 16px; justify-content: space-between; } #erp-fast button { height: 36px; } }
    @media (prefers-reduced-motion: reduce) { #erp-fast, #erp-fast .tag::before { animation: none; } #erp-fast button { transition: none; } }`;

  function draw() {
    if (!document.body) return void document.addEventListener("DOMContentLoaded", draw, { once: true });
    if (!document.getElementById("erp-fast-css")) {
      const s = document.createElement("style"); s.id = "erp-fast-css";
      // the review panel wears the Bulk SPK panel's rules
      s.textContent = css + (css.match(/[^{}]*#erp-bulk-spk[^{]*\{[^{}]*\}/g) || []).map((r) => r.replaceAll("#erp-bulk-spk", "#erp-review")).join("\n"); document.head.append(s);
    }
    let bar = document.getElementById("erp-fast");
    const onWO = location.pathname.startsWith("/work-orders"), onPlan = location.pathname.startsWith("/planning"), onAp = onApprovals();
    let cut = document.getElementById("erp-fast-rows");
    if (onAp && rowsShown() !== "all") {
      if (!cut) { cut = document.createElement("style"); cut.id = "erp-fast-rows"; document.head.append(cut); }
      cut.textContent = `main table tbody > tr:nth-child(n+${Number(rowsShown()) + 1}) { display: none; }`;
    } else cut?.remove();
    if (!onPlan) document.getElementById("erp-bulk-spk")?.remove();
    if (!onAp && (rv?.run || reviewOpen())) reviewStop(true);
    if (!onWO && !onPlan && !onAp) { bar?.remove(); return; }
    if (!bar) { bar = document.createElement("div"); bar.id = "erp-fast"; bar.setAttribute("role", "group"); document.body.append(bar); }
    bar.replaceChildren();
    // tag-with-dot label: a word, then the part that matters in paper white
    const label = (word, value) => { const s = document.createElement("span"); s.className = "tag"; s.append(word); if (value) { const b = document.createElement("b"); b.textContent = value; s.append(" ", b); } bar.append(s); };
    const button = (parent, t, on, run, cls) => { const b = document.createElement("button"); b.type = "button"; b.textContent = t; if (on !== null) b.setAttribute("aria-pressed", String(on)); if (cls) b.className = cls; b.onclick = run; parent.append(b); };

    if (onAp) {
      bar.setAttribute("aria-label", "Approval reports to show");
      const n = document.querySelectorAll("main table tbody > tr").length, want = rowsShown();
      label("Show first", "");
      const seg = document.createElement("span"); seg.className = "seg"; bar.append(seg);
      for (const v of ["50", "100", "all"]) button(seg, v === "all" ? "All" : v, want === v, () => { try { localStorage.setItem(ROWS, v); } catch {} draw(); });
      if (n) { const of = document.createElement("span"); of.className = "of"; of.textContent = `of ${n}`; bar.append(of); }
      button(bar, "Review queue", reviewOpen(), () => reviewToggle(), "solo");
      rowCount = n;
    } else if (onWO) {
      bar.setAttribute("aria-label", "Work orders to load");
      label("Show newest", ""); // the chosen amount is the pressed button beside it
      const seg = document.createElement("span"); seg.className = "seg"; bar.append(seg);
      for (const v of ["500", "1000", "all"]) button(seg, v === "all" ? "All" : v, limit() === v, () => { try { localStorage.setItem(KEY, v); } catch {} location.reload(); });
    } else {
      bar.setAttribute("aria-label", "Planning network assets");
      const mins = assetsAt ? Math.floor((Date.now() - assetsAt) / 60000) : null;
      label("Assets", mins === null ? "Loading" : mins < 1 ? "Fresh" : `${mins} min old`);
      button(bar, "Refresh", null, async () => { try { await caches.delete(CACHE); } catch {} location.reload(); }, "solo");
      button(bar, "Bulk SPK", bulkSpkOpen(), () => bulkSpkToggle(), "solo");
      if (areas?.length) {
        const pick = document.createElement("select"); pick.title = "District whose assets the DARI / KE lists show (reloads the page)";
        pick.setAttribute("aria-label", "District for asset lists");
        pick.append(new Option(`All districts · ${areaAll.toLocaleString("id-ID")}`, ""));
        for (const [k, n] of areas) pick.append(new Option(`${k} · ${n.toLocaleString("id-ID")}`, k, false, k.toLowerCase() === area().toLowerCase()));
        if (!areaKept) pick.value = "";
        pick.onchange = () => { try { localStorage.setItem(AREA, pick.value); } catch {} location.reload(); };
        bar.append(pick);
      }
    }
  }

  // ---------- Bulk SPK on Planning: routes and activation counts, per technician ----------
  // Two kinds of SPK come in messages. Route types (Tarik & Aktivasi FAT/FDT, Tarik Kabel, Perbaikan, Splicing) need
  // a DARI → KE pair: "FDT DAYU ke: * FAT DAYU 1 * FAT DAYU 2 …", one SPK per route, titled after where it goes. Plain
  // types (Aktivasi ODP/FAT, Aktivasi FDT…) are just a number: "Budi santoso 10 spk". One message can mix both, with a
  // heading saying the type and a technician's name above their routes. Paste it, pick project and date, press Create
  // twice: no form to fill. A route SPK is the same record Planning's manual form saves for a team (read off its code and checked against
  // SPKs made by hand on 11 Nov 2026: only the title and the KE asset differ between them): status Baru, the team, the
  // project, no tasks or equipment, progress 0/1, and the route under both target and cableRoute, with the cable length
  // set to the straight line rounded to 10 m as the form pre-fills it. Saved through Firestore's REST API with your own
  // sign-in, so the database's rules apply as for the page, and only as new documents. No WhatsApp or push notice is sent.
  const SPK_TPL = "erpFast.spkTitle", SPK_PICK = "erpFast.spkPick";
  const spkTpl = () => { try { return localStorage.getItem(SPK_TPL) || "PENARIKAN {dari} KE {ke}"; } catch { return "PENARIKAN {dari} KE {ke}"; } };
  const ROUTE_TYPES = ["Tarik & Aktivasi FAT", "Tarik & Aktivasi FDT", "Tarik Kabel Distribusi", "Tarik Kabel Backbone", "Perbaikan Kabel Backbone", "Splicing Fiber"];
  let spk = null; // { text, routes, phase: "input" | "creating" | "done", team, project, type, date, armed, note }
  const bulkSpkOpen = () => !!document.getElementById("erp-bulk-spk");
  const akey = (v) => String(v ?? "").toLowerCase().replace(/[\s\-_]+/g, ""); // "FAT-SDY8A" = "FAT SDY8A"; dots kept (1.1 ≠ 11)
  const ATYPE = { fdt: "FDT", fat: "FAT", odp: "ODP", odc: "ODC", olt: "OLT", joinbox: "Joinbox", jb: "Joinbox", tiang: "Tiang" };
  const typeOf = (name) => ATYPE[(/^\s*(fdt|fat|odp|odc|olt|joinbox|jb|tiang)\b/i.exec(name)?.[1] || "").toLowerCase()] || null;

  // every Tipe Pekerjaan in Planning's manual form (read off its list on 13 Nov 2026)
  const ALL_TYPES = ["Instalasi OLT", "Aktivasi FDT", "Aktivasi ODP/FAT", "Instalasi Tiang", "Instalasi Joinbox", "Tarik Kabel Backbone", "Tarik Kabel Distribusi",
    "Tarik & Aktivasi FAT", "Tarik & Aktivasi FDT", "Splicing Fiber", "Survey Lokasi", "Perbaikan Kabel Backbone", "Migrasi HTB ke FTTH",
    "Visit Pelanggan Isolir atau Dismantle", "Maintenance Jaringan Umum", "Audit Tiang Existing", "Pemasangan CCTV HiView", "Pengecekan Port ODP", "Lain-lain"];
  // types the form makes from picked customers or a camera's purpose: bulk leaves them to the form
  const FORM_ONLY = { "Migrasi HTB ke FTTH": "picks the customers to migrate", "Visit Pelanggan Isolir atau Dismantle": "picks the customers to visit",
    "Pemasangan CCTV HiView": "is 1 SPK per camera, with what the camera is for" };
  // what manual mode offers: the types a plain count makes
  const MANUAL_TYPES = ALL_TYPES.filter((t) => !ROUTE_TYPES.includes(t) && !FORM_ONLY[t]);
  // manual mode: rows of type, team and how many, made into the same count jobs a message gives
  const manualJobs = () => { spk.jobs = spk.rows.map((r) => ({ kind: "count", manual: true, head: "", who: "", type: r.type, team: r.team, n: Math.floor(+r.n) || 0 })); };
  // the type a heading names ("Tarik & aktivasi FAT", "Aktivasi FDT", "Cek port"…), or null when the line isn't a heading
  function headType(line) {
    const t = String(line).toLowerCase(), f = fold(line);
    const exact = ALL_TYPES.find((x) => fold(x) === f); if (exact) return exact;
    return /perbaikan/.test(t) ? "Perbaikan Kabel Backbone" : /splic/.test(t) ? "Splicing Fiber"
      : /tarik.*akti[vf]asi.*fdt/.test(t) ? "Tarik & Aktivasi FDT" : /tarik.*akti[vf]asi/.test(t) ? "Tarik & Aktivasi FAT"
      : /tarik.*backbone/.test(t) ? "Tarik Kabel Backbone" : /tarik.*distribusi/.test(t) ? "Tarik Kabel Distribusi"
      : /migrasi/.test(t) ? "Migrasi HTB ke FTTH" : /isolir|dismant/.test(t) ? "Visit Pelanggan Isolir atau Dismantle" : /cctv/.test(t) ? "Pemasangan CCTV HiView"
      : /(cek|pengecekan).*port/.test(t) ? "Pengecekan Port ODP" : /audit.*tiang/.test(t) ? "Audit Tiang Existing"
      : /akti[vf]asi.*fdt/.test(t) ? "Aktivasi FDT" : /akti[vf]asi/.test(t) ? "Aktivasi ODP/FAT"
      : /joinbox/.test(t) ? "Instalasi Joinbox" : /(instalasi|tanam|pasang).*tiang/.test(t) ? "Instalasi Tiang" : /instalasi.*olt/.test(t) ? "Instalasi OLT"
      : /^surve[iy]\b/.test(t) ? "Survey Lokasi" : /^(maintenance|pemeliharaan)\b/.test(t) ? "Maintenance Jaringan Umum" : /^lain/.test(t) ? "Lain-lain" : null;
  }
  // the message → jobs, in order. A heading sets the type for what follows; a plain line is a technician (or team) for
  // the routes under it; "Name 10 spk" is that many SPKs for that person; an asset line with "ke" after it (or a plain
  // one) is where cables start and the bullet lines under it are where they go; "FDT A ke FAT B" on one line also works.
  function parseJobs(text) {
    const lines = String(text).split(/\r?\n/).map((raw) => {
      const t = raw.trim(), bare = t.replace(/^(?:[*\-•·>]+|\d+[.)])\s*/, "").trim();
      return { bullet: bare !== t, line: bare };
    }).filter((x) => x.line);
    const jobs = []; let head = "", who = "", from = null;
    lines.forEach((x, i) => {
      let { line } = x;
      if (/^ke\s*:?$/i.test(line)) return;
      // under a tiang heading, "Sudimoro 5-24" is poles 5 to 24 there, one SPK each, named as the form names them
      const poles = headType(head) === "Instalasi Tiang" && /^(?:tanam\s+tiang\s+)?(?:wilayah\s+)?(.+?)\s+(?:no\.?\s*)?(\d+)\s*(?:-|–|s\.?\s*\/?\s*d\.?|sampai)\s*(\d+)$/i.exec(line);
      if (poles && +poles[3] >= +poles[2]) { from = null; jobs.push({ kind: "poles", who, head, area: poles[1].trim(), first: +poles[2], n: +poles[3] - +poles[2] + 1 }); return; }
      const cnt = /^(.+?)\s*[:=\-–]?\s*(\d+)\s*spk\b\.?$/i.exec(line);
      // under a heading, "Name 10" needs no "spk" ("Tim 2" alone stays a team name)
      const bare = head && /^(.+?)\s*[:=\-–]?\s*(\d+)\s*x?\.?$/i.exec(line);
      const n = cnt || (bare && !/^(?:tim|team|no\.?)$/i.test(bare[1].trim()) && !headType(bare[1]) ? bare : null);
      if (n && +n[2] > 0 && !typeOf(n[1])) { from = null; jobs.push({ kind: "count", who: n[1].trim(), head, n: +n[2] }); return; }
      const pair = line.split(/\s+(?:ke|->|→|=>)\s*:?\s+/i);
      if (pair.length === 2 && typeOf(pair[0]) && typeOf(pair[1])) { from = pair[0].trim(); jobs.push({ kind: "route", who, head, from, to: pair[1].trim() }); return; }
      const endsKe = /\s+ke\s*:?$/i.test(line); line = line.replace(/\s+ke\s*:?$/i, "").trim();
      if (typeOf(line)) {
        const nextKe = /^ke\s*:?$/i.test(lines[i + 1]?.line || "");
        if (endsKe || nextKe || !x.bullet || !from) from = line; else jobs.push({ kind: "route", who, head, from, to: line });
        return;
      }
      from = null;
      // "Penarikan" alone is a heading too: routes of the panel's route type
      if (headType(line) || /^(?:penarikan|tarik(?:an)?)\b/i.test(line)) { head = line; who = ""; } else who = line.replace(/[:,.]+$/, "").trim();
    });
    return jobs;
  }
  // a job's SPK type: the heading's, made to fit the job (an Aktivasi heading over routes means Tarik & Aktivasi), else
  // the panel's route type for routes and Aktivasi ODP/FAT for counts
  function jobType(j) {
    const h = headType(j.head);
    if (j.kind === "route") return ROUTE_TYPES.includes(h) ? h : h === "Aktivasi FDT" ? "Tarik & Aktivasi FDT" : h === "Aktivasi ODP/FAT" ? "Tarik & Aktivasi FAT" : spk.type;
    if (j.kind === "poles") return "Instalasi Tiang";
    return h || "Aktivasi ODP/FAT";
  }
  const countTitle = (j) => j.kind === "poles" ? `Tanam Tiang wilayah ${j.area} no ${j.first}${j.n > 1 ? `–${j.first + j.n - 1}` : ""}`
    : j.type === "Pengecekan Port ODP" ? "Pengecekan Port ODP" : (j.head || (j.type === "Aktivasi ODP/FAT" ? "Aktivasi FAT" : j.type)).replace(/\s+/g, " ").trim().toUpperCase();
  // why a count can't be made here, if it can't (the form's own limits)
  const countBad = (j) => ROUTE_TYPES.includes(j.type) ? `${j.type} needs a DARI → KE route, not a count`
    : FORM_ONLY[j.type] ? `${j.type} ${FORM_ONLY[j.type]}: use the form` : j.kind === "poles" && j.n > 200 ? "200 poles at most in one go"
    : j.type === "Pengecekan Port ODP" && j.n > 100 ? "100 Pengecekan Port ODP at most in one go" : j.n > 100 ? "100 SPKs at most per line" : "";

  // a typed name → the teams of the employees it fits: each typed word starts a word of the name, or sounds close to one
  // (SETIYAWAN = SETIAWAN); several fits are narrowed to teams named after the project's area, then to technicians
  function teamsFor(who, emps, teams, projectName) {
    const typed = fold(who).split(" ").filter(Boolean);
    const spelt = (x, w) => x === w || (w.length >= 3 && x.startsWith(w)), close = (x, w) => sound(x) === sound(w) || (w.length >= 5 && near(sound(w), sound(x), w.length >= 8 ? 2 : 1));
    const fits = (name, how) => { const words = fold(name).split(" "); return typed.every((w) => words.some((x) => how(x, w))); };
    // "Tim Ngadirojo 2" names a team, not a person
    const named = teams.filter((t) => fits(t.namaTim || "", spelt)).map((t) => ({ team: t.id, teamName: t.namaTim || t.id, emp: "", role: "" }));
    if (/^tim\b/i.test(who) || named.length === 1 && typed.length > 1) return named;
    const live = emps.filter((e) => !/non ?aktif|keluar|resign/i.test(e.status || ""));
    // a name spelt as typed beats one that only sounds close (HARIYANTO, not HERIYANTO)
    const exact = live.filter((e) => fits(e.name, spelt)), people = exact.length ? exact : live.filter((e) => fits(e.name, (x, w) => spelt(x, w) || close(x, w)));
    const hits = [];
    for (const e of people) for (const t of teams) if ((t.anggotaIds || []).includes(e.id) || t.leaderId === e.id) hits.push({ team: t.id, teamName: t.namaTim || t.id, emp: e.name, role: e.role || "" });
    if (hits.length < 2) return hits;
    const area = new Set(fold(projectName).split(" ").filter((w) => w.length >= 4));
    const local = hits.filter((h) => fold(h.teamName).split(" ").some((w) => area.has(w)));
    const pool = local.length ? local : hits, tech = pool.filter((h) => /teknisi/i.test(h.role));
    return tech.length ? tech : pool;
  }

  // Planning's own asset list (kept by the cache above), every district
  async function assetIndex() {
    const box = await caches.open(CACHE);
    for (const req of await box.keys()) {
      if (!/networkAssets/.test(req.url) || !/OLT.*FAT|FAT.*OLT/.test(decodeURIComponent(req.url))) continue; // the endpoint list, not the OLT-only one
      const j = await (await box.match(req)).json(), idx = new Map();
      for (const a of j.data || []) for (const k of new Set([akey(a.kodeAset), akey(`${a.tipeAset} ${a.kodeAset}`)])) { if (!idx.has(k)) idx.set(k, []); idx.get(k).push(a); }
      return idx;
    }
    return null;
  }
  // "FAT X -8.2337, 111.3114" (as Google Maps copies a point, brackets allowed): where the asset stands, like the form's
  // Titik Koordinat. A Calon Aset gets it, and so does an existing one with no location saved; the cable length follows.
  function splitCoord(name) {
    const m = /\s*[(@]?\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*\)?\s*$/.exec(name);
    return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? { name: name.slice(0, m.index).trim(), lat: +m[1], lng: +m[2] } : { name, lat: null, lng: null };
  }
  function placeAsset(idx, typed) {
    const { name, lat, lng } = splitCoord(typed);
    const hits = [...new Map((idx?.get(akey(name)) || []).map((a) => [a.id, a])).values()], want = typeOf(name); // the list repeats some rows
    const same = hits.filter((a) => !want || String(a.tipeAset).toLowerCase() === want.toLowerCase());
    const list = same.length ? same : hits;
    if (list.length === 1) { const a = list[0], p = a.lokasiKoordinat;
      return { ok: true, id: a.id, code: a.kodeAset, type: a.tipeAset, desa: a.desa || null, planned: false, lat: p?.latitude ?? a.lat ?? lat, lng: p?.longitude ?? a.lng ?? lng }; }
    if (list.length > 1) return { ok: false, why: `${list.length} assets are called ${name}` };
    if (!want) return { ok: false, why: `${name}: type unclear (start with FDT, FAT, ODP…)` };
    return { ok: true, id: null, code: name.trim().replace(/\s+/g, " "), type: want, desa: null, planned: true, lat, lng }; // not in Network Assets yet: a Calon Aset, as the form does it
  }
  const title = (r) => spkTpl().replace(/\{dari\}/g, r.a?.code || r.from).replace(/\{ke\}/g, r.b?.code || r.to).replace(/\s+/g, " ").trim();
  const metres = (a, b) => {
    if ([a.lat, a.lng, b.lat, b.lng].some((v) => v == null)) return null;
    const R = 6371000, rad = Math.PI / 180, dLa = (b.lat - a.lat) * rad, dLo = (b.lng - a.lng) * rad;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLo / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(h)));
  };

  // A Google My Maps link (shared with "anyone with the link") pasted in the box: its points are read (Google gives any
  // site the map as KML) and written into the box as routes, each FAT/ODP from its FDT with both locations, to check
  // before creating. A FAT goes to the FDT its number names (FAT DAYU 1.4 → FDT DAYU 1); with no such FDT, or with
  // "nearest" picked, to the closest FDT. Lines and areas on the map are left out.
  const MAPLINK = /https?:\/\/(?:www\.)?google\.[a-z.]+\/maps\/d\/\S*?[?&]mid=([\w-]+)\S*/;
  async function mapPoints(mid) {
    const r = await realFetch(`https://www.google.com/maps/d/kml?mid=${encodeURIComponent(mid)}&forcekml=1`).catch(() => null);
    if (!r?.ok) throw new Error(`Google didn't give the map${r ? ` (HTTP ${r.status})` : ""}: is it shared with anyone with the link?`);
    const doc = new DOMParser().parseFromString(await r.text(), "text/xml"), tag = (e, t) => e.getElementsByTagName(t)[0];
    return [...doc.getElementsByTagName("Placemark")].map((p) => {
      const c = tag(tag(p, "Point") || p, "coordinates")?.textContent.trim().split(","); if (!tag(p, "Point") || !c) return null;
      return { name: (tag(p, "name")?.textContent || "").trim().replace(/\.\s+(?=\d)/g, ".").replace(/\s+/g, " "), lng: +c[0], lat: +c[1] }; // "FAT X 1. 2" → "FAT X 1.2"
    }).filter((p) => p && typeOf(p.name));
  }
  function mapRoutes(pts, nearest) {
    const fdts = pts.filter((p) => typeOf(p.name) === "FDT"), ends = pts.filter((p) => ["FAT", "ODP"].includes(typeOf(p.name)));
    if (!fdts.length || !ends.length) throw new Error(`the map has ${fdts.length} FDT and ${ends.length} FAT/ODP points: it needs both`);
    const by = new Map(), notes = [], count = new Map();
    for (const p of ends) {
      count.set(p.name, (count.get(p.name) || 0) + 1);
      const m = /^(?:FAT|ODP)\s+(.+?)\s+(\d+)\.\d+$/i.exec(p.name), named = m && fdts.find((f) => akey(f.name) === akey(`FDT ${m[1]} ${m[2]}`));
      const close = fdts.reduce((a, f) => metres(f, p) < metres(a, p) ? f : a), f = !nearest && named ? named : close;
      if (!nearest && !named) notes.push(`${p.name} has no FDT by its number: from the nearest, ${close.name}`);
      (by.get(f) || by.set(f, []).get(f)).push(p);
    }
    for (const [n, k] of count) if (k > 1) notes.push(`${n} is on the map ${k} times: rename one in the box`);
    const at = (p) => `${p.name} ${p.lat}, ${p.lng}`, order = (a, b) => a.name.localeCompare(b.name, "id", { numeric: true });
    const text = [...by].sort((a, b) => order(a[0], b[0])).map(([f, list]) => [`${at(f)} ke:`, ...list.sort(order).map((p) => `* ${at(p)}`)].join("\n")).join("\n\n");
    return { text, notes, n: ends.length, fdts: fdts.length };
  }
  // the routes written in place of the link (or of the last ones written, when the pairing changes)
  async function fromMap(ta) {
    const link = MAPLINK.exec(ta.value); if (!link && !spk.map) return;
    if (link) { spk.text = ta.value; spk.map = { note: "Reading the map…" }; spkDraw();
      try { spk.map = { pts: await mapPoints(link[1]), text: link[0] }; } catch (e) { spk.map = { note: `Couldn't read the map: ${e.message}` }; return; } }
    if (!spk.map.pts) return;
    try { const m = mapRoutes(spk.map.pts, spk.mapNearest);
      if (!ta.value.includes(spk.map.text)) { spk.map = null; return; } // the routes were edited away: done with the map
      ta.value = ta.value.replace(spk.map.text, m.text); spk.text = ta.value; spk.map.text = m.text;
      spk.map.note = `${m.n} routes from ${m.fdts} FDTs on the map${m.notes.length ? `. ${m.notes.join(". ")}.` : "."}`;
    } catch (e) { spk.map = { note: `Couldn't use the map: ${e.message}` }; }
  }

  async function fsToken() {
    try {
      const db = await new Promise((ok, no) => { const q = indexedDB.open("firebaseLocalStorageDb"); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => ok(q.result); q.onerror = no; });
      const all = await new Promise((ok, no) => { const q = db.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAll(); q.onsuccess = () => ok(q.result); q.onerror = no; });
      db.close();
      const t = all.map((x) => x.value?.stsTokenManager).find((m) => m?.accessToken && m.expirationTime > Date.now() + 60000);
      if (t) return `Bearer ${t.accessToken}`;
    } catch {}
    return lastAuth;
  }
  const FS = "https://firestore.googleapis.com/v1/";
  async function fsCall(path, body) {
    const auth = await fsToken(); if (!auth) throw new Error("Not signed in");
    const r = await realFetch(FS + path, body ? { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { authorization: auth } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
    return j;
  }

  // the database path, read off the page's own Firestore traffic (so no project name lives in this script)
  function fsDb() {
    for (const e of performance.getEntriesByType("resource")) {
      const m = /database=(projects%2F[^&]+%2Fdatabases%2F[^&]+)/.exec(e.name); if (m) return decodeURIComponent(m[1]);
    }
    return null;
  }
  const fromFs = (v) => v == null ? null : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue
    : "booleanValue" in v ? v.booleanValue : "arrayValue" in v ? (v.arrayValue.values || []).map(fromFs) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)])) : null;
  async function fsList(db, collection, where) {
    const q = { from: [{ collectionId: collection }], limit: 500 };
    if (where) q.where = where;
    const rows = await fsCall(`${db}/documents:runQuery`, { structuredQuery: q });
    return rows.filter((r) => r.document).map((r) => ({ id: r.document.name.split("/").pop(), ...fromFs({ mapValue: { fields: r.document.fields } }) }));
  }
  // the same lists the form offers: teams, and projects that are planned or running
  async function spkLists() {
    const db = fsDb(); if (!db) throw new Error("Let Planning finish loading first");
    const [teams, projects] = await Promise.all([fsList(db, "technicianTeams"),
      fsList(db, "projects", { fieldFilter: { field: { fieldPath: "status" }, op: "IN", value: { arrayValue: { values: [{ stringValue: "Direncakan" }, { stringValue: "Berjalan" }] } } } })]);
    const byName = (a, b) => String(a.namaTim ?? a.name ?? "").localeCompare(String(b.namaTim ?? b.name ?? ""), "id");
    // employees come from the ERP's read copy (the database doesn't list them to a browser)
    const emps = await realFetch("/api/pg-read/employees?fields=name,role,status&limit=5000", { headers: { authorization: await fsToken() } }).then((r) => r.json()).then((j) => j.data || []).catch(() => []);
    return { db, teams: teams.sort(byName), projects: projects.sort(byName), emps };
  }
  const S = (v) => v == null ? { nullValue: null } : { stringValue: String(v) }, I = (n) => n == null ? { nullValue: null } : { integerValue: String(Math.round(n)) };
  const D = (n) => n == null ? { nullValue: null } : { doubleValue: n }, B = (b) => ({ booleanValue: !!b });
  function spkDoc(db, r) {
    const line = metres(r.a, r.b), route = { odpAkhirCore: I(1), coreCount: I(null), notes: S(null), straightLineMeters: I(line), cableLengthMeters: I(line == null ? null : Math.round(line / 10) * 10) };
    for (const [side, x] of [["from", r.a], ["to", r.b]]) Object.assign(route, { [`${side}AssetId`]: S(x.id), [`${side}AssetCode`]: S(x.code), [`${side}AssetType`]: S(x.type),
      [`${side}AssetDesa`]: S(x.desa), [`${side}AssetPlanned`]: B(x.planned), [`${side}AssetLat`]: D(x.lat), [`${side}AssetLng`]: D(x.lng) });
    // today: now (the form's default date); another day: that day's local midnight (what the form's calendar gives)
    const [y, m, d] = spk.date.split("-").map(Number), day = new Date(y, m - 1, d), now = new Date();
    const when = day.toDateString() === now.toDateString() ? now : day;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[n % 62]).join("");
    return { id, write: {
      update: { name: `${db}/documents/workOrders/${id}`, fields: {
        name: S(title(r)), status: S("Baru"), workOrderType: S(r.type), scheduledDate: { timestampValue: when.toISOString() },
        assignedTeamId: S(r.team), assignmentType: S("team"), assignedEmployeeIds: { arrayValue: {} }, assignedEmployeeNames: { arrayValue: {} },
        tasks: { arrayValue: {} }, installationTasks: { arrayValue: {} }, progress: { mapValue: { fields: { total: I(1), completed: I(0) } } },
        target: { mapValue: { fields: { type: S("cable-route"), ...route } } }, cableRoute: { mapValue: { fields: route } }, ...projField() } },
      updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }, { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      currentDocument: { exists: false } } };
  }
  // the same record the manual form saves for a team with no route: target manual, no tasks, progress 0/1
  // the project, or the form's «Bukan proyek»
  const projField = () => spk.project === "-" ? { projectId: { nullValue: null }, bukanProyek: B(true) } : { projectId: S(spk.project) };
  function countDoc(db, p, k = 0) {
    const [y, m, d] = spk.date.split("-").map(Number), day = new Date(y, m - 1, d), now = new Date();
    const when = day.toDateString() === now.toDateString() ? now : day;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[n % 62]).join("");
    const team = spk.lists.teams.find((t) => t.id === p.team);
    return { update: { name: `${db}/documents/workOrders/${id}`, fields: {
        name: S(p.kind === "poles" ? `Tanam Tiang wilayah ${p.area} no ${p.first + k}` : p.type === "Pengecekan Port ODP" ? (p.n > 1 ? `Pengecekan Port ODP (${k + 1}/${p.n})` : "Pengecekan Port ODP") : p.title),
        status: S("Baru"), workOrderType: S(p.type), scheduledDate: { timestampValue: when.toISOString() },
        assignedTeamId: S(p.team), assignmentType: S("team"), assignedEmployeeIds: { arrayValue: {} }, assignedEmployeeNames: { arrayValue: {} },
        tasks: { arrayValue: {} }, installationTasks: { arrayValue: {} }, progress: { mapValue: { fields: { total: I(1), completed: I(0) } } },
        // Pengecekan Port ODP: the technician picks each ODP when reporting, so the SPK only says which one of how many it is
        target: { mapValue: { fields: p.type === "Pengecekan Port ODP" ? { type: S("cek-port-odp"), urutan: I(k + 1), dari: I(p.n) } : { type: S("manual") } } }, ...projField(), ...(team && !(team.anggotaIds || []).length ? { teamEmptyAtCreate: B(true) } : {}) } },
      updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }, { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
      currentDocument: { exists: false } };
  }
  // a count job's SPKs go in one commit (all of them are made, or none); a route is one SPK
  async function spkCreate() {
    spk.phase = "creating"; spk.stop = false; spk.note = ""; spkDraw();
    const db = spk.lists.db;
    for (const j of spk.jobs) {
      if (spk.stop) break;
      if (j.state === "ok") continue;
      j.state = "busy"; j.why = ""; spkDraw();
      try { await fsCall(`${db}/documents:commit`, { writes: j.kind === "route" ? [spkDoc(db, j).write] : Array.from({ length: j.n }, (_, k) => countDoc(db, j, k)) }); j.state = "ok"; }
      catch (e) { j.state = "err"; j.why = e.message; }
      spkDraw();
    }
    // Daftar SPK reads a copy of the SPKs that the ERP refreshes when its own pages call this sync (Misi, SPK
    // monitor); without it new SPKs stay out of the list until someone opens one of those
    if (spk.jobs.some((j) => j.state === "ok")) {
      spk.note = "Adding them to Daftar SPK…"; spkDraw();
      try {
        const auth = await fsToken(), res = await realFetch("/api/spk/mirror", { method: "POST", headers: auth ? { authorization: auth } : {} });
        const j = await res.json().catch(() => null);
        spk.note = res.ok && j?.ok !== false ? "" : "They're saved, but didn't reach Daftar SPK yet: opening Technical → Misi adds them.";
      } catch { spk.note = "They're saved, but didn't reach Daftar SPK yet: opening Technical → Misi adds them."; }
    }
    spk.phase = "done"; spkDraw();
  }

  function bulkSpkToggle() {
    if (bulkSpkOpen()) { document.getElementById("erp-bulk-spk").remove(); draw(); dispatchEvent(new Event("erp-fast-panel")); return; }
    if (!spk) {
      let pick = {}; try { pick = JSON.parse(localStorage.getItem(SPK_PICK) || "{}"); } catch {}
      const t = new Date(); spk = { text: "", jobs: [], picks: {}, phase: "input", team: pick.team || "", project: pick.project || "", type: pick.type || ROUTE_TYPES[0], mode: pick.mode || "paste", rows: [{ type: "Aktivasi ODP/FAT", team: "", n: 10 }],
        date: new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10) };
    }
    const p = document.createElement("div"); p.id = "erp-bulk-spk"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Bulk SPK");
    document.body.append(p); spkDraw(); draw(); dispatchEvent(new Event("erp-fast-panel"));
    p.querySelector("textarea")?.focus();
    if (spk.mode === "manual") { manualJobs(); jobsResolve(); spkDraw(); }
    if (!spk.lists) spkLists().then((l) => { spk.lists = l; jobsResolve(); spkDraw(); }, (e) => { spk.note = `Couldn't read teams and projects: ${e.message}`; spkDraw(); });
  }
  const remember = () => { try { localStorage.setItem(SPK_PICK, JSON.stringify({ team: spk.team, project: spk.project, type: spk.type, mode: spk.mode })); } catch {} };
  // a panel redrawn from scratch keeps where it (and its scrolling boxes) were scrolled to
  function keepScroll(id, boxes, drawNow) {
    const p = document.getElementById(id); if (!p) return drawNow();
    const at = [p.scrollTop, ...boxes.map((b) => p.querySelector(b)?.scrollTop || 0)];
    drawNow();
    p.scrollTop = at[0]; boxes.forEach((b, i) => { const e = p.querySelector(b); if (e) e.scrollTop = at[i + 1]; });
  }
  const spkDraw = () => keepScroll("erp-bulk-spk", [".list", ".ex"], spkDrawNow);
  function spkDrawNow() {
    const p = document.getElementById("erp-bulk-spk"); if (!p || !spk) return;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const btn = (t, run, cls = "") => { const b = mk("button", cls, t); b.type = "button"; b.onclick = run; return b; };
    const field = (label, control) => { const l = mk("label", "row"); l.append(mk("span", null, label), control); p.append(l); return control; };
    const sel = (opts, value, on) => { const s = mk("select"); for (const [v, t] of opts) s.append(new Option(t, v, false, v === value)); s.value = value; s.onchange = () => on(s.value); return s; };
    const again = () => { spk.armed = false; jobsResolve(); spkDraw(); };
    // a team picker you can type in: pick from the list as you type, or type any words of the name (any order) and
    // press Enter; a text that fits no single team goes back to what was there
    const teamFind = (value, on, ph) => {
      const teams = spk.lists?.teams || [], name = (t) => t.namaTim || t.id;
      let dl = document.getElementById("erp-team-list");
      if (!dl) { dl = document.createElement("datalist"); dl.id = "erp-team-list"; document.body.append(dl); }
      if (dl.childElementCount !== teams.length) dl.replaceChildren(...teams.map((t) => new Option(name(t))));
      const i = mk("input", "tf"); i.setAttribute("list", dl.id); i.autocomplete = "off"; i.placeholder = teams.length ? ph : "Loading…";
      const was = value ? name(teams.find((t) => t.id === value) || { id: value }) : ""; i.value = was;
      i.onfocus = () => i.select();
      i.oninput = () => { const t = teams.find((t) => name(t) === i.value); if (t) on(t.id); }; // picked from the list
      i.onchange = () => {
        if (!i.value.trim()) return on("");
        const w = fold(i.value).split(" "), exact = teams.find((t) => fold(name(t)) === fold(i.value));
        const hits = exact ? [exact] : teams.filter((t) => { const f = ` ${fold(name(t))} `; return w.every((x) => f.includes(x)); });
        if (hits.length === 1) return on(hits[0].id);
        i.value = was; i.title = hits.length ? `${hits.length} teams fit: type more of the name` : "No team has that name";
      };
      return i;
    };
    p.replaceChildren();
    const head = mk("div", "hd"); head.append(mk("span", "tag", "Bulk SPK"), btn("✕", bulkSpkToggle, "x")); head.lastChild.setAttribute("aria-label", "Close"); p.append(head);
    const editing = spk.phase === "input", manual = spk.mode === "manual";
    // paste a message, or fill rows of type / team / how many by hand
    const modes = mk("div", "seg"); modes.setAttribute("role", "group"); modes.setAttribute("aria-label", "How to enter SPKs");
    for (const [m, t] of [["paste", "Paste message"], ["manual", "Manual"]]) {
      const b = btn(t, async () => { if (spk.mode === m) return; spk.mode = m; spk.armed = false; remember(); if (m === "manual") { manualJobs(); jobsResolve(); } else await spkPlan(); spkDraw(); }, spk.mode === m ? "on" : "");
      b.setAttribute("aria-pressed", String(spk.mode === m)); b.disabled = !editing; modes.append(b);
    }
    p.append(modes);
    if (manual) {
      const box = mk("div", "man"), L0 = spk.lists;
      spk.rows.forEach((r, i) => {
        const row = mk("div", "mr"), j = spk.jobs[i];
        const ty = sel(MANUAL_TYPES.map((t) => [t, t]), r.type, (v) => { r.type = v; manualJobs(); again(); }); ty.setAttribute("aria-label", "Type");
        const tm = teamFind(r.team, (v) => { r.team = v; manualJobs(); again(); }, "Type a team…"); tm.setAttribute("aria-label", "Team");
        const n = mk("input"); n.inputMode = "numeric"; n.value = r.n; n.dataset.f = `n${i}`; n.setAttribute("aria-label", "How many SPKs");
        n.oninput = () => { r.n = n.value.replace(/\D/g, ""); const at = n.selectionStart; manualJobs(); again(); const n2 = document.querySelector(`#erp-bulk-spk [data-f="n${i}"]`); n2?.focus(); n2?.setSelectionRange(at, at); };
        const x = btn("✕", () => { spk.rows.splice(i, 1); manualJobs(); again(); }, "x"); x.setAttribute("aria-label", "Remove row");
        for (const c of [ty, tm, n, x]) c.disabled = !editing;
        row.append(ty, tm, n, x);
        if (j?.bad) row.append(mk("span", "s bad", j.bad));
        else if (j && r.team) { const t = L0?.teams.find((t) => t.id === r.team); if (t && !(t.anggotaIds || []).length) row.append(mk("span", "s", `${t.namaTim} has no members on file`)); }
        box.append(row);
      });
      const add = btn("+ Add row", () => { const last = spk.rows.at(-1); spk.rows.push({ type: last?.type || "Aktivasi ODP/FAT", team: "", n: last?.n || 10 }); manualJobs(); again(); }, "add");
      add.disabled = !editing; box.append(add); p.append(box);
    }
    const ta = mk("textarea"); ta.rows = 7; ta.value = spk.text; ta.disabled = !editing;
    ta.placeholder = "Paste the message…";
    ta.oninput = async () => {
      if (MAPLINK.test(ta.value)) await fromMap(ta);
      spk.text = ta.value; spk.armed = false; await spkPlan();
      const at = ta.selectionStart; spkDraw(); // redraw, then put the caret back where it was
      const t2 = document.querySelector("#erp-bulk-spk textarea"); t2?.focus(); t2?.setSelectionRange(at, at);
    };
    if (!manual) p.append(ta);
    if (!manual && spk.map?.note) {
      p.append(mk("p", "hint", spk.map.note));
      if (spk.map.pts) { // which FDT a FAT comes from
        const sel = mk("select"); sel.disabled = !editing;
        for (const [v, t] of [["", "FAT from the FDT its number names (1.4 → FDT 1)"], ["n", "FAT from the nearest FDT"]]) { const o = mk("option", null, t); o.value = v; o.selected = !!spk.mapNearest === !!v; sel.append(o); }
        sel.onchange = async () => { spk.mapNearest = !!sel.value; const t = document.querySelector("#erp-bulk-spk textarea"); await fromMap(t); spk.armed = false; await spkPlan(); spkDraw(); };
        p.append(sel);
      }
    }
    // how to write each kind, in its own scrolling box (open while the box above is empty)
    const guide = mk("details", "guide"); guide.open = spk.guide ?? !spk.text.trim();
    const sum = mk("summary", null, "How to write it"); sum.onclick = () => { spk.guide = !guide.open; }; // opened or closed by hand stays so
    guide.append(sum);
    const ex = mk("div", "ex");
    for (const [h, body] of [
      ["Routes: one SPK per DARI → KE", "Tarik & aktivasi FAT\nBudi santoso\nFDT DAYU ke :\n* FAT DAYU 1\n* FAT DAYU 2"],
      ["Or paste a Google My Maps link (shared with anyone with the link): its FDT and FAT points become the routes", "Tarik kabel distribusi\nBudi santoso\nhttps://www.google.com/maps/d/edit?mid=…"],
      ["New assets with their location (Google Maps' lat, lng)", "FDT DAYU -8.2336, 111.3114 ke:\n* FAT DAYU 1 -8.2337, 111.3114"],
      ["A number of SPKs per technician", "Aktivasi FAT\nAgus setiawan 10\nJoko susilo 15 spk"],
      ["Pengecekan Port ODP (1/n…)", "Cek port\nAgus setiawan 10 spk"],
      ["One SPK per pole", "Instalasi tiang\nJoko susilo\nSudimoro 5-24"],
      ["Other types", "Survey lokasi · Maintenance · Audit tiang · Instalasi OLT · Instalasi joinbox · Lain-lain, each with \u201cname 10 spk\u201d lines. Migrasi HTB, Visit isolir and CCTV stay in the form."]]) {
      ex.append(mk("b", null, h), mk("pre", null, body));
    }
    guide.append(ex); if (!manual) p.append(guide);
    const L = spk.lists, J = spk.jobs || [], routes = J.filter((j) => j.kind === "route");
    // the panel's team only serves routes with no technician above them; its type only routes with no type heading
    const viaPanel = routes.some((j) => j.viaPanel), plainType = routes.some((j) => !ROUTE_TYPES.includes(headType(j.head)) && !/akti[vf]asi/i.test(j.head));
    const ctl = [];
    if (viaPanel) ctl.push(field("Team", teamFind(spk.team, (v) => { spk.team = v; remember(); again(); }, "Type a team…")));
    ctl.push(field("Project", sel([["", L ? "Choose a project…" : "Loading…"], ["-", "Bukan proyek (outside any project)"], ...(L?.projects || []).map((t) => [t.id, t.name || t.id])], spk.project, (v) => { spk.project = v; remember(); again(); })));
    if (plainType) ctl.push(field("Route type", sel(ROUTE_TYPES.map((t) => [t, t]), spk.type, (v) => { spk.type = v; remember(); again(); })));
    const dateIn = mk("input"); dateIn.type = "date"; dateIn.value = spk.date; dateIn.onchange = () => { spk.date = dateIn.value; spk.armed = false; }; ctl.push(field("Date", dateIn));
    if (routes.length) {
      const ti = mk("input"); ti.value = spkTpl(); ti.oninput = () => { try { localStorage.setItem(SPK_TPL, ti.value); } catch {} spk.armed = false; jobsResolve(); listDraw(); }; ctl.push(field("Route title", ti));
      p.append(mk("p", "hint", "{dari} and {ke} become the asset names."));
    }
    for (const c of ctl) c.disabled = !editing;
    const team = L?.teams.find((t) => t.id === spk.team);
    if (viaPanel && team && !(team.anggotaIds || []).length) p.append(mk("p", "note", `${team.namaTim} has no members on file: its SPKs won't reach anyone's dashboard.`));
    const proj = L?.projects.find((t) => t.id === spk.project);
    if (proj && /internet rakyat/i.test(`${proj.name} ${proj.program || ""}`)) p.append(mk("p", "note", "This looks like an Internet Rakyat project: those SPKs are normally issued from Pemecah SPK per desa."));
    const list = mk("div", "list"); p.append(list);
    function listDraw() {
      list.replaceChildren();
      if (!J.length) { if (spk.text.trim()) list.append(mk("p", "hint", "No routes, \u201cname 10\u201d or pole-range lines found in this text yet. Is there a type heading (\u201cAktivasi FAT\u201d) above the names? Or use Manual.")); return; }
      J.forEach((j, i) => {
        const row = mk("div", `rt ${j.state || ""}`), tn = L?.teams.find((t) => t.id === j.team)?.namaTim || "";
        row.append(mk("span", "n", { ok: "✓", err: "✕", busy: "…" }[j.state] ?? String(i + 1)), mk("span", "t", j.kind === "route" ? title(j) : j.kind === "poles" ? `${j.title} (${j.n})` : `${j.title} × ${j.n}`));
        const bits = [j.type, j.emp && j.emp !== tn ? j.emp : ""];
        if (j.bad) bits.push(j.bad);
        const side = (x) => x?.ok === false ? x.why : x?.planned ? `${x.code}: new (Calon Aset${x.lat == null ? ", no location" : ""})` : "";
        if (j.kind === "route") { const m = metres(j.a || {}, j.b || {}); bits.push(side(j.a), side(j.b), m == null ? "" : `${m} m`); }
        if (j.why) bits.push(j.why);
        if (L && editing && j.who && (!j.opts.length && j.kind !== "route" || j.opts.length > 1 || spk.picks[j.who])) {
          // nobody or several fit: pick the team here, once per name (every team when the name wasn't found)
          // a few fits: a short list; nobody found: search every team
          const s = j.opts.length ? sel([["", `${j.opts.length} teams fit ${j.who}: choose one…`], ...j.opts.map((o) => [o.team, o.emp ? `${o.teamName} (${o.emp})` : o.teamName])], j.team, (v) => { spk.picks[j.who] = v; again(); })
            : teamFind(j.team, (v) => { spk.picks[j.who] = v; again(); }, `No technician called ${j.who}: type a team…`);
          s.classList.add("s"); s.setAttribute("aria-label", `Team for ${j.who}`); row.append(s);
        } else bits.splice(1, 0, tn || (L ? "" : "Loading teams…"));
        const sub = bits.filter(Boolean).join(" · ");
        if (sub) row.append(mk("span", "s", sub));
        list.append(row);
      });
    }
    if (!manual || !editing) listDraw();
    if (spk.note) p.append(mk("p", "note", spk.note));
    const foot = mk("div", "ft"), many = (j) => j.kind === "route" ? 1 : j.n, total = J.reduce((n, j) => n + many(j), 0);
    if (editing) {
      const assets = routes.some((j) => j.a?.ok === false || j.b?.ok === false), bad = J.find((j) => j.bad), noTeam = J.find((j) => !j.team);
      const missing = !J.length ? (manual ? "Add a row" : "Paste a message") : !L ? "Loading teams…" : assets ? "Fix the names marked above" : bad ? "Fix the line marked above"
        : noTeam ? (noTeam.manual ? "Choose a team on each row" : noTeam.viaPanel ? "Choose a team" : `Choose a team for ${noTeam.who}`) : !spk.project ? "Choose a project"
        : spk.project === "-" && J.some((j) => j.type === "Audit Tiang Existing") ? "Audit Tiang Existing needs a project" : !spk.date ? "Choose a date" : routes.length && !spk.idx ? "Assets still loading" : "";
      const teams = new Set(J.map((j) => j.team)).size;
      const go = btn(missing || (spk.armed ? `Press again: create ${total} SPK${total > 1 ? "s" : ""} for ${teams} team${teams > 1 ? "s" : ""}` : `Create ${total} SPK${total > 1 ? "s" : ""}`), () => {
        if (!spk.armed) { spk.armed = true; spkDraw(); setTimeout(() => { if (spk.armed && spk.phase === "input") { spk.armed = false; spkDraw(); } }, 6000); return; }
        spk.armed = false; spkCreate();
      }, "primary");
      go.disabled = !!missing; foot.append(go);
    } else if (spk.phase === "creating") {
      foot.append(mk("span", "hint", `Making SPKs… ${J.filter((j) => j.state === "ok").reduce((n, j) => n + many(j), 0)} of ${total}`), btn("Stop", () => { spk.stop = true; }));
    } else {
      const ok = J.filter((j) => j.state === "ok").reduce((n, j) => n + many(j), 0), err = J.filter((j) => j.state === "err").length;
      foot.append(mk("span", "hint", `${ok} SPK${ok === 1 ? "" : "s"} made${err ? `, ${err} line${err > 1 ? "s" : ""} failed` : ""}${spk.stop ? " (stopped)" : ""}.`));
      if (err) foot.append(btn("Retry failed", () => spkCreate()));
      const open = mk("a", "lnk", "Open Daftar SPK"); open.href = "/work-orders"; foot.append(open);
      foot.append(btn("New list", () => { spk = { ...spk, text: "", jobs: [], phase: "input", note: "", stop: false }; if (spk.mode === "manual") { manualJobs(); jobsResolve(); } spkDraw(); }));
    }
    p.append(foot);
  }
  async function spkPlan() {
    const jobs = parseJobs(spk.text);
    if (!spk.idx && jobs.some((j) => j.kind === "route")) spk.idx = await assetIndex().catch(() => null);
    spk.jobs = jobs.map((j) => j.kind === "route" ? { ...j, a: placeAsset(spk.idx, j.from), b: placeAsset(spk.idx, j.to) } : j);
    jobsResolve();
  }
  // each job's type, title and team: the technician's team, a team picked by hand for that name, or (for routes with
  // nobody named above them) the panel's team
  function jobsResolve() {
    const L = spk.lists, proj = L?.projects.find((t) => t.id === spk.project)?.name || "", seen = new Map();
    for (const j of spk.jobs || []) {
      if (j.manual) { j.title = countTitle(j); j.bad = j.n > 0 ? countBad(j) : "How many?"; j.opts = []; j.emp = ""; continue; }
      j.type = jobType(j); j.bad = "";
      if (j.kind !== "route") { j.title = countTitle(j); j.bad = countBad(j); }
      if (!L) { j.opts = []; j.team = ""; continue; }
      if (!seen.has(j.who)) seen.set(j.who, j.who ? teamsFor(j.who, L.emps, L.teams, proj) : []);
      j.opts = seen.get(j.who);
      j.viaPanel = j.kind === "route" && !j.opts.length && !spk.picks[j.who];
      j.team = spk.picks[j.who] || (j.opts.length === 1 ? j.opts[0].team : j.viaPanel ? spk.team : "");
      j.emp = j.opts.find((o) => o.team === j.team)?.emp || "";
    }
  }

  // ---------- Review queue on Approvals ----------
  // Goes through the waiting reports one after another with the keyboard, on the ERP's own review window and buttons: the
  // checklist, "Centang Semua", the reject codes, Setujui and Tolak are the page's, so every check the ERP makes (who may
  // decide, photos unchanged since opened, all checks ticked) still applies and nothing is decided without a key press.
  // Before it starts it sets aside reports you may not decide and those whose photos are still on the technician's phone
  // (address offline://, which the ERP shows as "Masih di HP"), and puts the rest in an order that keeps alike work together:
  // Lengkap first, then by type, technician and time reported.
  // Pick & approve does the same for the reports you tick: each is opened and given the window's Centang Semua, and once
  // its Setujui is open, the save that Setujui makes is started; three run at once (never two of one SPK) while the next
  // reports are checked, and each is seen to leave Menunggu. A report whose Setujui stays locked or waits for photos is
  // skipped and left for you; anything unexpected (the save not found, an unconfirmed save) stops new ones.
  let rv = null; // { list, i, run, type, auto, aside, armed: { k, at }, msg, waiting }
  const reviewOpen = () => !!document.getElementById("erp-review");
  const fiberOf = (el) => el && el[Object.keys(el).find((k) => k.startsWith("__reactFiber"))];
  const rowKey = (tr) => { let f = fiberOf(tr); for (let i = 0; i < 4 && f; i++, f = f.return) if (f.key) return f.key; return null; };
  // the page's own lists, read off its React state: the reports (photo addresses, GPS check) and who may decide each one
  function pageState() {
    let f = fiberOf(document.querySelector("main table")), reps = null, hak = null;
    for (let i = 0; i < 50 && f && !(reps && hak); i++, f = f.return) {
      for (let h = f.memoizedState, j = 0; h && j < 200; h = h.next, j++) {
        const v = h.memoizedState; if (!v || typeof v !== "object") continue;
        if (!reps && Array.isArray(v) && v[0] && typeof v[0] === "object" && "spkId" in v[0] && "status" in v[0]) reps = v;
        else if (!hak && !Array.isArray(v)) { const x = v[Object.keys(v)[0]]; if (x && x.hak && "boleh" in x.hak) hak = v; }
      }
    }
    return { reps, hak };
  }
  const RANK = { Lengkap: 0, "Belum dicek": 1, "N/A": 1, "Tidak Lengkap": 2 };
  function reviewBuild() {
    const st = pageState(), byId = new Map((st.reps || []).map((r) => [r.id, r]));
    const items = [], aside = { phone: 0, notYours: 0 };
    for (const tr of document.querySelectorAll("main table tbody > tr")) {
      const id = rowKey(tr), c = [...tr.cells].map((x) => x.textContent.replace(/\s+/g, " ").trim());
      if (!id || c.length < 9 || !/^Menunggu/.test(c[0])) continue;
      const r = byId.get(id), h = st.hak?.[id];
      if (h && !h.hak.boleh) { aside.notYours++; continue; }
      if (r && JSON.stringify(r).includes("offline://")) { aside.phone++; continue; }
      const val = /Tidak Lengkap|Lengkap|Belum dicek|N\/A/.exec(c[7])?.[0] || "";
      items.push({ id, job: c[4] || c[1], tech: c[3], type: c[5], val, at: r?.reportedAt?.seconds ?? 0, gps: r?.compliance?.gpsMatch });
    }
    items.sort((a, b) => (RANK[a.val] ?? 1) - (RANK[b.val] ?? 1) || a.type.localeCompare(b.type) || a.tech.localeCompare(b.tech) || a.at - b.at);
    return { items, aside, known: !!st.reps };
  }
  const dlg = () => [...document.querySelectorAll('[role="dialog"]:not([id^="erp-"]):not([data-state="closed"])')].pop() || null; // the ERP's open window, not the dock's
  const dlgBtn = (re, not) => [...(dlg()?.querySelectorAll("button") || [])].reverse().find((b) => re.test(b.textContent.trim()) && !(not && not.test(b.textContent.trim())));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function until(test, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (test()) return true; return !!test(); }

  function reviewToggle() {
    if (reviewOpen()) return reviewStop(true);
    rv = rv || { i: 0, type: "", auto: true };
    const b = reviewBuild(); Object.assign(rv, { all: b.items, aside: b.aside, known: b.known, run: false, msg: "", gone: [] });
    const p = document.createElement("div"); p.id = "erp-review"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", "Review queue");
    document.body.append(p); reviewDraw(); draw(); dispatchEvent(new Event("erp-fast-panel"));
  }
  function reviewStop(close) {
    if (rv) { rv.run = false; rv.waiting = null; }
    document.getElementById("erp-review-hud")?.remove();
    if (close) { document.getElementById("erp-review")?.remove(); draw(); dispatchEvent(new Event("erp-fast-panel")); } else reviewDraw();
  }
  const queue = () => rv.all.filter((x) => !rv.type || x.type === rv.type);
  // decided reports leave the list, so the count adds them back: 1 / 70, 2 / 70… rather than 1 / 70, 1 / 69…
  const gone = () => (rv.gone || []).filter((x) => !rv.type || x.type === rv.type).length;
  const decide = (id) => { const x = rv.all.find((y) => y.id === id); if (x) (rv.gone ||= []).push(x); rv.all = rv.all.filter((y) => y.id !== id); };
  const reviewDraw = () => keepScroll("erp-review", [".list"], reviewDrawNow);
  function reviewDrawNow() {
    const p = document.getElementById("erp-review"); if (!p || !rv) return;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const btn = (t, run, cls = "") => { const b = mk("button", cls, t); b.type = "button"; b.onclick = run; return b; };
    p.style.display = rv.run ? "none" : ""; // out of the way of the ERP's window (a click outside it closes it)
    p.replaceChildren();
    const head = mk("div", "hd"); head.append(mk("span", "tag", "Review queue"), btn("✕", () => reviewStop(true), "x")); head.lastChild.setAttribute("aria-label", "Close"); p.append(head);
    const modes = mk("div", "seg");
    for (const [m, t] of [["one", "One by one"], ["pick", "Pick & approve"]]) {
      const b = btn(t, () => { rv.mode = m; rv.msg = ""; reviewDraw(); }, (rv.mode || "one") === m ? "on" : ""); b.setAttribute("aria-pressed", String((rv.mode || "one") === m)); modes.append(b);
    }
    p.append(modes);
    const q = queue(), a = rv.aside, aside = [a.phone && `${a.phone} with photos still on the phone`, a.notYours && `${a.notYours} not yours to decide`].filter(Boolean);
    p.append(mk("p", "hint", `${q.length} to review${aside.length ? ` · set aside: ${aside.join(", ")}` : ""}.`));
    if (!rv.known) p.append(mk("p", "note", "Couldn't read the page's report data, so nothing is set aside: watch for photos marked \u201cMasih di HP\u201d."));
    const types = {}; for (const x of rv.all) types[x.type] = (types[x.type] || 0) + 1;
    const s = mk("select"); s.append(new Option(`All types · ${rv.all.length}`, ""));
    for (const [t, n] of Object.entries(types).sort((x, y) => y[1] - x[1])) s.append(new Option(`${t} · ${n}`, t, false, t === rv.type));
    s.onchange = () => { rv.type = s.value; rv.i = 0; reviewDraw(); const l = document.querySelector("#erp-review .list"); if (l) l.scrollTop = 0; }; // another list starts at its top
    const l = mk("label", "row"); l.append(mk("span", null, "Type"), s); p.append(l);
    if (rv.mode === "pick") return pickDraw(p, q, mk, btn);
    const auto = mk("label", "row"), cb = mk("input"); cb.type = "checkbox"; cb.checked = rv.auto; cb.style.width = "auto"; cb.onchange = () => { rv.auto = cb.checked; };
    auto.append(cb, mk("span", null, "Open the next report after each decision")); auto.style.gridTemplateColumns = "auto 1fr"; p.append(auto);
    const list = mk("div", "list");
    q.slice(rv.i, rv.i + 6).forEach((x, k) => {
      const row = mk("div", "rt"); row.append(mk("span", "n", String(gone() + rv.i + k + 1)), mk("span", "t", x.job), mk("span", "s", [x.type, x.tech, x.val, x.gps === false ? "GPS off" : ""].filter(Boolean).join(" · ")));
      list.append(row);
    });
    if (q.length) p.append(list);
    const keys = mk("pre", null, "C  the ERP's Centang Semua    1–9  tick one check\nA A  approve (press twice)    R R  reject (twice)\nShift+1–9  a reject code    T  write a note, Enter\nN / P  next / previous       Esc  close and pause");
    keys.style.cssText = "margin:0;font:12px/1.5 'JetBrains Mono',ui-monospace,monospace;color:var(--muted);white-space:pre-wrap";
    p.append(keys);
    if (rv.msg) p.append(mk("p", "note", rv.msg));
    const foot = mk("div", "ft");
    const go = btn(!q.length ? "Nothing to review" : rv.i || gone() ? `Continue at ${gone() + rv.i + 1} of ${gone() + q.length}` : `Start · ${q.length} reports`, () => reviewGo(rv.i), "primary");
    go.disabled = !q.length; foot.append(go);
    if (rv.i) foot.append(btn("From the top", () => { rv.i = 0; reviewGo(0); }));
    foot.append(btn("Reload list", () => { const b = reviewBuild(); Object.assign(rv, { all: b.items, aside: b.aside, known: b.known, i: 0, msg: "", gone: [] }); reviewDraw(); }));
    p.append(foot);
  }
  // Pick & approve: tick reports, then approve them one after another the way the keys would
  function pickDraw(p, q, mk, btn) {
    const sel = rv.sel ||= new Set(), res = rv.res ||= {};
    const quick = mk("div", "ft");
    quick.append(btn(`Tick all ${q.length}`, () => { for (const x of q) sel.add(x.id); reviewDraw(); }),
      btn("Tick all Lengkap", () => { for (const x of q) if (x.val === "Lengkap" && x.gps !== false) sel.add(x.id); reviewDraw(); }),
      btn("Clear", () => { sel.clear(); reviewDraw(); }));
    p.append(quick);
    const list = mk("div", "list pick");
    for (const x of q) {
      const row = mk("label", `rt ${res[x.id] && res[x.id] !== "ok" ? "err" : ""}`), cb = mk("input"); cb.type = "checkbox"; cb.checked = sel.has(x.id);
      cb.onchange = () => { cb.checked ? sel.add(x.id) : sel.delete(x.id); rv.pArmed = false; label(); }; // in place: the list keeps its scroll
      row.append(cb, mk("span", "t", x.job), mk("span", "s", [x.type, x.tech, x.val, x.gps === false ? "GPS off" : "", res[x.id] && res[x.id] !== "ok" ? res[x.id].replace(/^!/, "") : ""].filter(Boolean).join(" · ")));
      list.append(row);
    }
    p.append(list);
    p.append(mk("p", "hint", "Each ticked report opens in the ERP's window and gets Centang Semua and the save its Setujui makes, as if you pressed them, so only tick what you're sure of. Three save at once (never two of one SPK) while the next ones are checked. One whose Setujui stays locked or waits for photos is skipped and left for you. Esc stops starting new ones."));
    if (rv.msg) p.append(mk("p", "note", rv.msg));
    const foot = mk("div", "ft");
    const go = btn("", () => {
      if (!rv.pArmed) { rv.pArmed = true; label(); setTimeout(() => { if (rv.pArmed) { rv.pArmed = false; label(); } }, 6000); return; }
      rv.pArmed = false; autoRun();
    }, "primary");
    function label() {
      const n = q.filter((x) => sel.has(x.id)).length;
      go.textContent = !n ? "Tick the reports to approve" : rv.pArmed ? `Press again: approve ${n} report${n > 1 ? "s" : ""}` : `Approve ${n} ticked`; go.disabled = !n;
    }
    label(); foot.append(go);
    foot.append(btn("Reload list", () => { const b = reviewBuild(); Object.assign(rv, { all: b.items, aside: b.aside, known: b.known, i: 0, msg: "", gone: [] }); reviewDraw(); }));
    p.append(foot);
  }
  const rowOf = (id) => [...document.querySelectorAll("main table tbody > tr")].find((r) => rowKey(r) === id);
  const decided = (id) => {
    const tr = rowOf(id), r = pageState().reps?.find((x) => x.id === id);
    return (r && r.status !== "Menunggu Verifikasi") || (!!tr && !/^Menunggu/.test(tr.cells[0]?.textContent.trim() || "")) || (!tr && !dlg());
  };
  // a prop of a React component above this element: the review window's own onSave, the function its Setujui calls
  const propUp = (el, name) => { let f = fiberOf(el); for (let i = 0; i < 80 && f; i++, f = f.return) if (typeof f.memoizedProps?.[name] === "function") return f.memoizedProps[name]; return null; };
  const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
  function autoHud(text) {
    let h = document.getElementById("erp-review-hud");
    if (!h) { h = document.createElement("div"); h.id = "erp-review-hud"; h.setAttribute("role", "status"); document.body.append(h); }
    h.textContent = text;
  }
  const shut = async () => { if (dlg()) { dlgBtn(/^Tutup$/)?.click(); await until(() => !dlg(), 3000); } };
  // one report in the ERP's window: open it, Centang Semua, and see Setujui open for it. Gives the window's save (the
  // one its Setujui calls), a reason it was skipped, or "!reason" to stop. A save finishing elsewhere closes the
  // window, so it's opened again.
  async function autoCheck(id) {
    for (let tries = 0; tries < 3; tries++) {
      await shut();
      const tr = rowOf(id);
      if (!tr || !/^Menunggu/.test(tr.cells[0]?.textContent.trim() || "")) return "already decided";
      [...tr.querySelectorAll("button")].pop()?.click();
      if (!await until(() => dlg(), 8000)) return "!The report didn't open";
      await sleep(900); // the window fills in its checks and photos
      const d = dlg(); if (!d) continue;
      const unticked = () => /Tombol Setujui terbuka/.test(d.textContent);
      for (const c of [...d.querySelectorAll("button")].filter((b) => /^Centang Semua$/.test(b.textContent.trim()))) { if (!unticked()) break; c.click(); await sleep(300); }
      if (dlg() !== d) continue;
      // Setujui as the window labels it: "… hasil QC" or "… & Cairkan Insentif" saves; "… tanpa foto ini" and "Foto belum
      // sampai" wait for photos, so those are left for you
      const b = [...d.querySelectorAll("button")].find((x) => /^Setujui (hasil QC|& Cairkan)/.test(x.textContent.trim()));
      const why = unticked() ? "checks left unticked" : !b ? (/tanpa foto|Foto belum sampai|belum sampai server/i.test(d.textContent) ? "photos not on the server yet" : "no Setujui button") : "";
      const save = b && propUp(b, "onSave");
      await shut();
      if (why) return `${why}: open it yourself`;
      if (!save) return "!The ERP's save wasn't found on its window: the page has changed, use One by one";
      return { save };
    }
    return "!The window kept closing";
  }
  // the save itself: what Setujui calls, with the note it gives ("Sesuai standar."). The ERP answers with a reason when it
  // refuses; otherwise the report is seen to leave Menunggu.
  async function autoSave(id, { save }) {
    const t = performance.now();
    const r = await Promise.race([Promise.resolve().then(() => save(id, "approve", "Sesuai standar.")), sleep(300000).then(() => "\u0000late")]);
    if (r === "\u0000late") return "!The ERP was still saving after 5 minutes: check this report";
    if (typeof r === "string") return String(r).replace(/\s+/g, " ").trim().slice(0, 160) || "the ERP refused it";
    const ok = await until(() => decided(id), 60000);
    rv.times.push(performance.now() - t);
    return ok ? "ok" : "!The approval wasn't confirmed: check this report";
  }
  // Several at once: reports are checked in the window one after another, and each one's save runs while the next are
  // checked; up to `atOnce` saves together, never two of one SPK (approving one also settles its teammates' reports and
  // the SPK). A "!" result stops new ones; the saves already running finish.
  async function runAll(ids, { check, save, spkOf, atOnce, stopped, done }) {
    const pending = [...ids], live = new Map(), busy = new Set(); let halt = "";
    while (!halt && !stopped() && (pending.length || live.size)) {
      const k = live.size < atOnce ? pending.findIndex((id) => !busy.has(spkOf(id))) : -1;
      if (k < 0) { await Promise.race(live.values()); continue; }
      const id = pending.splice(k, 1)[0], c = await check(id);
      if (typeof c === "string") { done(id, c); if (c.startsWith("!")) halt = c.slice(1); continue; }
      const spk = spkOf(id); busy.add(spk);
      live.set(id, (async () => { let r; try { r = await save(id, c); } catch (e) { r = `!${e?.message || e}`; } done(id, r); if (r.startsWith("!")) halt ||= r.slice(1); })()
        .finally(() => { live.delete(id); busy.delete(spk); }));
    }
    await Promise.all(live.values());
    return halt;
  }
  const AT_ONCE = 3;
  async function autoRun() {
    const ids = queue().filter((x) => rv.sel.has(x.id)).map((x) => x.id), reps = new Map((pageState().reps || []).map((r) => [r.id, r]));
    rv.autoOn = true; rv.stopAuto = false; rv.msg = ""; rv.times = []; reviewDraw();
    const p = document.getElementById("erp-review"); if (p) p.style.display = "none";
    let ok = 0, skipped = 0, n = 0; const t0 = performance.now();
    const show = () => autoHud(`Approving ${ids.length}, ${AT_ONCE} at a time · ${ok} approved${skipped ? `, ${skipped} skipped` : ""} · ${n - ok - skipped} saving · Esc stops`);
    show();
    const why = await runAll(ids, {
      atOnce: AT_ONCE, stopped: () => rv.stopAuto, spkOf: (id) => reps.get(id)?.spkId || reps.get(id)?.workOrderId || id,
      check: async (id) => { const c = await autoCheck(id); if (typeof c !== "string") { n++; show(); } return c; },
      save: autoSave,
      done: (id, r) => { rv.res[id] = r; if (r === "ok") { ok++; rv.sel.delete(id); decide(id); } else if (!r.startsWith("!") && r !== "stopped") skipped++; show(); },
    });
    rv.autoOn = false;
    rv.msg = `${ok} approved${skipped ? `, ${skipped} skipped (marked in the list)` : ""}.${why ? ` Stopped: ${why}.` : rv.stopAuto ? " Stopped." : ""}`;
    if (ok) rv.msg += ` ${sec(performance.now() - t0)} in all; each save took ${sec(rv.times.reduce((a, b) => a + b, 0) / Math.max(1, rv.times.length))} on average.`;
    document.getElementById("erp-review-hud")?.remove(); reviewDraw();
  }
  function hud() {
    let h = document.getElementById("erp-review-hud");
    if (!rv?.run) return h?.remove();
    if (!h) { h = document.createElement("div"); h.id = "erp-review-hud"; h.setAttribute("role", "status"); document.body.append(h); }
    const q = queue(), x = q[rv.i]; if (!x) return;
    h.innerHTML = "";
    const b = document.createElement("b"); b.textContent = `${gone() + rv.i + 1} / ${gone() + q.length}`;
    const t = document.createElement("span"); t.textContent = `  ${x.tech} · ${x.val}${x.gps === false ? " · GPS off" : ""}  `;
    const k = document.createElement("span"); k.className = "k"; k.innerHTML = "<kbd>C</kbd> tick all · <kbd>A</kbd><kbd>A</kbd> approve · <kbd>T</kbd> note · <kbd>R</kbd><kbd>R</kbd> reject · <kbd>N</kbd> next · <kbd>Esc</kbd> pause";
    const m = document.createElement("div"); m.className = "m"; m.textContent = rv.msg || "";
    h.append(b, t, k, m);
  }
  const say = (m) => { rv.msg = m; hud(); };
  // open the report at i in the ERP's own window (closing the one open first)
  async function reviewGo(i) {
    const q = queue();
    if (i >= q.length) { rv.i = q.length ? q.length - 1 : 0; rv.msg = "That was the last one. Reload list to pick up new reports."; return reviewStop(false); }
    rv.i = Math.max(0, i); rv.run = true; rv.opening = true; rv.msg = ""; rv.armed = null; rv.waiting = null; reviewDraw();
    if (dlg()) { const t = dlgBtn(/^Tutup$/); if (t) t.click(); else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await until(() => !dlg(), 3000); }
    const x = q[rv.i], tr = [...document.querySelectorAll("main table tbody > tr")].find((r) => rowKey(r) === x.id);
    if (!tr || !/^Menunggu/.test(tr.cells[0]?.textContent.trim() || "")) return reviewGo(rv.i + 1); // decided meanwhile
    const open = [...tr.querySelectorAll("button")].pop(); if (!open) return reviewGo(rv.i + 1);
    open.click();
    const ok = await until(() => dlg(), 6000); rv.opening = false;
    if (!ok) { rv.msg = "The report didn't open."; return reviewStop(false); }
    hud();
  }
  // a decision key: the first press arms, a second within 2.5 s presses the ERP's button
  function twice(k, b, why) {
    if (!b) return say(`No ${k === "a" ? "Setujui" : "Tolak"} button on this report.`);
    if (b.disabled) return say(why());
    if (rv.armed?.k !== k || Date.now() - rv.armed.at > 4000) { rv.armed = { k, at: Date.now() }; return say(`Press ${k.toUpperCase()} again to ${k === "a" ? "approve" : "reject"}.`); }
    rv.armed = null; rv.waiting = { id: queue()[rv.i].id, at: Date.now(), from: Date.now() }; say("Saving…"); b.click();
  }
  document.addEventListener("keydown", (e) => {
    if (rv?.autoOn && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); rv.stopAuto = true; autoHud("Stopping: the saves already started finish…"); return; }
    if (!rv?.run || !dlg() || e.ctrlKey || e.metaKey || e.altKey) return;
    const d = dlg(), typing = e.target.closest?.("input, textarea, select, [contenteditable='true']");
    // Enter in the note goes back to the keys
    if (typing) { if (e.key === "Enter" && !e.shiftKey && d.contains(e.target) && e.target.tagName !== "TEXTAREA") { e.preventDefault(); e.target.blur(); d.focus?.(); } return; }
    const k = e.key.toLowerCase(), digit = /^Digit([1-9])$/.exec(e.code);
    let done = true;
    if (k === "a") twice("a", dlgBtn(/^Setujui/, /tanpa/i), () => /Tombol Setujui terbuka[^.]*/.exec(d.textContent)?.[0] || "Setujui isn't open yet: tick the checks (C or 1–9).");
    else if (k === "r") twice("r", dlgBtn(/^Tolak/), () => d.querySelector('[aria-label="Kode tolak"]') ? "Pick a reject code (Shift+1–9) or write a note (T) first." : "Write the reason in the note first: T, type, Enter.");
    else if (k === "t") { const f = [...d.querySelectorAll("textarea, input[type=text], input:not([type])")].find((x) => /catatan|alasan/i.test(x.placeholder)) || [...d.querySelectorAll("textarea, input[type=text]")].pop(); f ? f.focus() : say("No note field on this report."); }
    else if (k === "escape") { const t = dlgBtn(/^Tutup$/); if (t) { t.click(); rv.waiting = null; reviewStop(false); } else done = false; } // the ERP's window ignores Esc
    else if (k === "c") { const b = dlgBtn(/^Centang Semua$/); b ? b.click() : say("No Centang Semua on this report: tick with 1–9."); }
    else if (digit && !e.shiftKey) { const c = d.querySelectorAll('[role="checkbox"]')[digit[1] - 1]; c ? c.click() : say(`There's no check ${digit[1]}.`); }
    else if (digit && e.shiftKey) { const c = d.querySelectorAll('[aria-label="Kode tolak"] button')[digit[1] - 1]; c ? c.click() : say(`There's no reject code ${digit[1]}.`); }
    else if (k === "n") reviewGo(rv.i + 1);
    else if (k === "p") reviewGo(rv.i - 1);
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // follows the ERP's window: when it closes, the report it showed is watched for a few seconds; once it has left
  // Menunggu (decided by key or by clicking Setujui / Tolak) the next one opens, otherwise (closed with Tutup) the queue pauses
  setInterval(() => {
    if (!rv?.run || rv.opening) return;
    if (!rv.waiting && !dlg()) rv.waiting = { id: queue()[rv.i]?.id, at: Date.now(), byHand: true };
    if (!rv.waiting) return;
    const { id, at, byHand } = rv.waiting, tr = [...document.querySelectorAll("main table tbody > tr")].find((r) => rowKey(r) === id);
    const r = pageState().reps?.find((x) => x.id === id), decided = (r && r.status !== "Menunggu Verifikasi") || (!tr && !dlg());
    // still open (or reopened): keep waiting for a key decision only; the ERP may take over a minute to save, so the
    // wait for the report to leave Menunggu counts from when its window closed, not from the key press
    if (dlg()) { if (byHand) rv.waiting = null; else { rv.waiting.at = Date.now(); const s = Math.round((Date.now() - rv.waiting.from) / 1000); if (s >= 8 && s % 5 === 0) say(`Saving… the ERP is still at it (${s} s)`); } return; }
    if (decided) {
      rv.waiting = null; decide(id);
      if (rv.auto) reviewGo(rv.i); else { rv.msg = "Saved."; reviewStop(false); }
    } else if (Date.now() - at > (byHand ? 6000 : 60000)) {
      rv.waiting = null; rv.msg = byHand ? "" : "The decision wasn't confirmed: check that report before going on."; reviewStop(false);
    }
  }, 400);

  // ---------- fast search: LDN Radius → Pelanggan, and Finance → Invoices ----------
  // Measured 10 Nov 2026: both pages ask the server on every search (LDN 1–4 s, invoices ~2.8 s) and match the typed text
  // as one piece, so a double space, words in another order or a trailing "." find nobody (0 of 5 in a test), and a
  // misspelt name rarely does. Here each list is loaded once (kept 30 minutes in this browser, refreshed in the
  // background) and searched as you type: any word order, spacing and punctuation ignored, forgiving of spelling.
  // Picking a result puts its username / invoice number into the site's own search box, so the table shows it.
  const SEARCH_TTL = 2 * 60 * 60 * 1000, // a list counts as fresh for 2 hours (older invoice months longer, see ttl)
    IDB = "erp-fast", IDB_STORE = "ldn";
  const fold = (s) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const digits = (s) => { let d = String(s ?? "").replace(/\D/g, ""); if (d.startsWith("62")) d = "0" + d.slice(2); return d; };
  // routers whose session feed stopped (the radar's "no data"): their customers' online flag is frozen, so it's shown
  // as unknown instead of green or white. Filled by the radar; the RO is matched by its main name word.
  const feedStuck = new Map();
  const roWord = (s) => String(s || "").toUpperCase().replace(/^RO[\s-]+/, "").trim().split(/[\s-]/)[0];
  const stuckSince = (r) => feedStuck.get(roWord(r.router));
  const rupiah = (n) => (Number.isFinite(Number(n)) ? `Rp ${Number(n).toLocaleString("id-ID")}` : "");

  // How a word sounds, roughly: old Indonesian spellings made modern (oe→u, dj→j, tj→c, sj→sy, ph→f), the ways one
  // sound is written made one (ch/kh→h, dh→d, th→t), the y or w slipped between vowels dropped (SUGIYARTI = SUGIARTI,
  // SUWARNO = SUARNO), a last y read as i (RUDY = RUDI) and double letters made single (WINNA = WINA, SOEMARNO = SUMARNO).
  const sound = (w) => w.replace(/oe/g, "u").replace(/dj/g, "j").replace(/tj/g, "c").replace(/sj/g, "sy").replace(/[ck]h/g, "h").replace(/ph/g, "f").replace(/([dt])h/g, "$1").replace(/iy(?=[aeiou])/g, "i").replace(/uw(?=[aeiou])/g, "u").replace(/y$/, "i").replace(/(.)\1+/g, "$1");
  // Edits between a and b (a letter wrong, missing, extra, or two swapped), giving up past `max`
  function near(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return false;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let best = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur.push(v); if (v < best) best = v;
      }
      if (best > max) return false;
      prev2 = prev; prev = cur;
    }
    return prev[b.length] <= max;
  }
  // A typed word close to the start of a word in the record (a half-typed word still counts). Only words starting with
  // the same letter: a slip in the first letter is rare, and it skips most of the work.
  // Typing on: a longer query only narrows what a shorter one found, as long as each word only grew at its end and none
  // crossed a length where spelling slack starts (4 and 9 letters) or the number search starts (6 digits). A search that
  // checked the whole list keeps what it found, so the next key searches just those rows instead of all 70,000. This is
  // what kept typing slow past "nothing found", when every key ran the slow spelling pass over the whole list again.
  const band = (w) => (w.length >= 9 ? 2 : w.length >= 4 ? 1 : 0);
  function narrows(prev, words, num) {
    if (!prev || words.length < prev.words.length) return false;
    const a = prev.words;
    for (let i = 0; i < a.length; i++) { const w = words[i]; if ((i < a.length - 1 ? w !== a[i] : !w.startsWith(a[i])) || band(w) !== band(a[i])) return false; }
    return (num.length >= 6) === (prev.num.length >= 6) && (num.length < 6 || num.startsWith(prev.num));
  }
  const fuzzyHit = (w, words, max) => words.some((x) => x[0] === w[0] && (near(w, x.slice(0, w.length), max) || near(w, x.slice(0, w.length + 1), max) || near(w, x, max)));

  // the Dock's database; one of that name without the store (left empty by something else) gets the store at the next
  // version, instead of every read and save failing from then on
  const idb = () => new Promise((ok, no) => {
    const r = indexedDB.open(IDB); r.onupgradeneeded = () => r.result.createObjectStore(IDB_STORE); r.onerror = () => no(r.error);
    r.onsuccess = () => { const db = r.result; if (db.objectStoreNames.contains(IDB_STORE)) return ok(db);
      const v = db.version + 1; db.close(); const r2 = indexedDB.open(IDB, v);
      r2.onupgradeneeded = () => { if (!r2.result.objectStoreNames.contains(IDB_STORE)) r2.result.createObjectStore(IDB_STORE); }; r2.onsuccess = () => ok(r2.result); r2.onerror = () => no(r2.error); };
  });
  async function idbGet(key) { try { const db = await idb(); return await new Promise((ok) => { const q = db.transaction(IDB_STORE).objectStore(IDB_STORE).get(key); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch { return null; } }
  // the search's working fields (_name, _hay, …) are rebuilt on load, so they're left out of what's saved
  const bare = (r) => { const o = {}; for (const k in r) if (k[0] !== "_") o[k] = r[k]; return o; };
  async function idbPut(key, v) { if (v?.rows) v = { ...v, rows: v.rows.map(bare) }; try { const db = await idb(); db.transaction(IDB_STORE, "readwrite").objectStore(IDB_STORE).put(v, key); } catch { /* the list just isn't kept */ } }

  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function marked(name, words) {
    // the typed words, underlined where they appear in the name as written
    const span = el("span", "nm"), low = name.toLowerCase();
    let i = 0;
    const hits = words.map((w) => { const at = low.indexOf(w); return at < 0 ? null : [at, at + w.length]; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    for (const [a, b] of hits) { if (a < i) continue; span.append(name.slice(i, a)); span.append(el("mark", null, name.slice(a, b))); i = b; }
    span.append(name.slice(i));
    return span;
  }

  /** One fast search: where it shows, how its list is loaded, what each row says. */
  function fastSearch(cfg) {
    const st = { auth: null, key: cfg.key({}), rows: null, at: 0, loading: null, done: 0, pages: 0, error: "", total: 0, partial: false, partNo: 0, parts: 0, partName: "", box: null, input: null, hits: [], sel: 0, query: "", picking: false, shown: new Set(), count: "", sig: "", gen: 0, byPart: null, reading: null };

    function index(rows) {
      for (const r of rows) {
        r._name = fold(cfg.name(r));
        r._hay = ` ${r._name} ${cfg.hay(r).map(fold).join(" ")} ${cfg.numbers(r).map(digits).join(" ")} `;
        r._words = [...new Set(r._hay.trim().split(" ").filter((x) => x.length > 1 && !/^\d+$/.test(x)).map(sound))];
        r._nameWords = [...new Set(r._name.split(" ").map(sound))];
        r._sound = ` ${r._words.join(" ")} `;
      }
      return rows;
    }

    // One list is loaded in parts when cfg.parts says so (invoices for "all months": month by month, newest first).
    // Each part is kept on its own, so a month already opened is reused, and the search works on what's loaded so far.
    // A download saves its pages as they arrive (under "<part>~partial"), so leaving the page halfway and coming back
    // carries on where it stopped instead of starting again. The finished list replaces the old copy in one go.
    async function loadPart(part, gen) {
      const size = cfg.pageSize, slim = (c) => Object.fromEntries(cfg.keep.map((k) => [k, c[k]]));
      st.done = 0; st.pages = 0;
      const page = async (p) => {
        if (gen !== st.gen) throw new Error("stale"); // another list was asked for: this one stops here
        let r = await realFetch(cfg.url(part, p, size), { headers: { authorization: st.auth } });
        // signed out and back in (the work PC does this every few minutes): wait for the new sign-in and ask again,
        // instead of dropping the download
        for (let wait = 0; (r.status === 401 || r.status === 403) && wait < 45; wait++) {
          const used = st.auth, fresh = await fsToken();
          if (fresh && fresh !== used) st.auth = fresh; else { await new Promise((ok) => setTimeout(ok, 2000)); if (st.auth === used) continue; }
          if (gen !== st.gen) throw new Error("stale");
          r = await realFetch(cfg.url(part, p, size), { headers: { authorization: st.auth } });
        }
        // a page the server timed out on (502–504, seen on LDN while busy) is asked again twice before giving up
        for (let again = 0; r.status >= 502 && r.status <= 504 && again < 2; again++) {
          await new Promise((ok) => setTimeout(ok, 3000 * (again + 1)));
          if (gen !== st.gen) throw new Error("stale");
          r = await realFetch(cfg.url(part, p, size), { headers: { authorization: st.auth } });
        }
        if (!r.ok) throw new Error(`The server said ${r.status}`);
        const j = await r.json(); st.done++; draw();
        return j;
      };
      const first = await page(1), total = cfg.total(first);
      st.pages = Math.max(1, Math.ceil(total / size));
      const got = new Map([[1, cfg.items(first).map(slim)]]);
      // carry on from an earlier, unfinished download of the same list (same size, under a day old)
      const half = await idbGet(`${part}~partial`);
      if (half?.pages && half.total === total && Date.now() - half.at < Math.min(24 * 60 * 60 * 1000, 2 * ttlOf(part)))
        for (const [n, rows] of Object.entries(half.pages)) if (Number(n) > 1 && rows.length) got.set(Number(n), rows);
      st.done = got.size;
      const save = () => idbPut(`${part}~partial`, { at: half?.at && half.total === total ? half.at : Date.now(), total, pages: Object.fromEntries(got) });
      const rest = Array.from({ length: st.pages - 1 }, (_, i) => i + 2).filter((p) => !got.has(p));
      // six at a time, a new page as soon as one is in. Measured 15 Nov 2026 on LDN (pages of 500, ~5 s each alone):
      // 1.8 s a page with three at once, 1.1 s with six, 1.2 s with nine (the server slows every page down past six)
      const queue = [...rest];
      await Promise.all(Array.from({ length: Math.min(6, queue.length) }, async () => {
        for (let p; (p = queue.shift()) !== undefined;) { got.set(p, cfg.items(await page(p)).map(slim)); if (got.size % 3 === 0) save(); } // saved as it goes, so a reload (or a sign-out) loses little
      }));
      save();
      // a page that came back short (the server was busy) is asked for again, one at a time
      for (let p = 2; p < st.pages; p++) if ((got.get(p)?.length ?? 0) < size) got.set(p, cfg.items(await page(p)).map(slim));
      if (st.pages > 1 && !got.get(st.pages)?.length) got.set(st.pages, cfg.items(await page(st.pages)).map(slim));
      const rows = [...got.keys()].sort((a, b) => a - b).flatMap((p) => got.get(p));
      const kept = { at: Date.now(), rows, total: total || rows.length };
      idbPut(part, kept); idbPut(`${part}~partial`, null);
      setTimeout(() => dispatchEvent(new CustomEvent("erp-fast-saved", { detail: part })), 500); // the Dock reads it again
      return kept;
    }

    // The parts of the current list (one, or a month each for "all months"), each with its own age, kept in memory once
    // read, so typing costs nothing more than the search. A new list (another month) bumps st.gen, which stops the old
    // download at its next page.
    const ttlOf = (part) => (cfg.ttl ? cfg.ttl(part) : SEARCH_TTL);
    async function load(force = false) {
      const key = st.key, gen = st.gen, parts = cfg.parts ? cfg.parts(key) : [key];
      if (!st.byPart) {
        // what this browser kept answers at once, however old; the fresh list replaces it part by part as it arrives.
        // One read, shared by the keys typed while it runs.
        st.reading ??= (async () => { const m = new Map(); (await Promise.all(parts.map(idbGet))).forEach((k, i) => { if (k?.rows) m.set(parts[i], { ...k, rows: index(k.rows) }); }); return m; })();
        const kept = await st.reading;
        if (gen !== st.gen) return;
        if (!st.byPart) { st.byPart = kept; st.reading = null; show(parts); }
      }
      if (st.loading) return st.loading;
      const due = parts.filter((p) => force || !st.byPart.has(p) || Date.now() - st.byPart.get(p).at > ttlOf(p));
      if (!due.length) return; // all fresh: nothing to do
      if (!st.auth) st.auth = await fsToken(); // the browser's own sign-in: no need to wait for the page to ask first
      if (gen !== st.gen) return;
      if (!st.auth) { if (!st.rows) { st.error = "Open this list once so the search can sign in"; draw(); } return; }
      st.loading = (async () => {
        st.error = ""; st.partNo = 0; st.parts = parts.length;
        try {
          for (const part of parts) {
            if (gen !== st.gen) return; // the page moved to another list
            st.partNo++; st.partName = cfg.partLabel ? cfg.partLabel(part) : "";
            if (!due.includes(part)) continue;
            const got = await loadPart(part, gen);
            if (gen !== st.gen) return;
            st.byPart.set(part, { ...got, rows: index(got.rows) });
            show(parts);
          }
        } catch (e) { if (gen === st.gen && e.message !== "stale") st.error = `Couldn't load the list: ${e.message}`; }
        finally { if (gen === st.gen) { st.loading = null; draw(); } }
      })();
      return st.loading;
    }
    function show(parts) {
      const got = parts.filter((p) => st.byPart.has(p)).map((p) => st.byPart.get(p));
      if (!got.length) return;
      st.rows = got.flatMap((k) => k.rows); st.total = got.reduce((n, k) => n + (k.total || 0), 0);
      st.at = Math.min(...got.map((k) => k.at)); st.partial = got.length < parts.length; draw();
    }

    function search(q) {
      const words = fold(q).split(" ").filter(Boolean), num = digits(q);
      if (!words.length || !st.rows) return [];
      const sounds = words.map(sound);
      // spelling-tolerant matching needs a real word: 4+ letters, matched at the start of a word in the record
      const soft = (w) => w.length >= 4;
      const soundHit = (r, i) => r._sound.includes(" " + sounds[i]);
      const slack = (w) => (w.length >= 9 ? 2 : w.length >= 4 ? 1 : 0); // letters that may be off: 1 from 4 letters, 2 from 9
      const out = [], seen = new Set(), narrowed = !!st.memo && st.memo.rows === st.rows && narrows(st.memo, words, num), pool = narrowed ? st.memo.all : st.rows;
      let best = 0; // matches that can't be outranked (score 0); once there are 30, the rest of the list can't change the answer
      for (const r of pool) {
        if (best >= 30) break;
        let score;
        if (num.length >= 6 && r._hay.includes(num)) score = 0;
        // exact letters: name starts with what you typed, then every word in the name, then anywhere
        else if (words.every((w) => r._hay.includes(w))) score = r._name.startsWith(words.join(" ")) ? 0 : words.every((w) => r._name.includes(w)) ? 1 : 2;
        // spelled another way (winna / wina, soemarno / sumarno)
        else if (words.every((w, i) => r._hay.includes(w) || (soft(w) && soundHit(r, i)))) score = sounds.every((w) => r._nameWords.some((x) => x.startsWith(w))) ? 3 : 4;
        else continue;
        out.push([score, r]); seen.add(r); if (score === 0) best++;
      }
      // a letter or two off, only when the passes above found next to nobody (it's the slow part on a big list)
      const full = out.length < 5; // the slow pass runs, so this search sees every row it could match
      if (full) for (const r of pool) {
        if (seen.has(r)) continue;
        if (!words.every((w, i) => r._hay.includes(w) || (soft(w) && (soundHit(r, i) || (slack(w) && fuzzyHit(sounds[i], r._words, slack(w))))))) continue;
        const inName = words.every((w, i) => r._name.includes(w) || (soft(w) && (r._nameWords.some((x) => x.startsWith(sounds[i])) || (slack(w) && fuzzyHit(sounds[i], r._nameWords, slack(w))))));
        out.push([inName ? 5 : 6, r]);
      }
      if (full) st.memo = { words, num, rows: st.rows, all: out.map((x) => x[1]) }; else if (!narrowed) st.memo = null;
      return out.sort((a, b) => a[0] - b[0] || (a[1]._name < b[1]._name ? -1 : a[1]._name > b[1]._name ? 1 : 0)).slice(0, 30).map((x) => x[1]);
    }

    function place() {
      if (!st.box || !st.input?.isConnected) return;
      // as wide as the search box, at least 460px, lined up with its right edge and kept inside the window
      const r = st.input.getBoundingClientRect(), vw = document.documentElement.clientWidth, w = Math.min(Math.max(r.width, 460), vw - 16);
      st.box.style.top = `${r.bottom + 6}px`;
      st.box.style.left = `${Math.max(8, Math.min(r.right - w, vw - w - 8))}px`;
      st.box.style.width = `${w}px`;
    }
    // closing folds the box away; a reduced-motion user (or a box already going) just loses it
    function close() {
      const box = st.box; if (!box) return;
      st.box = null; st.shown = new Set(); st.count = ""; st.sig = "";
      if (calm()) return void box.remove();
      box.classList.add("out"); setTimeout(() => box.remove(), 180);
    }
    function pick(r) {
      if (!r || !st.input) return;
      st.box?.querySelector('[aria-selected="true"]')?.classList.add("picked"); // a short flash on the row you chose
      close();
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      st.picking = true; set.call(st.input, cfg.pick(r)); st.input.dispatchEvent(new Event("input", { bubbles: true })); st.picking = false; st.query = cfg.pick(r);
    }

    // a typed search is instant, so it gets one pass of the loading scan just for the feel; a pass already running isn't cut short
    function flash() {
      const box = st.box; if (!box || calm() || st.loading || box.classList.contains("flash")) return;
      box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 780);
    }
    function draw() {
      if (!st.input || !st.input.isConnected || !st.query.trim() || document.activeElement !== st.input) { if (st.box && document.activeElement !== st.input) close(); return; }
      if (!document.getElementById("erp-fs-css")) { const s = el("style"); s.id = "erp-fs-css"; s.textContent = fsCss; document.head.append(s); }
      let fresh = false;
      if (!st.box) {
        fresh = true;
        st.box = el("div", "erp-fs"); st.box.setAttribute("role", "listbox"); st.box.setAttribute("aria-label", "Search"); document.body.append(st.box);
        st.box.addEventListener("mousedown", (e) => e.preventDefault()); // keep focus in the search box
        st.box.append(el("div", "head"), el("div", "bar"), el("div", "body"), el("div", "foot"));
        // the label is made once, so a redraw while it types doesn't cut it short
        const label = el("span", `tw${calm() ? "" : " typing"}`, "Search"); label.style.setProperty("--n", String(label.textContent.length));
        st.box.querySelector(".head").append(label, el("span", "info"));
        st.box.querySelector(".bar").append(el("span"));
        const foot = st.box.querySelector(".foot"); foot.append(el("kbd", null, "↑↓"), " choose · ", el("kbd", null, "Enter"), " show in the table · ", el("kbd", null, "Esc"), " close");
      }
      const box = st.box, words = fold(st.query).split(" ").filter(Boolean);
      st.hits = search(st.query); st.sel = Math.min(st.sel, Math.max(0, st.hits.length - 1));

      // head: the label types itself in when the box opens, the count pops when it changes
      const head = box.querySelector(".info");
      head.replaceChildren();
      if (st.rows) {
        const mins = Math.floor((Date.now() - st.at) / 60000), missing = st.total - st.rows.length;
        const count = `${st.hits.length > 29 ? "30+" : st.hits.length} of ${st.rows.length.toLocaleString("id-ID")}${!st.loading && missing > 0 ? ` (${missing.toLocaleString("id-ID")} not loaded)` : ""}`;
        const age = mins < 1 ? "just updated" : mins < 120 ? `${mins} min old` : `${Math.round(mins / 60)} h old`;
        const progress = st.loading ? ` · ${age}, refreshing${st.parts > 1 ? ` ${st.partName} (${st.partNo} of ${st.parts})` : ""} ${st.done}/${st.pages || "…"}` : ` · ${age}`;
        const b = el("b", count !== st.count && st.count && !calm() ? "pop" : null, count); st.count = count;
        head.append(cfg.scope ? ` · ${cfg.scope(st.key)} ` : " ", b, progress);
        const up = el("button", null, "Update"); up.type = "button"; up.onclick = () => load(true); head.append(up);
      } else head.append(` ${st.error ? st.error : `First download of ${cfg.noun}${st.parts > 1 ? ` · ${st.partName} (${st.partNo} of ${st.parts})` : ""} ${st.done}/${st.pages || "…"}, saved as it comes`}`);

      // a thin bone line for the page being loaded, with light sweeping across it
      const bar = box.querySelector(".bar");
      bar.classList.toggle("on", !!st.loading); box.classList.toggle("busy", !!st.loading);
      bar.firstChild.style.setProperty("--f", `${(st.pages ? Math.min(1, st.done / st.pages) : 0.04) * 100}%`);

      // results: new ones rise in one after another; ones that stay don't move
      const body = box.querySelector(".body"), seen = st.shown, now = new Set();
      let list = body.querySelector("ul"), pill;
      // only when the results themselves change: a redraw for loading progress leaves the rows (and their animation) alone
      const sig = `${words.join(" ")}|${st.hits.map(cfg.id).join(",")}`;
      if (st.hits.length && sig === st.sig && list) { list.querySelectorAll("li").forEach((li, i) => li.setAttribute("aria-selected", String(i === st.sel))); now.clear(); seen.forEach((x) => now.add(x)); }
      else if (st.hits.length) {
        if (!list) { list = el("ul"); pill = el("div", "pill"); list.append(pill); body.replaceChildren(list); }
        pill = list.querySelector(".pill");
        const rows = [];
        let fresh_i = 0;
        st.hits.forEach((r, i) => {
          const id = cfg.id(r); now.add(id);
          const li = el("li"); li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === st.sel));
          if (!seen.has(id) && !calm()) { li.classList.add("in"); li.style.setProperty("--i", String(Math.min(fresh_i++, 9))); }
          li.append(el("span", `dot ${cfg.dot(r)}`), marked(String(cfg.name(r) ?? ""), words), el("span", "us", id));
          li.append(el("span", "sub", cfg.sub(r).filter(Boolean).join(" · ")));
          li.onclick = () => pick(r);
          rows.push(li);
        });
        list.replaceChildren(pill, ...rows);
      } else {
        const msg = st.rows ? (st.loading ? "Nobody yet in what's loaded; older months are still coming" : "Nobody matches all of those words") : "";
        // while rows are still downloading, a halftone scanner stands in for the results
        const old = body.querySelector(".empty"), busy = !!st.loading;
        if ((old?.textContent ?? "") !== msg || !!body.querySelector(".scan") !== busy) body.replaceChildren(...(busy ? [el("div", "scan")] : []), ...(msg ? [el("div", "empty", msg)] : []));
      }
      st.shown = now; st.sig = sig;
      box.querySelector(".foot").hidden = !st.hits.length;
      if (fresh && !calm()) box.classList.add("opening");
      place();

      // the highlight slides to the chosen row
      const on = box.querySelector('[aria-selected="true"]');
      if (on && list) {
        pill = list.querySelector(".pill");
        const go = () => { pill.style.transform = `translateY(${on.offsetTop}px)`; pill.style.height = `${on.offsetHeight}px`; pill.classList.add("on"); };
        if (fresh || !pill.classList.contains("on")) { pill.style.transition = "none"; go(); void pill.offsetHeight; pill.style.transition = ""; } else go();
        // keep the chosen row in view by scrolling the list only (scrollIntoView would scroll the whole page too)
        if (on.offsetTop < list.scrollTop) list.scrollTop = on.offsetTop - 4;
        else if (on.offsetTop + on.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = on.offsetTop + on.offsetHeight - list.clientHeight + 4;
      }
    }

    const here = () => location.pathname.startsWith(cfg.path);
    // kept fresh in the background (cfg.every): one tab at a time and only while it's on screen; the other tabs take up
    // its copy, so every tab's search and Dock show the newest list
    if (cfg.every) setInterval(async () => {
      if (document.hidden || cfg.parts) return;
      const kept = await idbGet(st.key);
      if (st.byPart && kept?.rows && kept.at > (st.byPart.get(st.key)?.at || 0)) { st.byPart.set(st.key, { ...kept, rows: index(kept.rows) }); show([st.key]); }
      const lock = `erpFast.auto.${cfg.path}`; let last = 0; try { last = Number(localStorage.getItem(lock)) || 0; } catch { /* no storage */ }
      if (st.loading || Date.now() - last < cfg.every || Date.now() - (kept?.at || 0) < cfg.every) return; // a fresh copy (any tab's) waits
      try { localStorage.setItem(lock, String(Date.now())); } catch { /* no storage */ }
      load();
    }, 30000);
    document.addEventListener("input", (e) => {
      if (st.picking || !here() || !(e.target instanceof HTMLInputElement) || !e.target.matches(cfg.input)) return;
      st.input = e.target; st.query = e.target.value; st.sel = 0;
      load(); draw(); flash();
    }, true);
    document.addEventListener("focusin", (e) => { if (here() && e.target instanceof HTMLInputElement && e.target.matches(cfg.input)) { st.input = e.target; st.query = e.target.value; load(); draw(); } }, true);
    document.addEventListener("focusout", (e) => { if (e.target === st.input) setTimeout(() => { if (document.activeElement !== st.input) close(); }, 0); }, true);
    document.addEventListener("keydown", (e) => {
      if (!st.box || e.target !== st.input) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); st.sel = (st.sel + (e.key === "ArrowDown" ? 1 : -1) + st.hits.length) % Math.max(1, st.hits.length); draw(); }
      else if (e.key === "Enter" && st.hits[st.sel]) { e.preventDefault(); e.stopPropagation(); pick(st.hits[st.sel]); }
      else if (e.key === "Escape") { e.preventDefault(); close(); }
    }, true);
    addEventListener("resize", place); document.addEventListener("scroll", place, { capture: true, passive: true });

    // the page's own requests: its sign-in (kept in memory only, never saved) and, for invoices, which month it shows
    return function seen(u, auth) {
      if (!u.pathname.startsWith(cfg.api)) return;
      if (auth) { const first = !st.auth; st.auth = auth; if (first && (st.error || st.rows)) { st.error = ""; load(); } } // refresh what the saved copy showed
      const key = cfg.key(Object.fromEntries(u.searchParams));
      if (key !== st.key) { st.key = key; st.gen++; st.rows = null; st.byPart = null; st.reading = null; st.total = 0; st.partial = false; st.loading = null; if (st.box) load(); } // another month: its own list
    };
  }

  const fsCss = `
    .erp-fs { ${TOKENS}
      position: fixed; z-index: 2147483001; max-height: min(460px, 60vh); display: flex; flex-direction: column; border-radius: 8px; background: var(--card); color: var(--body);
      font: 400 14px/1.4 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-feature-settings: "cv11", "tnum"; -webkit-font-smoothing: antialiased;
      box-shadow: inset 0 0 0 1px var(--edge), 0 40px 32px rgba(0,0,0,.18), 0 22px 18px rgba(0,0,0,.2), 0 12px 10px rgba(0,0,0,.2), 0 6px 5px rgba(0,0,0,.18), 0 2px 2px rgba(0,0,0,.2);
      transform-origin: top; }
    .erp-fs .head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--hair); font-size: 12px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
    .erp-fs .head::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--bone); flex: none; }
    .erp-fs .head .info { display: contents; }
    .erp-fs .head b { font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--paper); }
    .erp-fs .head button { margin-left: auto; border: 0; background: none; color: var(--muted); font: inherit; letter-spacing: 0; text-transform: none; cursor: pointer; padding: 2px 6px; border-radius: 6px; }
    .erp-fs .head button:hover { color: var(--paper); background: rgba(255,255,255,.04); }
    .erp-fs ul { list-style: none; margin: 0; padding: 4px; overflow: auto; }
    .erp-fs li { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; gap: 4px 12px; align-items: center; padding: 8px 10px; border-radius: 6px; cursor: pointer; }
    .erp-fs .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); }
    .erp-fs .dot.on { background: var(--green); } .erp-fs .dot.iso, .erp-fs .dot.bad { background: var(--red); } .erp-fs .dot.off { background: var(--paper); } /* isolir red, offline white */
    .erp-fs .dot.unk { background: transparent; box-shadow: inset 0 0 0 1.5px #8a8b8a; } /* its router stopped reporting: not known */
    .erp-fs .nm { color: var(--paper); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .erp-fs .nm mark { background: none; color: var(--bone); text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(233,225,220,.4); }
    .erp-fs .us { font: 12px/1.4 "JetBrains Mono", ui-monospace, Menlo, monospace; color: var(--body); }
    .erp-fs .sub { grid-column: 2 / 4; font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .erp-fs .empty { padding: 16px 14px; color: var(--muted); }
    .erp-fs .foot { padding: 8px 14px; border-top: 1px solid var(--hair); font-size: 12px; color: var(--muted); }
    .erp-fs kbd { font: 12px "JetBrains Mono", ui-monospace, monospace; padding: 1px 5px; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--edge); color: var(--body); }
    /* ---- motion, in Faust's language: soft Column curve to arrive, the swap curve to slide, quick to leave ---- */
    .erp-fs { --soft: cubic-bezier(.1, 0, .1, 1); --swap: cubic-bezier(.76, 0, .24, 1); --out: cubic-bezier(.22, 1, .36, 1); animation: none; }
    .erp-fs.opening { animation: erp-fs-open .42s var(--out) both; }
    @keyframes erp-fs-open { from { opacity: 0; clip-path: inset(0 0 100% 0 round 8px); transform: translateY(-6px); filter: blur(2px); }
      to { opacity: 1; clip-path: inset(0 0 0 0 round 8px); transform: none; filter: none; } }
    .erp-fs.out { animation: erp-fs-close .18s cubic-bezier(.4, 0, 1, 1) both; pointer-events: none; }
    @keyframes erp-fs-close { to { opacity: 0; transform: translateY(-4px) scale(.98); filter: blur(1px); } }
    /* the eyebrow types itself in, then keeps a faint blinking block cursor */
    .erp-fs .tw { display: inline-flex; align-items: center; }
    .erp-fs .tw::after { content: ""; width: .5em; height: 1em; margin-left: 3px; background: var(--bone); opacity: .2; animation: erp-fs-blink 1.1s steps(1) infinite; }
    .erp-fs .tw.typing { clip-path: inset(0 100% 0 0); animation: erp-fs-type .55s steps(var(--n)) .08s forwards; }
    @keyframes erp-fs-type { to { clip-path: inset(0 0 0 0); } }
    @keyframes erp-fs-blink { 50% { opacity: 0; } }
    .erp-fs .head b.pop { display: inline-block; animation: erp-fs-pop .32s var(--out); }
    @keyframes erp-fs-pop { from { transform: translateY(3px); opacity: .4; filter: blur(1px); } }
    /* loading, in halftone: a dot-matrix progress track with a bright scan running along it */
    @property --fs-p { syntax: "<percentage>"; inherits: false; initial-value: 0%; }
    @property --fs-a { syntax: "<angle>"; inherits: false; initial-value: 0deg; }
    .erp-fs .bar { flex: none; height: 0; margin: 0 14px; overflow: hidden; position: relative; opacity: 0; transition: height .3s var(--out), opacity .3s;
      background: radial-gradient(circle, rgba(233,225,220,.13) 0 .8px, transparent 1.1px) 0 0 / 4px 9px; }
    .erp-fs .bar.on { height: 9px; margin-top: 6px; opacity: 1; }
    .erp-fs .bar span { position: absolute; inset: 0; --f: 4%; background: radial-gradient(circle, var(--bone) 0 .9px, transparent 1.2px) 0 0 / 4px 9px;
      clip-path: inset(0 calc(100% - var(--f)) 0 0); transition: clip-path .5s var(--out); }
    .erp-fs .bar.on::after { content: ""; position: absolute; inset: 0; background: radial-gradient(circle, #fff 0 1.4px, transparent 1.8px) 0 0 / 4px 9px;
      mask: linear-gradient(90deg, transparent calc(var(--fs-p) - 18%), #000 calc(var(--fs-p) - 4%), transparent var(--fs-p)); animation: erp-fs-scanp 1.6s var(--swap) infinite; }
    @keyframes erp-fs-scanp { from { --fs-p: 0%; } to { --fs-p: 122%; } }
    /* the head dot turns into a tiny dot-matrix radar */
    .erp-fs.busy .head::before, .erp-fs.flash .head::before { width: 11px; height: 11px; border-radius: 0; background: conic-gradient(from var(--fs-a), var(--bone), rgba(233,225,220,.1) 70%, var(--bone));
      mask: radial-gradient(circle, #000 0 1px, transparent 1.3px) 0 0 / 3.67px 3.67px; animation: erp-fs-radar 1s linear infinite; }
    @keyframes erp-fs-radar { to { --fs-a: 360deg; } }
    /* ghost result rows drawn in dots, swept by the scan while the list fills */
    .erp-fs .scan { height: 92px; margin: 12px 14px 4px; flex: none; background: radial-gradient(circle, var(--bone) 0 .9px, transparent 1.2px) 0 0 / 4px 4px;
      mask: linear-gradient(90deg, rgba(0,0,0,.1) calc(var(--fs-p) - 50%), #000 calc(var(--fs-p) - 12%), rgba(0,0,0,.1) var(--fs-p)),
        repeating-linear-gradient(180deg, #000 0 8px, transparent 8px 12px, rgba(0,0,0,.45) 12px 16px, transparent 16px 31px),
        linear-gradient(90deg, #000 55%, rgba(0,0,0,.35) 56% 76%, transparent 77% 82%, rgba(0,0,0,.6) 83%);
      mask-composite: intersect; animation: erp-fs-scanp 1.8s var(--swap) infinite; }
    .erp-fs .scan + .empty { padding-top: 6px; }
    /* a faint band of dots keeps sweeping down behind the rows, slowly when idle, faster while refreshing */
    .erp-fs .body { position: relative; }
    .erp-fs .body::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle, rgba(233,225,220,.22) 0 .9px, transparent 1.2px) 0 0 / 5px 5px;
      mask: linear-gradient(180deg, transparent calc(var(--fs-p) - 30%), #000 calc(var(--fs-p) - 6%), transparent var(--fs-p)); opacity: .6; animation: erp-fs-scanp 4.2s var(--swap) infinite; }
    .erp-fs.busy .body::before { opacity: 1; animation-duration: 2.4s; }
    /* a normal search plays the scan once per burst of typing, over the head line so nothing shifts */
    .erp-fs .head { position: relative; }
    .erp-fs.flash .head::after { content: ""; position: absolute; left: 14px; right: 14px; bottom: -3px; height: 5px; pointer-events: none;
      background: radial-gradient(circle, #fff 0 1.3px, transparent 1.7px) 0 0 / 4px 5px;
      mask: linear-gradient(90deg, transparent calc(var(--fs-p) - 22%), #000 calc(var(--fs-p) - 4%), transparent var(--fs-p)); animation: erp-fs-scanp .75s var(--swap) both; }
    .erp-fs.flash .head::before { animation: erp-fs-radar .75s var(--swap) both; }
    .erp-fs.flash .body::before { opacity: 1; animation: erp-fs-scanp .75s var(--swap) both; }
    .erp-fs .body { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .erp-fs ul { position: relative; }
    /* results rise in one after another; the selection is a pill that slides between them */
    .erp-fs li { position: relative; z-index: 1; background: none !important; transition: transform .1s; }
    .erp-fs li.in { animation: erp-fs-row .45s var(--soft) both; animation-delay: calc(var(--i) * 28ms); }
    @keyframes erp-fs-row { from { opacity: 0; transform: translateY(8px); filter: blur(2px); } }
    .erp-fs li:active { transform: scale(.99); }
    .erp-fs .pill { position: absolute; left: 4px; right: 4px; top: 0; border-radius: 6px; background: var(--raised); opacity: 0;
      transition: transform .1s var(--out), height .1s var(--out), opacity .15s; pointer-events: none; }
    .erp-fs .pill.on { opacity: 1; }
    .erp-fs li.picked { animation: erp-fs-pick .18s ease-out both; }
    @keyframes erp-fs-pick { 40% { background: rgba(233,225,220,.12); } }
    .erp-fs .empty { animation: erp-fs-row .35s var(--soft) both; }
    .erp-fs mark { transition: color .2s; }
    @media (prefers-reduced-motion: reduce) {
      .erp-fs, .erp-fs *, .erp-fs *::before, .erp-fs *::after { animation: none !important; transition: none !important; }
      .erp-fs .scan { --fs-p: 90%; }
      .erp-fs .tw.typing { clip-path: none; }
    }`;

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const searches = [
    // LDN Radius → Pelanggan: all RADIUS customers (no passwords are loaded)
    fastSearch({
      path: "/ldn-radius", api: "/api/admin/ldn-radius/", input: 'input[placeholder*="username PPPoE"]', noun: "customers",
      key: () => "all", pageSize: 500, every: 5 * 60000, ttl: () => 5 * 60000, // online status changes all day: read again every 5 minutes
      url: (key, p, size) => `/api/admin/ldn-radius/customers?page=${p}&pageSize=${size}`,
      total: (j) => j.total || 0, items: (j) => j.customers || [],
      keep: ["username", "nama", "phone", "address", "desa", "kecamatanErp", "district", "router", "paket", "isolir", "online", "expirasi", "isInactive",
        "lat", "lng", "ip", "tglAktif", "ontSerial", "mitra", "customerDocId", "groupname", "rateLimit"], // the Dock shows these, finds neighbours by lat/lng, checks the speed cap
      name: (r) => r.nama, id: (r) => r.username, pick: (r) => r.username,
      hay: (r) => [r.username, r.address, r.desa, r.kecamatanErp, r.district, r.router, r.paket], numbers: (r) => [r.phone],
      dot: (r) => (r.isolir ? "iso" : stuckSince(r) ? "unk" : r.online ? "on" : "off"), sub: (r) => [r.paket, r.desa, r.router, r.phone],
    }),
    // Finance → Invoices: the month the page shows (it follows the month you pick there)
    fastSearch({
      path: "/finance/invoices", api: "/api/finance/invoices/", input: 'input[placeholder*="No. Invoice"]', noun: "invoices",
      key: (q) => { const now = new Date(); return `inv-${q.year || now.getFullYear()}-${q.month || now.getMonth() + 1}`; },
      scope: (key) => { const [, y, m] = key.split("-"); return m === "all" ? `all of ${y}` : `${MONTHS[Number(m) - 1]} ${y}`; },
      // "Semua Bulan" (month=all) is a whole year, ~70,000 invoices: loaded month by month, newest first, each month kept on its own
      parts: (key) => { const [, y, m] = key.split("-"); if (m !== "all") return [key]; const now = new Date(), last = Number(y) === now.getFullYear() ? now.getMonth() + 1 : 12;
        return Array.from({ length: last }, (_, i) => `inv-${y}-${last - i}`); },
      partLabel: (part) => { const [, y, m] = part.split("-"); return `${MONTHS[Number(m) - 1]} ${y}`; },
      // this month and last change (payments come in); older months hardly do, so they're kept a week
      ttl: (part) => { const [, y, m] = part.split("-"), now = new Date(), age = (now.getFullYear() - Number(y)) * 12 + now.getMonth() + 1 - Number(m);
        return age >= 2 ? 7 * 24 * 60 * 60 * 1000 : SEARCH_TTL; }, // months before last: a week
      pageSize: 200, // the most the server gives at once
      url: (key, p, size) => { const [, y, m] = key.split("-"); return `/api/finance/invoices/list?month=${m}&year=${y}&page=${p}&pageSize=${size}`; },
      total: (j) => j.total || 0, items: (j) => j.invoices || [],
      keep: ["invoiceNumber", "winpayTrxId", "customerName", "radiusUsername", "contractNumber", "desa", "kecamatan", "router", "paket", "phone", "amount", "status", "period", "dueDate", "paidDate"],
      name: (r) => r.customerName, id: (r) => r.invoiceNumber, pick: (r) => r.invoiceNumber,
      hay: (r) => [r.invoiceNumber, r.winpayTrxId, r.radiusUsername, r.contractNumber, r.desa, r.kecamatan, r.router, r.paket], numbers: (r) => [r.phone],
      dot: (r) => (/lunas|paid|bayar/i.test(r.status) && !/belum|unpaid/i.test(r.status) ? "on" : /jatuh|overdue|telat|lewat|tunggak/i.test(r.status) ? "bad" : ""),
      sub: (r) => [r.status, rupiah(r.amount), r.period, r.desa, r.radiusUsername],
    }),
  ];

  // ---------- the Dock: a floating button (Alt+K) with customer lookup, pages and tools ----------
  // Everything here reads what this script already keeps in the browser (the LDN customer list, this month's invoices)
  // and pages you've seen in the sidebar. It asks the server only to pay and to work a modem (when you press the
  // buttons), to look modems up (the OLTs' cached ONT lists, every 2 hours when used) and for the outage radar
  // (a 20 KB router feed every 5 minutes, from one ERP tab). "Open in …" goes to the page and fills that page's own search box when it arrives.
  (() => {
    const RECENT = "erpDock.recent", PAGES = "erpDock.pages", PENDING = "erpDock.pending";
    const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
    const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    // a few pages to start with; the sidebar teaches the rest as you browse
    const START = [["/finance/invoices", "Daftar Invoice Pelanggan"], ["/ldn-radius", "LDN Radius (Panel)"], ["/customer-map", "Peta Jaringan Terpadu"],
      ["/ldn-radius/map", "Peta Pelanggan (LDN)"], ["/customers/master", "Master Pelanggan"], ["/marketing/prospective-customers", "Calon Pelanggan"],
      ["/work-orders", "Daftar Tugas Harian (SPK)"], ["/planning", "Pusat Pembuatan SPK"], ["/customers/isolated", "Pelanggan Isolir"], ["/dashboard", "Dasbor"]];
    const SHORTCUTS = [["Invoices", "/finance/invoices", "M3 4h18v16H3zM7 8h10M7 12h10M7 16h6"], ["LDN Pelanggan", "/ldn-radius", "M4 6h16M4 12h16M4 18h10"],
      ["Map Terpadu", "/customer-map", "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"], ["Work Orders", "/work-orders", "M9 11l3 3 8-8M20 12v7H4V5h11"],
      ["Planning", "/planning", "M4 4h16v6H4zM4 14h7v6H4zM15 14h5v6h-5z"], ["Isolir", "/customers/isolated", "M12 3l9 16H3zM12 10v4M12 17h.01"]];

    // ---- data from what's kept ----
    let customers = null, custAt = 0, invoices = null, invKey = "";
    const prep = (rows) => { for (const r of rows) { r._name = fold(r.nama); r._hay = ` ${r._name} ${fold(r.username)} ${fold(r.address)} ${fold(r.desa)} ${fold(r.kecamatanErp)} ${fold(r.router)} ${fold(r.paket)} ${digits(r.phone)} ${fold(r.ip)} ${fold(r.ontSerial)} `;
      r._words = [...new Set(r._hay.trim().split(" ").filter((x) => x.length > 1 && !/^\d+$/.test(x)).map(sound))]; r._sound = ` ${r._words.join(" ")} `; } return rows; };
    // Customers the ERP has but LDN RADIUS doesn't (its master list, 215 on 28 Nov 2026: 40 of them Aktif): the
    // customer list comes from LDN, so they were never found. Once per 12 hours the master list is read (only the
    // fields shown here, ~6 MB) and those missing from LDN are kept, so a search still finds them, marked. Merged
    // duplicates ("Digabung") are left out.
    let outside = null, outsideAt = 0, outsideLoading = null;
    const OUTSIDE_FIELDS = "id,name,desa,kecamatan,router,status,phone,noWa,address,pppoeUsername,radiusUsername,radiusRouter,radiusPlanName,ontSerialNumber,radiusSyncedAt";
    const tsOf = (v) => (v?.seconds ? v.seconds * 1000 : v ? Date.parse(v) || 0 : 0);
    function outsideRefresh() {
      return (outsideLoading ||= (async () => {
        if (!customers?.length) return;
        const j = await api(`/api/pg-read/customers?limit=50000&fields=${OUTSIDE_FIELDS}`);
        const ids = new Set(customers.map((r) => r.customerDocId).filter(Boolean)), us = new Set(customers.map((r) => lower(r.username)));
        const rows = (j.data || []).filter((c) => c.status !== "Digabung" && !ids.has(c.id) && !us.has(lower(c.pppoeUsername || c.radiusUsername || "")))
          .map((c) => ({ username: c.pppoeUsername || c.radiusUsername || "", nama: c.name || "", phone: c.phone || c.noWa || "", address: c.address || "", desa: c.desa || "",
            kecamatanErp: c.kecamatan || "", router: c.radiusRouter || c.router || "", paket: c.radiusPlanName || "", ontSerial: c.ontSerialNumber || "", customerDocId: c.id,
            isolir: c.status === "Terisolir", online: false, outside: c.status || "no status", syncedAt: tsOf(c.radiusSyncedAt) }));
        const v = { at: Date.now(), rows }; await idbPut("outside", v); outside = prep(rows); outsideAt = v.at;
      })().catch(() => {}).finally(() => { outsideLoading = null; }));
    }
    async function data() {
      const kept = await idbGet("all");
      if (kept?.rows && kept.at !== custAt) { customers = prep(kept.rows); custAt = kept.at; }
      if (!outside) { const o = await idbGet("outside"); if (o?.rows) { outside = prep(o.rows); outsideAt = o.at; } }
      if (customers && Date.now() - outsideAt > 12 * 3600000 && !outsideLoading) outsideRefresh().then(() => { if (panel && view.q) drawBody(); });
      const now = new Date(), key = `inv-${now.getFullYear()}-${now.getMonth() + 1}`;
      if (key !== invKey || !invoices) { const k = await idbGet(key); if (k?.rows) { invoices = k.rows; invKey = key; } }
    }
    let findMemo = null; // what the last full search found (see narrows)
    function findCustomers(q, max = 6) {
      if (!customers) return [];
      const words = fold(q).split(" ").filter(Boolean), num = digits(q); if (!words.length) return [];
      const narrowed = !!findMemo && findMemo.rows === customers && narrows(findMemo, words, num), pool = narrowed ? findMemo.all : customers;
      const sounds = words.map(sound), out = [], seen = new Set();
      for (const r of pool) {
        let score = -1;
        if (num.length >= 6 && r._hay.includes(num)) score = 0;
        else if (words.every((w) => r._hay.includes(w))) score = r._name.startsWith(words.join(" ")) ? 0 : words.every((w) => r._name.includes(w)) ? 1 : 2;
        else if (words.every((w, i) => r._hay.includes(w) || (w.length >= 4 && r._sound.includes(" " + sounds[i])))) score = 3;
        if (score >= 0) { out.push([score, r]); seen.add(r); }
      }
      const full = out.length < 3;
      if (full) for (const r of pool) {
        if (seen.has(r)) continue;
        if (words.every((w, i) => r._hay.includes(w) || (w.length >= 4 && fuzzyHit(sounds[i], r._words, w.length >= 9 ? 2 : 1)))) out.push([4, r]);
      }
      if (full) findMemo = { words, num, rows: customers, all: out.map((x) => x[1]) }; else if (!narrowed) findMemo = null;
      // then the ERP's customers missing from LDN (marked on the result), after every LDN match
      if (out.length < max && outside?.length) for (const r of outside) {
        if ((num.length >= 6 && r._hay.includes(num)) || words.every((w, i) => r._hay.includes(w) || (w.length >= 4 && r._sound.includes(" " + sounds[i])))) out.push([5, r]);
      }
      return out.sort((a, b) => a[0] - b[0] || (a[1]._name < b[1]._name ? -1 : 1)).slice(0, max).map((x) => x[1]);
    }
    const pages = () => { const m = new Map(START); for (const [h, t] of Object.entries(ls.get(PAGES, {}))) m.set(h, t); return [...m]; };
    function findPages(q, max = 5) {
      const words = fold(q).split(" ").filter(Boolean); if (!words.length) return [];
      return pages().map(([h, t]) => { const hay = ` ${fold(t)} ${fold(h)} `; const ok = words.every((w) => hay.includes(w)); return ok ? [fold(t).startsWith(words[0]) ? 0 : 1, h, t] : null; })
        .filter(Boolean).sort((a, b) => a[0] - b[0] || a[2].length - b[2].length).slice(0, max).map(([, h, t]) => ({ h, t }));
    }
    // learn the pages from the sidebar as they show up
    const learn = () => { const m = ls.get(PAGES, {}); let n = 0;
      for (const a of document.querySelectorAll('a[href^="/"]')) { const t = a.innerText.trim().replace(/\s+/g, " "); const h = a.getAttribute("href");
        if (!t || t.length > 60 || /^\d|^CTR-/.test(t) || h.includes("?") || m[h] === t) continue; m[h] = t; n++; }
      if (n) ls.set(PAGES, m); };

    // ---- going somewhere and filling its search ----
    const OPEN_TOOL = "erpFast.openTool";
    function go(path, fill) {
      if (fill) sessionStorage.setItem(PENDING, JSON.stringify({ path, ...fill, at: Date.now() }));
      close();
      if (location.pathname === path) return void runPending();
      if (window.next?.router?.push) window.next.router.push(path); else location.assign(path);
    }
    const press = (el) => { for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(new (t.startsWith("pointer") ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, button: 0 })); };
    function runPending() {
      let p; try { p = JSON.parse(sessionStorage.getItem(PENDING)); } catch { return; }
      if (!p || location.pathname !== p.path) return;
      if (Date.now() - p.at > 30000) return void sessionStorage.removeItem(PENDING);
      if (p.tab) { // a tab inside the page (LDN: Pelanggan)
        const tab = [...document.querySelectorAll('button[role="tab"], button')].find((b) => b.innerText.trim() === p.tab && b.parentElement?.innerText.includes(p.tabNear || ""));
        if (tab && tab.getAttribute("aria-selected") !== "true") { press(tab); return void setTimeout(runPending, 400); }
      }
      const input = [...document.querySelectorAll("input")].find((i) => (p.input ? i.matches(p.input) : /cari|search/i.test(i.placeholder || "") && !/modul|menu/i.test(i.placeholder || "")));
      if (!input) return void setTimeout(runPending, 400);
      sessionStorage.removeItem(PENDING);
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      set.call(input, p.value); input.dispatchEvent(new Event("input", { bubbles: true })); input.scrollIntoView({ block: "center" });
    }
    const openIn = {
      ldn: (r) => go("/ldn-radius", { tab: "Pelanggan", tabNear: "Per Desa", input: 'input[placeholder*="username PPPoE"]', value: r.username }),
      invoices: (r) => go("/finance/invoices", { input: 'input[placeholder*="No. Invoice"]', value: r.username }),
      map: (r) => go("/customer-map", { input: 'input[placeholder*="Cari nama"]', value: r.nama }),
      master: (r) => go("/customers/master", { value: r.nama }),
    };

    // ---- nearby ----
    const num = (v) => { const x = parseFloat(v); return Number.isFinite(x) && x !== 0 ? x : null; };
    const metres = (a, b) => { const R = 6371000, t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
    const where = (r) => { const lat = num(r.lat), lng = num(r.lng); return lat && lng ? { lat, lng } : null; };
    function nearby(r, radius) {
      const c = where(r); if (!c || !customers) return null;
      const dLat = radius / 111000, dLng = radius / (111000 * Math.cos(c.lat * Math.PI / 180)), out = [];
      for (const x of customers) { if (x === r) continue; const p = where(x); if (!p || Math.abs(p.lat - c.lat) > dLat || Math.abs(p.lng - c.lng) > dLng) continue;
        const d = metres(c, p); if (d <= radius) out.push({ r: x, d, p }); }
      return { c, list: out.sort((a, b) => a.d - b.d) };
    }
    const state = (r) => (r.isolir ? "iso" : stuckSince(r) ? "unk" : r.online ? "on" : "off");

    // ---- drawing ----
    let fab = null, panel = null, corner = null, view = { q: "", sel: 0, card: null, radius: 300 }, items = [];
    let dockWas = null; // where the Dock was when it closed: { v: view, at, top: scroll }
    const css = `
      .erp-chat, .jg-pill { ${TOKENS} }
      .erp-dock, .erp-dock-fab { ${TOKENS} --soft: cubic-bezier(.1, 0, .1, 1); --out: cubic-bezier(.22, 1, .36, 1);
        font: 400 14px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; font-feature-settings: "cv11", "tnum"; -webkit-font-smoothing: antialiased; }
      .erp-dock-fab { position: fixed; z-index: 2147483002; width: 48px; height: 48px; border-radius: 12px; border: 0; cursor: pointer; display: grid; place-items: center;
        background: var(--card); color: var(--bone); box-shadow: inset 0 0 0 1px var(--edge), 0 12px 24px rgba(0,0,0,.35), 0 2px 4px rgba(0,0,0,.3);
        transition: transform .25s var(--out), box-shadow .25s var(--out); animation: erp-dock-in .6s var(--soft) both; }
      .erp-dock-fab:hover { transform: translateY(-2px); box-shadow: inset 0 0 0 1px #696a68, 0 16px 28px rgba(0,0,0,.4), 0 2px 4px rgba(0,0,0,.3); }
      .erp-dock-fab:active { transform: scale(.94); }
      .erp-dock-fab:focus-visible { outline: 2px solid var(--blue); outline-offset: 3px; }
      .erp-dock-fab svg { width: 22px; height: 22px; transition: transform .35s var(--out), opacity .2s; }
      .erp-dock-fab[aria-expanded="true"] svg.open { transform: rotate(90deg) scale(.6); opacity: 0; } .erp-dock-fab svg.x { position: absolute; transform: rotate(-90deg) scale(.6); opacity: 0; }
      .erp-dock-fab[aria-expanded="true"] svg.x { transform: none; opacity: 1; }
      @keyframes erp-dock-in { from { opacity: 0; transform: translateY(12px) scale(.9); filter: blur(2px); } }
      .erp-dock { position: fixed; z-index: 2147483002; width: min(440px, calc(100vw - 32px)); max-height: min(640px, calc(100vh - 120px)); display: flex; flex-direction: column;
        border-radius: 10px; background: var(--card); color: var(--body); overflow: hidden; transform-origin: bottom right;
        box-shadow: inset 0 0 0 1px var(--edge), 0 40px 32px rgba(0,0,0,.18), 0 22px 18px rgba(0,0,0,.2), 0 12px 10px rgba(0,0,0,.2), 0 6px 5px rgba(0,0,0,.18), 0 2px 2px rgba(0,0,0,.2);
        animation: erp-dock-fade .12s var(--out) both; }
      @keyframes erp-dock-fade { from { opacity: 0; transform: translateY(4px); } }
      .erp-dock.erp-dock-inline { position: relative; z-index: auto; width: auto; max-height: none; margin: 8px 12px; padding: 10px 12px 2px; border-radius: 8px; box-shadow: inset 0 0 0 1px var(--edge); animation: none; flex-shrink: 0; }
      .erp-dock-inline .answer { margin: 0; padding: 0; background: none; box-shadow: none; }
      .erp-dock-inline .answer .reply { display: none; } .erp-dock-inline.open .answer .reply { display: block; }
      .erp-dock-inline .quick { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 0 10px; border-top: 1px solid var(--hair); }
      .erp-dock-inline .quick .qlabel { font-size: 12px; color: var(--muted); margin-right: 2px; }
      .erp-dock-inline .quick .chip { min-height: 28px; padding: 0 10px; font-size: 12.5px; } .erp-dock-inline .quick .chip.done { box-shadow: inset 0 0 0 1px var(--green); color: var(--green); }
      .erp-dock-inline .quick .mine { display: inline-flex; align-items: center; } .erp-dock-inline .quick .mine .x { border: 0; background: none; color: var(--muted); cursor: pointer; padding: 0 4px; font-size: 14px; }
      .erp-dock-inline .quick .mine .x:hover { color: var(--paper); } .erp-dock-inline .quick .add { color: var(--muted); }
      .erp-dock-inline .answer .actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
      .erp-dock.out { animation: erp-dock-fade .1s cubic-bezier(.5, 0, .75, 0) reverse both; pointer-events: none; }
      /* The Dock opens hundreds of times a shift, so it just fades in (120 ms). The halftone wave is kept for one moment
         only: the map going full screen. The mask goes once that animation ends (ht-done). */
      .erp-dock.erp-dock-full:not(.ht-done) {
        mask: radial-gradient(circle at var(--ox, 100%) var(--oy, 100%), #000 calc(var(--ht-w) - 56px), transparent calc(var(--ht-w) - 55px)) 0 0 / 100% 100% no-repeat,
          radial-gradient(circle, #000 1.6px, transparent 2.2px) 0 0 / 6px 6px,
          radial-gradient(circle at var(--ox, 100%) var(--oy, 100%), #000 calc(var(--ht-w) - 8px), transparent var(--ht-w)) 0 0 / 100% 100% no-repeat;
        mask-composite: add, intersect; }
      .erp-dock.erp-dock-full { --ox: 50%; --oy: 50%; }
      @keyframes erp-ht-open-full { from { --ht-w: 0px; } to { --ht-w: 1500px; } }

      .erp-dock .top { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border-bottom: 1px solid var(--hair); }
      .erp-dock .top svg { width: 16px; height: 16px; color: var(--muted); flex: none; }
      .erp-dock .top input { flex: 1; min-width: 0; height: 32px; border: 0; outline: 0; background: none; color: var(--paper); font: inherit; font-size: 15px; }
      .erp-dock .top input::placeholder { color: var(--muted); }
      .erp-dock .shut { display: grid; place-items: center; width: 32px; height: 32px; margin-right: -6px; border: 0; border-radius: 8px; background: none; color: var(--muted); cursor: pointer; }
      .erp-dock .shut:hover { background: var(--raised); color: var(--paper); } .erp-dock .shut[aria-pressed="true"] { color: var(--paper); } .erp-dock .shut svg { width: 16px; height: 16px; }
      .erp-dock kbd { font: 12px "JetBrains Mono", ui-monospace, monospace; padding: 1px 5px; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--edge); color: var(--body); }
      .erp-dock .scroll { overflow: auto; padding: 6px 6px 10px; }
      .erp-dock .eyebrow { display: flex; align-items: center; gap: 8px; margin: 10px 10px 6px; font-size: 12px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
      .erp-dock .eyebrow::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--bone); }
      .erp-dock .eyebrow b { font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--paper); }
      .erp-dock .item { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; width: 100%; padding: 8px 10px; border: 0; border-radius: 6px;
        background: none; color: var(--body); font: inherit; text-align: left; cursor: pointer; }
      .erp-dock .item[aria-selected="true"], .erp-dock .item:hover { background: var(--raised); }
      .erp-dock .item .t { color: var(--paper); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erp-dock .item .r { font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); }
      .erp-dock .item .r.late { color: var(--red-ink); } .erp-dock .note.nt-split { margin: 14px 12px 6px; padding-top: 10px; border-top: 1px solid var(--hair); } /* past the SLA: the lighter red, readable as small text on the dark panel; the split: the backlog the KPI ignores */
      .erp-dock .item .s { grid-column: 2 / 4; font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erp-dock .item svg { width: 16px; height: 16px; color: var(--muted); }
      .erp-dock .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); justify-self: center; }
      .erp-dock .dot.on { background: var(--green); box-shadow: 0 0 0 3px rgba(85,188,130,.15); }
      .erp-dock .dot.unk { background: transparent; box-shadow: inset 0 0 0 1.5px var(--muted); }
      .erp-dock .dot.iso, .erp-dock .dot.bad { background: var(--red); box-shadow: 0 0 0 3px rgba(241,38,20,.15); }
      .erp-dock .dot.outside { background: transparent; box-shadow: inset 0 0 0 1.5px var(--amber); }
      .erp-dock .outside-note { margin: 0 0 12px; padding: 8px 10px; border-radius: 6px; background: var(--raised); box-shadow: inset 3px 0 0 var(--amber); color: var(--paper); font-size: 13px; line-height: 1.5; }
      .erp-dock .dot.off { background: var(--paper); } /* online green, isolir red, offline white, as on the maps */
      .erp-dock .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 0 6px; }
      .erp-dock .tile { display: grid; justify-items: start; gap: 8px; padding: 12px; border: 0; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair);
        color: var(--paper); font: inherit; font-size: 13px; font-weight: 500; text-align: left; cursor: pointer; transition: box-shadow .2s, transform .15s var(--out); }
      .erp-dock .tile:hover, .erp-dock .tile[aria-selected="true"] { box-shadow: inset 0 0 0 1px #696a68; transform: translateY(-1px); }
      .erp-dock .tile svg { width: 18px; height: 18px; color: var(--bone); }
      .erp-dock .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 0 6px; }
      .erp-dock .stat { padding: 10px 12px; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .stat b { display: block; font-size: 20px; font-weight: 500; letter-spacing: -.01em; color: var(--paper); font-variant-numeric: tabular-nums; }
      .erp-dock .stat span { font-size: 12px; color: var(--muted); }
      .erp-dock .stat.on b { color: var(--green); } .erp-dock .stat.iso b, .erp-dock .stat.bad b { color: var(--red-ink); }
      .erp-dock .note { margin: 8px 10px; font-size: 12px; color: var(--muted); }
      /* the customer card */
      .erp-dock .card { padding: 4px 8px 8px; }
      .erp-dock .back { border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; cursor: pointer; padding: 4px 4px 8px; }
      .erp-dock .back:hover { color: var(--paper); }
      .erp-dock .who { display: flex; align-items: center; gap: 10px; padding: 0 4px; }
      .erp-dock .who h3 { margin: 0; font-size: 18px; font-weight: 500; letter-spacing: -.01em; color: var(--paper); line-height: 1.25; }
      .erp-dock .pill { display: inline-flex; align-items: center; gap: 6px; padding: 1px 8px; border-radius: 999px; background: rgba(255,255,255,.05); font-size: 12px; color: var(--body); white-space: nowrap; }
      .erp-dock .facts { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 6px 12px; margin: 12px 4px; font-size: 13px; }
      .erp-dock .facts dt { color: var(--muted); } .erp-dock .facts dd { margin: 0; color: var(--paper); overflow-wrap: anywhere; }
      .erp-dock .mono { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 12px; }
      .erp-dock .copy { margin-left: 6px; border: 0; background: none; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; padding: 0 4px; border-radius: 4px; }
      .erp-dock .copy:hover { color: var(--paper); background: var(--raised); }
      .erp-dock .actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 4px 12px; }
      .erp-dock .nt-auto { margin: 14px 6px 8px; padding-top: 10px; border-top: 1px solid var(--hair); } .erp-dock .nt-auto summary { cursor: pointer; }
      .erp-dock .nt-auto p { margin: 8px 0; } .erp-dock .nt-auto .eyebrow { margin: 12px 0 4px; } .erp-dock .actions .more-t { color: var(--muted); }
      .erp-dock .btn { height: 32px; padding: 0 12px; border: 0; border-radius: 8px; background: none; color: var(--paper); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
        box-shadow: inset 0 0 0 1px var(--edge); transition: box-shadow .2s, transform .1s; text-decoration: none; display: inline-flex; align-items: center; }
      .erp-dock .btn:hover { box-shadow: inset 0 0 0 1px #696a68; } .erp-dock .btn:active { transform: scale(.97); }
      .erp-dock .btn.primary { background: var(--bone); color: var(--canvas); box-shadow: 0 1px 3px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.5); }
      .erp-dock .btn:focus-visible, .erp-dock .item:focus-visible, .erp-dock .tile:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
      .erp-dock .seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .seg button { height: 26px; padding: 0 10px; border: 0; border-radius: 6px; background: none; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; }
      .erp-dock .seg button[aria-pressed="true"] { background: var(--raised); color: var(--paper); }
      .erp-dock .near { margin: 4px; padding: 12px; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .near .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .erp-dock canvas { display: block; width: 100%; height: 170px; margin: 10px 0 6px; }
      .erp-dock .map { position: relative; height: 340px; margin: 10px 0 6px; border-radius: 8px; overflow: hidden; background: #0f1214; box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .map { cursor: grab; touch-action: none; user-select: none; overflow: clip; } /* clip, not hidden: a hidden box can still be scrolled (by focus or the share panel), sliding the strip and legend away */ .erp-dock .map.panning { cursor: grabbing; } .erp-dock .map.panning .mdot { pointer-events: none; }
      .erp-dock .map .tiles { position: absolute; inset: 0; pointer-events: none; }
      .erp-dock .tbar { height: 6px; border-radius: 3px; background: var(--raised); overflow: hidden; margin: 0 0 10px; }
      .erp-dock .tbar span { display: block; height: 100%; background: var(--green); border-radius: 3px; transition: width .4s cubic-bezier(.22,1,.36,1); }
      .erp-dock .tbar.full span { background: #e0b04f; }
      .erp-dock .tbar.busy span { background: var(--amber); }
      .erp-dock .path .tbar.full span { background: var(--red); }
      .erp-dock .ralert .reach { display: block; margin-top: 4px; color: var(--paper); font-size: 12px; }
      .erp-dock .pubrow { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; } .erp-dock .pubrow .field { width: 170px; padding: 4px 8px; }
      .erp-dock .answer .verdict { display: grid; gap: 4px; } .erp-dock .answer .verdict b { font-weight: 600; font-size: 14px; }
      .erp-dock .answer .step { margin: 0 0 8px; color: var(--paper); font-size: 13px; }
      .erp-dock .answer .reply { margin: 0 0 8px; padding: 8px 10px; border-radius: 6px; border: 1px solid #2a2e30; color: var(--muted); font-size: 12.5px; line-height: 1.5; white-space: pre-wrap; }
      .erp-dock a.peak { color: inherit; text-decoration: none; } .erp-dock a.peak:hover b { text-decoration: underline; }
      .erp-dock .peak { display: grid; gap: 4px; padding: 8px 6px 10px; border-bottom: 1px solid #1d2022; font-size: 13px; } .erp-dock .peak b { font-weight: 500; color: var(--paper); } .erp-dock .peak > span { color: var(--muted); font-size: 12px; }
      .erp-dock .hours .hrow { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 2px; } .erp-dock .hours i { height: 10px; border-radius: 2px; background: var(--raised); }
      .erp-dock .hours i.ok { background: rgba(85, 188, 130, var(--v)); } .erp-dock .hours i.busy { background: var(--amber); } .erp-dock .hours i.full { background: var(--red); }
      .erp-dock .hours .hax { display: flex; justify-content: space-between; margin-top: 2px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
      .erp-dock .chain { display: grid; gap: 0; margin: 0 0 8px; font-size: 13px; }
      .erp-dock .chain .hop { display: grid; grid-template-columns: 12px minmax(0, auto) minmax(0, 1fr); align-items: center; gap: 8px; padding: 4px 0; }
      .erp-dock .chain .hop b { color: var(--paper); font-weight: 500; overflow-wrap: anywhere; } .erp-dock .chain .n { color: var(--muted); font-size: 12px; }
      .erp-dock .chain .lnk { display: grid; gap: 4px; margin: 0 0 0 5px; padding: 4px 0 6px 14px; border-left: 1.5px solid #2a2e30; color: var(--muted); font-size: 12px; }
      .erp-dock .chain .lnk .tbar { margin: 0; height: 4px; max-width: 220px; } .erp-dock .chain .lnk.dead { border-left: 1.5px dashed var(--red); color: #f6b3ab; }
      .erp-dock .map .tiles img { position: absolute; width: 256px; height: 256px; max-width: none; pointer-events: none; user-select: none; }
      @property --ht-r { syntax: "<length>"; inherits: false; initial-value: 6px; }
      @property --ht-w { syntax: "<length>"; inherits: false; initial-value: 9000px; }
      @property --ht-p { syntax: "<percentage>"; inherits: false; initial-value: 200%; }
      .erp-dock .map .tiles.ht-wait { opacity: 0; }
      .erp-dock .map .tiles.ht-in, .erp-dock .map .tiles.ht-out { --ht-mask: radial-gradient(circle, #000 var(--ht-r), transparent calc(var(--ht-r) + .7px)) 0 0 / 7px 7px; -webkit-mask: var(--ht-mask); mask: var(--ht-mask); }
      .erp-dock .map .tiles.ht-in { animation: erp-ht-in .5s var(--out) both; } .erp-dock .map .tiles.ht-out { animation: erp-ht-out .42s cubic-bezier(.5, 0, .75, 0) both; }
      @keyframes erp-ht-in { from { --ht-r: 0px; } to { --ht-r: 5.2px; } } @keyframes erp-ht-out { from { --ht-r: 5.2px; } to { --ht-r: 0px; opacity: .4; } }
      .erp-dock .map .tiles.ghost { transform-origin: 0 0; transition: transform .38s var(--out); will-change: transform; }
      .erp-dock .map .ht-load { position: absolute; inset: 0; pointer-events: none; transition: opacity .4s var(--soft);
        background: radial-gradient(circle, rgba(233,225,220,.07) 0 1px, transparent 1.5px) 0 0 / 8px 8px; }
      .erp-dock .map .ht-load::after { content: ""; position: absolute; inset: 0; background: radial-gradient(circle, rgba(233,225,220,.34) 0 1.3px, transparent 1.8px) 0 0 / 8px 8px;
        -webkit-mask: radial-gradient(circle at 50% 50%, transparent calc(var(--ht-w) - 110px), #000 calc(var(--ht-w) - 40px), transparent var(--ht-w));
        mask: radial-gradient(circle at 50% 50%, transparent calc(var(--ht-w) - 110px), #000 calc(var(--ht-w) - 40px), transparent var(--ht-w)); animation: erp-ht-sonar 1.6s cubic-bezier(.3, 0, .2, 1) infinite; }
      .erp-dock .map .ht-load.gone { opacity: 0; }
      @keyframes erp-ht-sonar { from { --ht-w: 0px; } to { --ht-w: 520px; } }
      .erp-dock .map.still .mdot { animation: none; }
      .erp-dock .map .tiles img { filter: invert(1) hue-rotate(180deg) brightness(.78) contrast(.92) saturate(.35); } /* OSM's light map, made dark */
      .erp-dock .map.sat .tiles img, .erp-dock .map.carto .tiles img { filter: none; } .erp-dock .map.sat .tiles img { filter: brightness(.8) saturate(.9); }
      .erp-dock .keyrow { display: flex; gap: 6px; align-items: center; margin: 0 0 8px; font-size: 12px; color: var(--muted); } .erp-dock .keyrow .field { height: 30px; flex: 1; }
      .erp-dock .mdot.pon { box-shadow: 0 0 0 2px var(--bone); }
      .erp-dock .map .basemap { position: absolute; bottom: 20px; right: 8px; z-index: 4; background: rgba(9,11,12,.88); }
      .erp-dock .ponbox { margin: 2px 0 8px; } .erp-dock .ponbox .note { margin: 4px 10px 8px; }
      .erp-dock .ponrow { margin-top: 4px; box-shadow: inset 0 0 0 1px var(--hair); }
      /* the map's extra layers: villages with their team, lines to the nearest FAT/ODP with its down/all count, a ring on
         customers who keep reconnecting, a pulse on fresh drops, the replay slider, the copied-spot pin */
      .erp-dock .map .vlbl { position: absolute; transform: translate(-50%, -50%); text-align: center; pointer-events: none; white-space: nowrap; font: 600 12px/1.25 Inter, system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; color: rgba(233,225,220,.62); text-shadow: 0 1px 2px #000, 0 0 3px #000; }
      .erp-dock .map .vlbl small { display: block; font-size: 12px; font-weight: 500; letter-spacing: 0; text-transform: none; color: rgba(170,200,255,.8); }
      .erp-dock .map svg.links { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; } .erp-dock .map svg.links line { stroke: rgba(239,239,237,.4); stroke-width: 1; }
      .erp-dock .map .fcnt { position: absolute; z-index: 2; height: 16px; padding: 0 5px; border-radius: 3px; background: rgba(9,11,12,.92); color: var(--paper); font: 700 12px/16px Inter, system-ui, sans-serif; pointer-events: none; box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .map .fcnt.bad { background: var(--red); color: #fff; box-shadow: none; }
      .erp-dock .mdot.on.sg-warn { box-shadow: 0 0 0 2px var(--amber); } .erp-dock .mdot.on.sg-none { opacity: .45; }
      .erp-dock .map svg.links line.up { stroke: rgba(239,239,237,.38); stroke-dasharray: 3 3; } .erp-dock .map svg.links line.dn { stroke: rgba(239,239,237,.8); stroke-width: 1.5; stroke-dasharray: 3 3; }
      .erp-dock .map .fcnt.calm { color: var(--muted); }
      .erp-dock .map svg.links line.known { stroke-dasharray: none; }
      .erp-dock .legend i.k.sgwarn { background: var(--green); box-shadow: 0 0 0 2px var(--amber); } .erp-dock .legend i.k.sgnone { background: var(--green); opacity: .45; }
      .erp-dock .mdot.age-d { opacity: .75; } .erp-dock .map .mdot.age-w { opacity: .5; width: 10px; height: 10px; margin: -5px 0 0 -5px; }
      .erp-dock .map .mrx.age { color: var(--paper); } .erp-dock .map .mrx.age.age-d { color: var(--body); } .erp-dock .map .mrx.age.age-w { color: var(--muted); }
      .erp-dock .map svg.way { position: absolute; left: 0; top: 0; pointer-events: none; overflow: visible; } .erp-dock .map svg.way polyline { fill: none; stroke-width: 2.5; stroke-dasharray: 8 5; stroke-linecap: round; }
      .erp-dock .map svg.way rect { stroke: var(--canvas); stroke-width: 1.5; }
      .erp-dock .map svg.way.ok polyline { stroke: var(--green); } .erp-dock .map svg.way.ok rect { fill: var(--green); } .erp-dock .map svg.way.warn polyline { stroke: var(--amber); } .erp-dock .map svg.way.warn rect { fill: var(--amber); }
      .erp-dock .map svg.way.net polyline { stroke: var(--red); } .erp-dock .map svg.way.net rect { fill: var(--red); } .erp-dock .map svg.way.off polyline, .erp-dock .map svg.way.unk polyline { stroke: var(--muted); } .erp-dock .map svg.way.off rect, .erp-dock .map svg.way.unk rect { fill: var(--muted); }
      .erp-dock .map .uptag { position: absolute; z-index: 2; transform: translate(-50%, -150%); padding: 1px 6px; border-radius: 3px; background: rgba(9,11,12,.92); font: 600 12px/15px Inter, system-ui, sans-serif; white-space: nowrap; pointer-events: none; }
      .erp-dock .map .uptag.ok { color: var(--green); } .erp-dock .map .uptag.warn { color: var(--amber); } .erp-dock .map .uptag.net { color: var(--red-ink); } .erp-dock .map .uptag.off, .erp-dock .map .uptag.unk { color: var(--body); }
      .erp-dock .map .brief .bw { margin-top: 2px; font-size: 12px; } .erp-dock .map .brief .bw.ok { color: var(--green); } .erp-dock .map .brief .bw.warn { color: var(--amber); } .erp-dock .map .brief .bw.net { color: var(--red-ink); } .erp-dock .map .brief .bw.off, .erp-dock .map .brief .bw.unk { color: var(--muted); }
      .erp-dock .map .legend .k.way { width: 12px; height: 0; border-radius: 0; border-top: 2px dashed var(--green); background: none; } .erp-dock .map .legend .k.age { width: 12px; height: 8px; border-radius: 2px; background: rgba(239,239,237,.5); }
      .erp-dock .mdot.unst { outline: 2px dashed var(--amber); outline-offset: 2px; }
      .erp-dock .mdot.fresh::after { content: ""; position: absolute; inset: -7px; border-radius: 50%; border: 2px solid rgba(239,239,237,.8); animation: erp-fresh 1.6s var(--out) infinite; pointer-events: none; }
      @keyframes erp-fresh { from { transform: scale(.55); opacity: .9; } to { transform: scale(1.6); opacity: 0; } }
      @media (prefers-reduced-motion: reduce) { .erp-dock .mdot.fresh::after { animation: none; opacity: .7; } }
      .erp-dock .map .legend .k.link { width: 10px; height: 1px; border-radius: 0; background: rgba(239,239,237,.6); } .erp-dock .map .legend .k.unst { background: var(--green); outline: 1.5px dashed var(--amber); outline-offset: 1px; }
      .erp-dock .map .legend .k.fresh { background: var(--paper); box-shadow: 0 0 0 1px var(--canvas), 0 0 0 2.5px rgba(239,239,237,.7); }
      .erp-dock .map .brief .replay { display: flex; align-items: center; gap: 8px; margin-top: 5px; pointer-events: auto; font-size: 12px; color: var(--body); }
      .erp-dock .map .brief .replay span { flex: none; min-width: 128px; font-variant-numeric: tabular-nums; } .erp-dock .map .brief .replay input { flex: 1; min-width: 0; accent-color: var(--bone); cursor: pointer; }
      .erp-dock .map .brief.replaying { box-shadow: inset 0 0 0 1px var(--amber); } .erp-dock .map .brief.replaying .replay span { color: var(--amber); }
      .erp-dock .map .mpin { position: absolute; z-index: 5; transform: translate(-50%, calc(-100% - 8px)); padding: 3px 7px; border-radius: 4px; background: var(--bone); color: var(--canvas); font: 600 12px/1.3 Inter, system-ui, sans-serif; white-space: nowrap; pointer-events: none; max-width: 90%; overflow: hidden; text-overflow: ellipsis; }
      .erp-dock .map .mpin::after { content: ""; position: absolute; left: 50%; bottom: -8px; width: 2px; height: 8px; margin-left: -1px; background: var(--bone); }
      .erp-dock .map .pan { position: absolute; inset: 0; will-change: transform; } .erp-dock .map .bgdots { position: absolute; pointer-events: none; }
      .erp-dock .map .ring { position: absolute; border-radius: 50%; box-shadow: inset 0 0 0 1.5px rgba(233,225,220,.7); pointer-events: none; }
      .erp-dock .map .ring.half { box-shadow: none; border: 1px dashed rgba(233,225,220,.45); }
      .erp-dock .mdot { position: absolute; width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px; padding: 0; border: 1.5px solid rgba(7,9,11,.9); border-radius: 50%; background: var(--green); cursor: pointer;
        transition: transform .12s var(--out), box-shadow .12s; animation: erp-dock-pop .35s var(--out) backwards; animation-delay: var(--d, 0ms); }
      /* isolir red, offline white (the ring says why: red for a cut fibre, dashed for no power), online green */
      .erp-dock .mdot.on { background: var(--green); } .erp-dock .mdot.iso { background: var(--red); border-color: rgba(255,255,255,.9); } .erp-dock .mdot.weak { background: var(--amber); }
      .erp-dock .mdot.los, .erp-dock .mdot.pwr, .erp-dock .mdot.off, .erp-dock .mdot.weak, .erp-dock .mdot.iso { width: 13px; height: 13px; margin: -6.5px 0 0 -6.5px; border: 2px solid rgba(255,255,255,.9); }
      .erp-dock .mdot.off, .erp-dock .mdot.los, .erp-dock .mdot.pwr { background: var(--paper); border-color: rgba(7,9,11,.9); }
      .erp-dock .mdot.los { border: 2.5px solid var(--red); } .erp-dock .mdot.pwr { border: 2px dashed var(--muted); }
      .erp-dock .map .asset { position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; background: var(--blue); box-shadow: 0 0 0 1.5px var(--canvas); pointer-events: none; }
      .erp-dock .map .asset i, .erp-dock .map .fault i { position: absolute; left: 11px; top: -4px; font: 500 12px/1 Inter, system-ui, sans-serif; font-style: normal; color: rgba(170,200,255,.95); white-space: nowrap; text-shadow: 0 1px 2px #000, 0 0 3px #000; }
      .erp-dock .map .fault { position: absolute; width: 32px; height: 32px; margin: -16px 0 0 -16px; border-radius: 50%; border: 2.5px dashed var(--red); pointer-events: none; animation: erp-fault 2s var(--soft) infinite; }
      .erp-dock .map .fault i { left: 50%; top: 36px; transform: translateX(-50%); padding: 3px 6px; border-radius: 4px; background: var(--red); color: #fff; font-weight: 600; font-size: 12px; text-shadow: none; }
      @keyframes erp-fault { 50% { box-shadow: 0 0 0 6px rgba(241,38,20,.18); } }
      .erp-dock .map .ringlbl, .erp-dock .map .melbl, .erp-dock .map .plbl { position: absolute; z-index: 2; pointer-events: none; white-space: nowrap; font: 500 12px/16px Inter, system-ui, sans-serif; }
      .erp-dock .map .ringlbl { transform: translate(-50%, -50%); padding: 0 4px; border-radius: 3px; background: rgba(9,11,12,.85); color: var(--bone); }
      .erp-dock .map .melbl { transform: translate(-50%, 12px); padding: 2px 6px; border-radius: 4px; background: rgba(233,225,220,.95); color: var(--canvas); font-weight: 600; font-size: 12px; }
      .erp-dock .map .plbl { height: 18px; padding: 1px 6px 1px 7px; border-radius: 4px; background: rgba(9,11,12,.9); color: var(--paper); font-size: 12px; box-shadow: inset 2.5px 0 0 var(--k, #a3a4a3); }
      .erp-dock .map .plbl.los { --k: var(--red); } .erp-dock .map .plbl.pwr { --k: #6b6c6b; } .erp-dock .map .plbl.weak { --k: var(--amber); }
      .erp-dock .map .brief { position: absolute; z-index: 3; top: 8px; left: 8px; right: 44px; padding: 7px 10px; border-radius: 6px; background: rgba(9,11,12,.92); box-shadow: inset 0 0 0 1px var(--hair); pointer-events: none; }
      .erp-dock .map .brief .bt { display: flex; align-items: center; gap: 8px; color: var(--paper); font-weight: 600; font-size: 13px; }
      .erp-dock .map .brief .lv { padding: 1px 6px; border-radius: 3px; font-size: 12px; font-weight: 700; letter-spacing: .04em; color: var(--canvas); }
      .erp-dock .map .brief .lv.high { background: var(--red); color: #fff; } .erp-dock .map .brief .lv.mid { background: var(--amber); } .erp-dock .map .brief .lv.low { background: #a3a4a3; } .erp-dock .map .brief .lv.ok { background: var(--green); }
      .erp-dock .map .brief .bs, .erp-dock .map .brief .bf { margin-top: 2px; font-size: 12px; color: var(--body); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .erp-dock .map .brief .bf { color: #ff8a7a; font-weight: 500; }
      .erp-dock .map .zoom button.bm { font-size: 12px; font-weight: 600; }
      .erp-dock .map .spkpick { position: absolute; z-index: 4; width: 22px; height: 22px; margin: -11px 0 0 -11px; border: 0; border-radius: 50%; background: rgba(9,11,12,.9); color: var(--paper); box-shadow: inset 0 0 0 1.5px var(--paper); font: 600 13px/22px Inter, system-ui, sans-serif; text-align: center; cursor: pointer; padding: 0; }
      .erp-dock .map .spkpick.on { background: var(--paper); color: var(--canvas); } .erp-dock .map .spkpick:hover { transform: scale(1.12); }
      .erp-dock .map .spksheet { position: absolute; z-index: 6; left: 10px; right: 10px; bottom: 44px; display: grid; gap: 4px; padding: 10px 12px; border-radius: 8px; background: rgba(9,11,12,.94); box-shadow: 0 0 0 1px var(--hair); font-size: 12px; color: var(--muted); max-height: 45%; overflow: auto; }
      .erp-dock .map .spksheet b { color: var(--paper); font-weight: 500; } .erp-dock .map .spksheet .acts { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 4px; }
      .erp-dock .map .spksheet select, .erp-dock .map .spksheet input { height: 28px; border: 0; border-radius: 6px; background: var(--canvas); color: var(--paper); font: 12px Inter, system-ui, sans-serif; padding: 0 6px; max-width: 220px; }
      .erp-dock .map .spksheet .copy.primary { background: var(--paper); color: var(--canvas); }
      .erp-dock .map .zoom button.rad.first { margin-top: 6px; }
      .erp-dock .map .zoom button.bm.on { background: var(--paper); color: var(--canvas); }
      .erp-dock .map .mrx { position: absolute; z-index: 1; transform: translate(9px, -50%); padding: 0 4px; border-radius: 3px; background: rgba(9,11,12,.82); color: var(--body); font: 500 12px/14px Inter, system-ui, sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none; }
      .erp-dock .map .mrx.warn { color: var(--amber); } .erp-dock .map .mrx.crit { background: var(--amber); color: var(--canvas); font-weight: 600; }
      .erp-dock .map .foot { position: absolute; z-index: 3; left: 8px; right: 8px; bottom: 16px; padding: 5px 8px; border-radius: 6px; background: rgba(9,11,12,.88); pointer-events: none; font-size: 12px; color: var(--bone); }
      .erp-dock .map .scale { display: flex; align-items: center; gap: 6px; } .erp-dock .map .scale i { height: 6px; border: 1.5px solid var(--bone); border-top: 0; }
      /* north arrow beside the scale: the map never rotates, so up is always north (U = utara) */
      .erp-dock .map .north { margin-left: auto; display: inline-flex; flex-direction: column; align-items: center; gap: 1px; font-size: 12px; font-weight: 700; line-height: 1; color: var(--bone); }
      .erp-dock .map .north::before { content: ""; border: 5px solid transparent; border-top: 0; border-bottom: 8px solid var(--bone); }
      .erp-dock .map .legend { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 3px; } .erp-dock .map .legend span { display: inline-flex; align-items: center; gap: 4px; }
      .erp-dock .map .legend .k { width: 8px; height: 8px; border-radius: 50%; } .erp-dock .map .legend .k.off, .erp-dock .map .legend .k.los, .erp-dock .map .legend .k.pwr { background: var(--paper); } .erp-dock .map .legend .k.los { box-shadow: 0 0 0 1.5px var(--red); } .erp-dock .map .legend .k.pwr { outline: 1px dashed var(--muted); outline-offset: 1px; }
      .erp-dock .map .legend .k.weak { background: var(--amber); } .erp-dock .map .legend .k.on { background: var(--green); } .erp-dock .map .legend .k.iso { background: var(--red); }
      .erp-dock .map .legend .k.box { border-radius: 0; background: var(--blue); } .erp-dock .map .legend .k.fault { border: 1.5px dashed var(--red); width: 9px; height: 9px; }
      .erp-dock .map .sharesheet { position: absolute; z-index: 5; left: 50%; bottom: 76px; transform: translateX(-50%); display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; justify-content: center; width: max-content; max-width: calc(100% - 24px);
        padding: 8px 10px; border-radius: 8px; background: var(--card); color: var(--paper); font-size: 12px; box-shadow: inset 0 0 0 1px var(--edge), 0 8px 20px rgba(0,0,0,.5); cursor: default; }
      .erp-dock .map .sharesheet > span:last-child { display: flex; gap: 6px; }
      .erp-dock .mdot:hover, .erp-dock .mdot.hl { transform: scale(1.6); z-index: 2; box-shadow: 0 0 0 3px rgba(233,225,220,.75); }
      .erp-dock .mdot.me { width: 15px; height: 15px; margin: -7.5px 0 0 -7.5px; background: var(--bone); border: 2.5px solid var(--canvas); box-shadow: 0 0 0 2px var(--bone); pointer-events: none; animation: none; z-index: 1; }
      @keyframes erp-dock-pop { from { transform: scale(0); opacity: 0; } }
      .erp-dock .map .techlayer { position: absolute; inset: 0; pointer-events: none; z-index: 2; }
      .erp-dock .map .tech { position: absolute; width: 0; height: 0; pointer-events: none; }
      .erp-dock .map .tech .dia { position: absolute; left: -6px; top: -6px; width: 12px; height: 12px; transform: rotate(45deg); border-radius: 2px; background: #4fb3ff; border: 2px solid var(--canvas); box-shadow: 0 0 0 1px #4fb3ff; pointer-events: auto; transition: transform .15s; }
      .erp-dock .map .tech:hover .dia { transform: rotate(45deg) scale(1.35); }
      .erp-dock .map .tech.live .dia::after { content: ""; position: absolute; inset: -6px; border-radius: 3px; border: 1.5px solid #4fb3ff; opacity: 0; animation: tech-ping 2.4s ease-out infinite; }
      .erp-dock .map .tech .tname { position: absolute; left: 0; top: 9px; transform: translateX(-50%); white-space: nowrap; padding: 0 4px; border-radius: 3px; font: 600 12px/15px var(--sans, system-ui); color: #cfe9ff; background: rgba(7, 12, 18, .72); pointer-events: none; }
      .erp-dock .map .tech.recent { opacity: .75; } .erp-dock .map .tech.old { opacity: .45; } .erp-dock .map .tech.old .dia { background: #8fb9d6; box-shadow: none; }
      @keyframes tech-ping { 0% { opacity: .8; transform: scale(.6); } 100% { opacity: 0; transform: scale(1.6); } }
      @media (prefers-reduced-motion: reduce) { .erp-dock .map .tech.live .dia::after { animation: none; } }
      .erp-dock .techs .tag.k-tech { background: rgba(79, 179, 255, .16); color: #9fd3ff; } .erp-dock .techs .tag.k-tech.live { background: #4fb3ff; color: #06121c; }
      .erp-dock .map .tip { position: absolute; z-index: 3; transform: translate(-50%, calc(-100% - 12px)); max-width: 80%; padding: 4px 8px; border-radius: 6px; background: var(--card);
        color: var(--paper); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; box-shadow: inset 0 0 0 1px var(--edge), 0 4px 10px rgba(0,0,0,.4); }
      .erp-dock .map .tip.low { transform: translate(-50%, 14px); }
      .erp-dock .map .zoom { position: absolute; top: 8px; right: 8px; z-index: 4; display: grid; gap: 4px; }
      .erp-dock .map .zoom button { width: 28px; height: 28px; border: 0; border-radius: 6px; background: rgba(9,11,12,.88); color: var(--paper); font: 500 16px/1 Inter, system-ui, sans-serif; cursor: pointer; box-shadow: inset 0 0 0 1px var(--edge); }
      .erp-dock .map .zoom button:hover { box-shadow: inset 0 0 0 1px #696a68; } .erp-dock .map .zoom button:disabled { opacity: .4; cursor: default; }
      .erp-dock.erp-dock-full { inset: 0; width: auto; max-height: none; border-radius: 0; box-shadow: none; z-index: 2147483003; animation: erp-ht-open-full .55s var(--out) both; }
      .erp-dock-full .map.full { position: absolute; inset: 0; height: auto; margin: 0; border-radius: 0; }
      .erp-dock .map.full .mdot { width: 13px; height: 13px; margin: -6.5px 0 0 -6.5px; }
      .erp-dock .map .attr { position: absolute; right: 8px; bottom: 2px; font-size: 12px; color: rgba(255,255,255,.75); text-shadow: 0 1px 2px #000; pointer-events: none; }
      .erp-dock .counts span { display: inline-flex; align-items: center; gap: 6px; } .erp-dock .counts .dot { width: 8px; height: 8px; }
      .erp-dock .counts { display: flex; gap: 12px; font-size: 13px; } .erp-dock .counts b { color: var(--paper); font-weight: 500; }
      /* rows come in once, when you go to a view (160 ms, a short stagger); a redraw of the same view doesn't move them */
      .erp-dock .rise { animation: erp-rise .16s var(--out) both; animation-delay: calc(min(var(--i, 0), 6) * 18ms); }
      .erp-dock.still .rise { animation: none; }
      @keyframes erp-rise { from { opacity: 0; transform: translateY(3px); } }
      .erp-dock .note.ld::before { content: ""; display: inline-block; vertical-align: -1px; width: 31px; height: 9px; margin-right: 8px;
        background: radial-gradient(circle, var(--bone) 0 1.2px, transparent 1.7px) 0 0 / 5px 5px;
        mask: linear-gradient(90deg, rgba(0,0,0,.18) calc(var(--ht-p) - 70%), #000 calc(var(--ht-p) - 35%), rgba(0,0,0,.18) var(--ht-p)); animation: erp-ht-scan 1.2s cubic-bezier(.45, 0, .55, 1) infinite; }
      @keyframes erp-ht-scan { from { --ht-p: 0%; } to { --ht-p: 170%; } }

      .erp-dock .foot { padding: 8px 14px; border-top: 1px solid var(--hair); font-size: 12px; color: var(--muted); display: flex; gap: 10px; flex-wrap: wrap; }
      /* Bulk Lunas */
      .erp-dock.wide { width: min(580px, calc(100vw - 32px)); max-height: min(780px, calc(100vh - 120px)); }
      .erp-dock .bulk { padding: 0 6px; }
      .erp-dock .bulk .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .erp-dock .field { width: 100%; box-sizing: border-box; height: 36px; padding: 0 10px; border: 0; border-radius: 8px; background: var(--canvas); color: var(--paper);
        font: inherit; font-size: 13px; box-shadow: inset 0 0 0 1px var(--edge); outline: 0; color-scheme: dark; }
      .erp-dock textarea.field { height: auto; min-height: 92px; padding: 8px 10px; resize: vertical; font: 12px/1.5 "JetBrains Mono", ui-monospace, monospace; }
      .erp-dock .field:focus { box-shadow: inset 0 0 0 1px #696a68, 0 0 0 2px var(--blue); }
      .erp-dock .field:disabled { opacity: .5; }
      .erp-dock .lbl { display: grid; gap: 4px; font-size: 12px; color: var(--muted); }
      .erp-dock .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .erp-dock .brow { margin-top: 6px; padding: 10px 12px; border-radius: 8px; background: var(--canvas); box-shadow: inset 0 0 0 1px var(--hair); }
      .erp-dock .brow.off { opacity: .6; }
      .erp-dock .brow .h { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
      .erp-dock .brow .h b { min-width: 0; font-weight: 500; color: var(--paper); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erp-dock .brow .h .mono { color: var(--muted); flex: none; }
      .erp-dock .brow .sub { font-size: 12px; color: var(--muted); }
      .erp-dock .mrow { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; gap: 2px 10px; align-items: center; margin-top: 8px; font-size: 13px; color: var(--paper); cursor: pointer; }
      .erp-dock .mrow input { width: 16px; height: 16px; margin: 0; accent-color: var(--bone); cursor: pointer; }
      .erp-dock .mrow .mono { color: var(--body); }
      .erp-dock .skipold { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; align-items: start; margin-top: 12px; padding: 8px 10px; border-radius: 6px; box-shadow: inset 0 0 0 1px var(--hair); font-size: 13px; color: var(--paper); cursor: pointer; }
      .erp-dock .skipold input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--bone); cursor: pointer; } .erp-dock .skipold .sub { display: block; margin-top: 2px; font-size: 12px; color: var(--muted); }
      .erp-dock .mrow .x { grid-column: 2 / 4; display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; color: var(--muted); }
      .erp-dock .mrow .x label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; } .erp-dock .mrow .x input { width: 13px; height: 13px; }
      .erp-dock .late, .erp-dock .brow .late { color: var(--red-ink); } .erp-dock .good, .erp-dock .brow .good { color: var(--green); } .erp-dock .warn, .erp-dock .brow .warn, .erp-dock .brow .h .warn { color: var(--amber); }
      .erp-dock .picks { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; } .erp-dock .picks .btn { min-height: 28px; height: auto; font: 12px "JetBrains Mono", ui-monospace, monospace; } .erp-dock .picks .who { font: 12px Inter, system-ui, sans-serif; color: var(--muted); }
      .erp-dock .bform { display: grid; gap: 8px; margin-top: 10px; } .erp-dock .bform:empty { display: none; }
      .erp-dock .bpay { position: sticky; bottom: -10px; display: grid; gap: 8px; margin: 10px -6px -10px; padding: 10px 12px 12px; border-top: 1px solid var(--hair); background: var(--card); }
      .erp-dock .sum { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; } .erp-dock .sum b { color: var(--paper); font-weight: 500; }
      .erp-dock .btn.wide { width: 100%; height: 40px; justify-content: center; }
      .erp-dock .btn.arm { background: var(--green); color: var(--canvas); box-shadow: 0 1px 3px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.35); }
      .erp-dock .btn:disabled { opacity: .45; cursor: default; }
      .erp-dock .rsearch { margin-top: 8px; } .erp-dock .rsearch .field { height: 32px; font-size: 13px; } .erp-dock .rsearch .picks { margin-top: 6px; }
      .erp-dock .foot .ver { margin-left: auto; font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); }
      .erp-dock .dayck { margin: 4px 0 8px; font-size: 12px; color: var(--muted); } .erp-dock .dayck summary { cursor: pointer; color: var(--paper); padding: 4px 0; }
      .erp-dock .dayck .sub { padding: 2px 0; overflow-wrap: anywhere; } .erp-dock .dayck .btn { margin-top: 8px; }
      .erp-dock .dayck .tots { margin: 8px 0 0; padding-top: 6px; border-top: 1px solid var(--hair); } .erp-dock .dayck .tot { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; color: var(--paper); }
      .erp-dock .dayck .tot.all { margin-top: 4px; font-weight: 600; }
      .erp-dock .bsent .brow.sent { margin: 0 0 6px; } .erp-dock .brow.sent .bar { margin-top: 8px; }
      .erp-dock .bar { height: 2px; border-radius: 2px; background: var(--hair); overflow: hidden; } .erp-dock .bar i { display: block; height: 100%; background: var(--bone); transition: width .3s var(--out); }
      /* Outage radar */
      .erp-dock-fab.alert::after { content: ""; position: absolute; top: 7px; right: 7px; width: 9px; height: 9px; border-radius: 50%; background: var(--red);
        box-shadow: 0 0 0 2px var(--card); animation: erp-dock-ping 1.6s var(--soft) infinite; }
      @keyframes erp-dock-ping { 50% { box-shadow: 0 0 0 2px var(--card), 0 0 0 7px rgba(241,38,20,0); } 0% { box-shadow: 0 0 0 2px var(--card), 0 0 0 0 rgba(241,38,20,.5); } }
      .erp-dock .rhead { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 4px; }
      .erp-dock .rhead .tools { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--muted); }
      .erp-dock .rhead .btn { height: 28px; font-size: 12px; }
      .erp-dock .ralert { display: grid; gap: 2px; width: calc(100% - 8px); margin: 6px 4px; padding: 10px 12px; border: 0; border-radius: 8px; text-align: left; cursor: pointer; font: inherit;
        background: rgba(241,38,20,.08); box-shadow: inset 0 0 0 1px rgba(241,38,20,.45); color: var(--paper); }
      .erp-dock .ralert.drop { background: rgba(224,178,82,.07); box-shadow: inset 0 0 0 1px rgba(224,178,82,.4); }
      .erp-dock .ralert.item { grid-template-columns: minmax(0, 1fr); align-items: start; } /* one column, not the row's dot | text | number */
      .erp-dock .ralert b { font-weight: 500; } .erp-dock .ralert span { font-size: 12px; color: var(--body); }
      .erp-dock .ralert:hover, .erp-dock .ralert[aria-selected="true"] { box-shadow: inset 0 0 0 1px var(--red-ink); }
      .erp-dock .rok { margin: 6px 4px; padding: 10px 12px; border-radius: 8px; background: rgba(85,188,130,.06); box-shadow: inset 0 0 0 1px rgba(85,188,130,.3); font-size: 13px; color: var(--paper); }
      .erp-dock .rrow { grid-template-columns: 18px minmax(0, 1fr) 72px 92px; }
      .erp-dock .rrow canvas, .erp-dock canvas.spark { width: 72px; height: 22px; margin: 0; }
      .erp-dock .rrow .n { text-align: right; font-size: 13px; color: var(--paper); font-variant-numeric: tabular-nums; }
      .erp-dock .rrow .n small { display: block; font-size: 12px; color: var(--muted); }
      .erp-dock .trow { grid-template-columns: 18px minmax(0, 1fr) auto; padding-top: 5px; padding-bottom: 5px; } .erp-dock .trow:disabled { opacity: .55; cursor: default; }
      .erp-dock .trow .n { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; } .erp-dock .topoedit textarea { width: 100%; margin: 8px 0; }
      .erp-dock .hbars { display: grid; grid-template-columns: repeat(24, 1fr); gap: 2px; height: 56px; margin: 4px 10px 0; align-items: end; }
      .erp-dock .hbars .hb { height: 100%; display: flex; align-items: end; background: rgba(255,255,255,.03); border-radius: 2px; } .erp-dock .hbars i { display: block; width: 100%; min-height: 1px; background: var(--red-ink); border-radius: 2px; opacity: .8; }
      .erp-dock .rrow .crew { color: var(--paper); opacity: .72; white-space: normal; } /* wraps: the KA is at the end */ .erp-dock .ralert span.crew { margin-top: 2px; opacity: .85; }
      .erp-dock .rrow .n small.late { color: var(--red-ink); } .erp-dock .rrow .n small.warn { color: var(--amber); }
      .erp-dock .dot.drop { background: var(--amber); } .erp-dock .dot.down { background: var(--red); box-shadow: 0 0 0 3px rgba(241,38,20,.18); } .erp-dock .dot.ok { background: var(--green); }
      .erp-dock .dot.silent { background: transparent; box-shadow: inset 0 0 0 1px var(--muted); }
      .erp-dock canvas.big { width: 100%; height: 96px; margin: 6px 0 2px; }
      .erp-dock .ticks { display: flex; justify-content: space-between; font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); }
      .erp-dock .techs { margin: 0 4px 12px; display: grid; gap: 6px; }
      .erp-dock .techs .team { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 8px; align-items: baseline; font-size: 13px; }
      .erp-dock .techs .team b { font-weight: 500; color: var(--paper); } .erp-dock .techs .team .sub { grid-column: 2; font-size: 12px; color: var(--muted); }
      .erp-dock .tag { align-self: start; white-space: nowrap; font-size: 12px; font-weight: 500; letter-spacing: .04em; text-transform: uppercase; padding: 1px 6px; border-radius: 4px; background: rgba(255,255,255,.06); color: var(--body); }
      .erp-dock .tag.k-field { color: var(--green); background: rgba(85,188,130,.1); } .erp-dock .tag.k-area { color: var(--amber); background: rgba(224,178,82,.1); }
      .erp-dock .cz { padding: 10px 0; border-top: 1px solid var(--hair); } .erp-dock .cz:first-of-type { border-top: 0; }
      .erp-dock .cz .cv { color: var(--paper); font-weight: 500; } .erp-dock .cz .cs { font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); }
      .erp-dock .cz .note { margin: 4px 0; } .erp-dock .cz .actions { margin: 8px 0 0; } .erp-dock .cz .cf { margin: 4px 0; font-size: 13px; color: #ff8a7a; } .erp-dock .cz .cf span { color: var(--muted); } .erp-dock .cz .cf a { color: var(--paper); }
      .erp-dock .dform { display: grid; grid-template-columns: auto 1fr; gap: 6px 10px; align-items: center; margin-top: 8px; font-size: 12px; color: var(--muted); }
      .erp-dock .dform select, .erp-dock .dform input { height: 32px; padding: 0 8px; border: 0; border-radius: 6px; background: var(--raised); color: var(--paper); font: inherit; font-size: 13px; min-width: 0; }
      .erp-dock .dform select:focus-visible, .erp-dock .dform input:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
      .erp-dock .btn.arm { background: var(--amber); color: var(--canvas); }
      .erp-dock .hist .verdict { margin: 0 0 10px; padding: 8px 10px; border-radius: 6px; background: var(--raised); color: var(--paper); font-size: 13px; box-shadow: inset 3px 0 0 var(--muted); }
      .erp-dock .hist .verdict.net, .erp-dock .hist .verdict.cut { box-shadow: inset 3px 0 0 var(--red); } .erp-dock .hist .verdict.iso { box-shadow: inset 3px 0 0 var(--red); }
      .erp-dock .hist .verdict.warn { box-shadow: inset 3px 0 0 var(--amber); } .erp-dock .hist .verdict.ok { box-shadow: inset 3px 0 0 var(--green); } .erp-dock .hist .verdict.off { box-shadow: inset 3px 0 0 var(--paper); }
      .erp-dock .hist .facts { margin: 0 0 8px; }
      .erp-dock .tl { display: grid; } .erp-dock .tl .ev { display: grid; grid-template-columns: 96px 1fr; gap: 0 10px; padding: 6px 0; border-top: 1px solid var(--hair); font-size: 13px; }
      .erp-dock .tl .ev time { grid-row: span 2; font: 12px "JetBrains Mono", ui-monospace, monospace; color: var(--muted); } .erp-dock .tl .et { color: var(--paper); overflow-wrap: anywhere; } .erp-dock .tl .es { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
      .erp-dock .tl .ev.tix .et::before, .erp-dock .tl .ev.iso .et::before, .erp-dock .tl .ev.pay .et::before, .erp-dock .tl .ev.net .et::before, .erp-dock .tl .ev.inv .et::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 6px; border-radius: 50%; vertical-align: 1px; background: var(--muted); }
      .erp-dock .tl .ev.tix .et::before { background: var(--amber); } .erp-dock .tl .ev.iso .et::before { background: var(--red); } .erp-dock .tl .ev.pay .et::before { background: var(--green); } .erp-dock .tl .ev.net .et::before { background: var(--blue); }
      .erp-dock .pw.msg { white-space: pre-wrap; font: 12px/1.5 "JetBrains Mono", ui-monospace, monospace; display: block; }
      .erp-dock .report .actions { margin: 8px 0 0; }
      .erp-dock .hrow { cursor: default; } .erp-dock .hrow:hover { background: none; }
      .erp-dock .desa { grid-template-columns: minmax(0, 1fr) 120px auto; } .erp-dock .desa .s { grid-column: 1 / -1; }
      .erp-dock .meter { height: 4px; border-radius: 2px; background: var(--hair); overflow: hidden; } .erp-dock .meter i { display: block; height: 100%; background: var(--red-ink); }
      /* Modem */
      .erp-dock .modem .facts { margin: 10px 0; }
      .erp-dock .modem .actions { margin: 4px 0 0; }
      .erp-dock .modem form { display: grid; gap: 8px; margin-top: 10px; }
      .erp-dock .pw { display: flex; align-items: center; gap: 8px; margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--raised); color: var(--paper); font: 13px "JetBrains Mono", ui-monospace, monospace; }
      .erp-dock .pw span { flex: 1; overflow-wrap: anywhere; }
      /* incidents and the shift journal */
      .erp-dock .item.incident { box-shadow: inset 2px 0 0 var(--red); }
      .erp-dock .timeline .tl { display: grid; grid-template-columns: 44px 1fr; gap: 8px; padding: 3px 0; font-size: 13px; color: var(--paper); }
      .erp-dock .timeline .tl.auto { color: var(--body); } .erp-dock .timeline .tl .mono { color: var(--muted); font-size: 12px; }
      .erp-dock .timeline .field { width: 100%; margin-top: 8px; height: 34px; }
      .erp-dock .jp { display: grid; gap: 6px; } .erp-dock .jp textarea.field { min-height: 64px; height: auto; padding: 8px 10px; resize: vertical; font: 13px/1.45 Inter, system-ui, sans-serif; }
      .erp-dock .jp select.field { height: 32px; } .erp-dock .jp.done { opacity: .55; }
      .erp-dock .copy.on { color: var(--green); box-shadow: inset 0 0 0 1px var(--green); }
      .erp-dock .loginform { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; } .erp-dock .loginform .field { height: 30px; flex: 1 1 110px; min-width: 0; }
      .erp-dock .rx { font-variant-numeric: tabular-nums; }
      .erp-dock .webbox .facts { margin: 8px 0; } .erp-dock .webbox .note { margin: 6px 0; } .erp-dock .webbox .note a { color: var(--paper); overflow-wrap: anywhere; }
      .erp-dock .note.warn { color: var(--amber); }
      @media (max-width: 760px) { .erp-dock .row2 { grid-template-columns: 1fr; } .erp-dock .mrow { min-height: 36px; } }
      @media (max-width: 760px) { .erp-dock .top kbd { display: none; } .erp-dock .shut { width: 40px; height: 40px; } .erp-dock .item { min-height: 44px; } .erp-dock { left: 8px !important; right: 8px !important; width: auto; bottom: 8px !important; top: auto !important; max-height: 80vh; transform-origin: bottom center; } }
      @media (prefers-reduced-motion: reduce) { .erp-dock, .erp-dock *, .erp-dock-fab, .erp-dock-fab * { animation: none !important; transition: none !important; } }`;
    const svg = (d, cls = "") => { const n = "http://www.w3.org/2000/svg", s = document.createElementNS(n, "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "none");
      s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.5"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
      if (cls) s.setAttribute("class", cls); const p = document.createElementNS(n, "path"); p.setAttribute("d", d); s.append(p); return s; };
    const ICON = { rook: "M4.56 2.00L8.14 2.00L8.14 4.03L10.27 4.03L10.27 2.00L13.65 2.00L13.65 4.03L15.94 4.03L15.94 2.00L19.49 2.00L19.49 5.77L9.75 12.08L9.75 15.38L5.91 17.84L7.62 16.68L7.62 10.44L8.71 9.32L4.56 5.64ZM15.42 9.74L16.45 10.44L16.45 16.03L19.57 19.40L19.57 22.00L4.43 22.00L4.43 19.45L5.91 19.45L11.44 15.64L11.44 12.08Z", dock: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6M17 14v6", x: "M6 6l12 12M18 6 6 18", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4", page: "M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4", go: "M5 12h14M13 6l6 6-6 6" };

    function place() {
      if (!fab) return;
      // just above the site's own round button in the corner (Iris), or in the corner if there isn't one
      // (only the site's fixed-position elements are looked at, and the one found is remembered: some pages are huge)
      if (!corner?.isConnected) corner = [...document.querySelectorAll(".fixed")].find((e) => !e.closest(".erp-dock") && e.offsetWidth >= 44 && e.offsetWidth <= 72 && e.offsetHeight <= 72
        && e.getBoundingClientRect().right > innerWidth - 120 && e.getBoundingClientRect().bottom > innerHeight - 260) || null;
      const other = corner;
      const r = other?.getBoundingClientRect();
      const right = r ? Math.max(12, innerWidth - r.right + (r.width - 48) / 2) : 24, bottom = r ? innerHeight - r.top + 12 : 24;
      fab.style.right = `${right}px`; fab.style.bottom = `${bottom}px`;
      if (panel) {
        // above the button when there's room for most of it; in a short window, beside the button from near the bottom
        // instead, so the search row never goes off the top. Its height always ends 12 px under the window's top.
        const want = panel.classList.contains("wide") ? 780 : 640, phone = innerWidth <= 760;
        let pb = bottom + 60, pr = right;
        if (!phone && innerHeight - pb - 12 < Math.min(want, 480)) { pb = 12; pr = right + 60; }
        panel.style.right = `${pr}px`; panel.style.bottom = `${pb}px`;
        panel.style.maxHeight = phone ? "" : `${Math.min(want, innerHeight - pb - 12)}px`;
      }
      // Bulk SPK and the Review queue open beside the button, not under it; on a narrow screen the button steps aside
      for (const id of ["erp-bulk-spk", "erp-review"]) { const t = document.getElementById(id); if (t) t.style.right = innerWidth >= 640 ? `${right + 60}px` : ""; }
      fab.style.visibility = !panel && innerWidth < 640 && (document.getElementById("erp-bulk-spk") || document.getElementById("erp-review")) ? "hidden" : "";
    }
    addEventListener("erp-fast-panel", () => place()); addEventListener("resize", () => place()); // a tool panel opened or closed, or the window changed
    function mount() {
      if (fab?.isConnected) return;
      if (!document.getElementById("erp-dock-css")) { const s = el("style"); s.id = "erp-dock-css"; s.textContent = css; document.head.append(s); }
      fab = el("button", "erp-dock-fab"); fab.type = "button"; fab.title = "Dock (Alt+K)"; fab.setAttribute("aria-label", "Open the Dock"); fab.setAttribute("aria-expanded", "false");
      const mark = svg(ICON.rook, "open"); mark.setAttribute("fill", "currentColor"); mark.setAttribute("stroke", "none"); // the rook, cracked in two
      fab.append(mark, svg(ICON.x, "x")); fab.onclick = () => (panel ? close() : open());
      document.body.append(fab); place();
    }
    async function open() {
      if (panel) return;
      panel = el("div", "erp-dock"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Dock");
      document.body.append(panel); fab.setAttribute("aria-expanded", "true"); place();
      if (calm()) panel.classList.add("ht-done"); // no motion: no mask either
      { const a = fab.getBoundingClientRect(), b = panel.getBoundingClientRect(); // the halftone wave starts at the Dock button
        panel.style.setProperty("--ox", `${a.left + a.width / 2 - b.left}px`); panel.style.setProperty("--oy", `${a.top + a.height / 2 - b.top}px`); }
      // it opens where you left it (a tool, a card, a search) when that was in the last 15 minutes; a bulk run in progress
      // always comes back; an outage only marks the Outage radar row
      const back = dockWas && Date.now() - dockWas.at < 15 * 60000 ? dockWas : null; dockWas = null;
      view = bulk && bulk.phase !== "input" ? { q: "", sel: 0, card: null, radius: view.radius, mode: "bulk" }
        : back ? { ...back.v, sel: 0 } : { q: "", sel: 0, card: null, radius: view.radius, mode: null };
      draw(); panel.querySelector("input")?.focus();
      await data(); draw();
      if (back?.top) { const sc = panel?.querySelector(".scroll"); if (sc) sc.scrollTop = back.top; }
      if (view.mode === "jaga" && typeof jgCandidates === "function") jgCandidates(); // a ticket made meanwhile drops its row
    }
    // a halftone reveal has finished: drop its mask (see .ht-done)
    document.addEventListener("animationend", (e) => { if (/^erp-ht-(open|open-full|wipe)$/.test(e.animationName) && e.target.closest?.(".erp-dock")) e.target.classList.add("ht-done"); }, true);
    function close() {
      const p = panel; if (!p) return;
      dockWas = { v: { ...view }, at: Date.now(), top: p.querySelector(".scroll")?.scrollTop || 0 }; // open() comes back here
      panel = null; fab?.setAttribute("aria-expanded", "false"); dropFull(); place();
      if (calm()) p.remove(); else { p.classList.add("out"); setTimeout(() => p.remove(), 230); }
    }
    const remember = (r) => { const list = ls.get(RECENT, []).filter((u) => u !== r.username); list.unshift(r.username); ls.set(RECENT, list.slice(0, 8)); };
    const copy = (text, btn) => { navigator.clipboard?.writeText(text).then(() => { const t = btn.textContent; btn.textContent = "Copied"; setTimeout(() => (btn.textContent = t), 1200); }).catch(() => {}); };
    const wa = (phone) => { let d = String(phone ?? "").replace(/\D/g, ""); if (d.startsWith("0")) d = "62" + d.slice(1); return d.length >= 9 ? `https://wa.me/${d}` : null; };
    // one way to write a length of time everywhere in the Dock: min under an hour, h under two days, then days
    const durText = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`; };
    const ago = (t) => (Date.now() - t < 60000 ? "just now" : `${durText(Date.now() - t)} ago`);
    const k = (n) => (n >= 10000 ? `${(n / 1000).toFixed(1).replace(".", ",")}k` : n.toLocaleString("id-ID"));

    function custItem(r, i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(el("span", `dot ${r.outside ? "outside" : state(r)}`), el("span", "t", r.nama || r.username), el("span", "r", r.username),
        el("span", "s", r.outside ? `Not in LDN RADIUS · ERP: ${r.outside}${r.desa ? ` · ${r.desa}` : ""}` : [r.paket, r.desa, r.router].filter(Boolean).join(" · ")));
      b.onclick = () => { view.card = r; view.sel = 0; remember(r); draw(); };
      return b;
    }
    function toolItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(svg("M9 11l3 3 8-8M4 6h5M4 12h3M4 18h9"), el("span", "t", "Bulk Lunas"), el("span", "r", "paste a list"), el("span", "s", "Paste usernames, check each one's unpaid months, mark them paid"));
      b.onclick = () => openBulk(); return b;
    }
    // the SPK tools (Bulk SPK on Planning, the Review queue on Approvals) from anywhere: opens the page first when needed,
    // then the tool once the page has loaded
    const SPK_TOOLS = {
      bulk: ["Bulk SPK", "/planning", "Make SPKs from a pasted message or by hand: routes, a number per technician, poles", "M4 4h16v6H4zM4 14h7v6H4zM15 14h5v6h-5z", () => bulkSpkToggle(), () => bulkSpkOpen(), () => !!fsDb()],
      review: ["Review queue", "/technical/approvals", "Go through waiting reports from the keyboard, or approve the ones you tick", "M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9", () => reviewToggle(), () => reviewOpen(), () => document.querySelectorAll("main table tbody > tr").length > 0 && !!pageState().reps],
    };
    function spkToolItem(i, key) {
      const [t, path, sub, icon, toggle, isOpen] = SPK_TOOLS[key], b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(svg(icon), el("span", "t", t), el("span", "r", path === "/planning" ? "Planning" : "Approvals"), el("span", "s", sub));
      b.onclick = () => {
        close();
        if (location.pathname.startsWith(path)) { if (!isOpen()) toggle(); return; }
        sessionStorage.setItem(OPEN_TOOL, JSON.stringify({ key, at: Date.now() }));
        if (window.next?.router?.push) window.next.router.push(path); else location.assign(path);
      };
      return b;
    }
    setInterval(() => {
      let p; try { p = JSON.parse(sessionStorage.getItem(OPEN_TOOL)); } catch {} if (!p) return;
      const tool = SPK_TOOLS[p.key];
      if (!tool || Date.now() - p.at > 60000) return void sessionStorage.removeItem(OPEN_TOOL);
      if (!location.pathname.startsWith(tool[1]) || !tool[6]()) return; // not there yet, or still loading
      sessionStorage.removeItem(OPEN_TOOL); if (!tool[5]()) tool[4]();
    }, 500);
    function pageItem(p, i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(svg(ICON.page), el("span", "t", p.t), el("span", "r", p.h)); b.onclick = () => go(p.h); return b;
    }

    // ---- Bulk Lunas: paste usernames, check each one's unpaid months, mark them paid ----
    // The same request as the ERP's own Tandai Lunas Manual: one invoice per request with its RADIUS recharge, under the
    // server's oldest-first rule. Three customers are paid at once; one customer's months go one after another, oldest
    // first. "Latest month only" ticks each customer's newest month and skips the older ones (the ERP's own override,
    // with a note). Nothing is sent until you press the button twice.
    const METHODS = ["Tunai", "Transfer Bank", "Setor Reseller", "Setor Teknisi"];
    const UNPAID = new Set(["Belum Lunas", "Jatuh Tempo"]);
    const todayIso = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
    let bulk = null;
    // a fresh sign-in token: Firebase's own copy while it's valid, else the last one the page used
    async function token() {
      try {
        const db = await new Promise((ok, no) => { const q = indexedDB.open("firebaseLocalStorageDb"); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => ok(q.result); q.onerror = no; });
        const all = await new Promise((ok, no) => { const q = db.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAll(); q.onsuccess = () => ok(q.result); q.onerror = no; });
        db.close();
        const t = all.map((x) => x.value?.stsTokenManager).find((m) => m?.accessToken && m.expirationTime > Date.now() + 60000);
        if (t) return `Bearer ${t.accessToken}`;
      } catch {}
      return lastAuth;
    }
    async function api(path, body) {
      const auth = await token(); if (!auth) throw new Error("Not signed in yet: let the page load, then try again");
      const r = await realFetch(path, body ? { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { authorization: auth } });
      const text = await r.text().catch(() => ""); let j = {};
      try { j = text ? JSON.parse(text) : {}; } catch { /* not JSON: a gateway error page or a crash */ }
      if (!r.ok || j.success === false) {
        const page = /<title>([^<]*)<\/title>/i.exec(text)?.[1].replace(/\s*\|\s*/g, ": ").trim(); // an HTML error page (Cloudflare): its title says enough
        const said = j.error || j.message || j.alasan || j.pesan || page || text.replace(/\s+/g, " ").trim().slice(0, 160);
        throw new Error(`${said || "no reason given"} (HTTP ${r.status}${r.status >= 500 ? ", on the ERP server's side" : ""})`);
      }
      return j;
    }
    const newBulk = () => ({ phase: "input", rows: [], method: METHODS[0], date: todayIso(), note: "", defaultNote: "Bulk Lunas (Dock)", armed: 0, stop: false, el: null, sent: [] });
    // A few requests at a time, more while the ERP answers quickly and fewer when it slows down or fails, so a busy
    // payment day doesn't pile up on the server. Lookups and payments each have their own; every list shares them.
    function limiter(start, max, slowMs, may = () => true) {
      const L = { at: start, run: 0, q: [], streak: 0 };
      const pump = () => { while (L.run < L.at && L.q.length && may()) { const job = L.q.shift(); L.run++; job().finally(() => { L.run--; pump(); L.done?.(); }); } };
      L.pump = pump;
      L.add = (fn) => new Promise((ok, no) => { L.q.push(() => fn().then(ok, no)); pump(); });
      L.took = (ms, fine) => {
        if (!fine || ms > slowMs) { L.at = Math.max(1, Math.floor(L.at / 2)); L.streak = 0; }
        else if (ms < slowMs / 2 && ++L.streak >= L.at) { L.at = Math.min(max, L.at + 1); L.streak = 0; pump(); }
      };
      return L;
    }
    // the unpaid list loads on its own queue, so a short list's own lookups never wait behind its 50-odd pages
    // both at once slow the ERP down for each other, so a short list's lookups go first and the pages wait; with more
    // than 40 lines waiting the pages keep loading, since the whole list will then be the quicker way
    const looks = limiter(5, 10, 8000), pays = limiter(3, 6, 12000); // a lookup takes ~4 s
    const pageQ = limiter(3, 6, 10000, () => looks.run + looks.q.length === 0 || looks.q.length > 40);
    looks.done = () => pageQ.pump();
    const timed = (L, fn) => { const t = Date.now(); return fn().then((x) => (L.took(Date.now() - t, true), x), (e) => { L.took(Date.now() - t, false); throw e; }); };
    // Today's lists, kept in this browser until the day ends: who was sent to be paid and how it went, and the lines
    // never sorted out, for the check at the end of the day.
    const DAY = "erpDock.lunasDay";
    const today = () => { const x = ls.get(DAY, null); return x?.day === todayIso() ? x : { day: todayIso(), users: {}, open: {} }; };
    const dayNote = (fn) => { const x = today(); fn(x); ls.set(DAY, x); };
    // A long list: every unpaid invoice first, in a few dozen requests (~40 s for ~10,000), then each pasted username is
    // found here at once instead of one ~4 s search each. Kept 10 minutes; a name, a typo or a customer with nothing
    // unpaid is searched as before.
    let unpaidIdx = null;
    function unpaidIndex(onPage) {
      if (unpaidIdx && unpaidIdx.at > Date.now() - 600000) return unpaidIdx.p;
      const page = (st, n) => pageQ.add(() => timed(pageQ, () => api(`/api/finance/invoices/list?month=all&year=${new Date().getFullYear()}&page=${n}&pageSize=200&status=${encodeURIComponent(st)}`)));
      const p = (async () => {
        const m = new Map(), add = (j) => { for (const v of j.invoices || []) { const u = String(v.radiusUsername || "").toLowerCase(); if (u && UNPAID.has(v.status)) (m.get(u) || m.set(u, []).get(u)).push(v); } };
        const firsts = await Promise.all([...UNPAID].map((st) => page(st, 1))); let done = firsts.length, all = firsts.reduce((n, j) => n + (j.pageCount || 1), 0);
        firsts.forEach(add); onPage?.(done, all);
        await Promise.all([...UNPAID].flatMap((st, i) => Array.from({ length: Math.max(0, (firsts[i].pageCount || 1) - 1) }, (_, k) => page(st, k + 2).then((j) => { add(j); onPage?.(++done, all); }))));
        return m;
      })();
      unpaidIdx = { at: Date.now(), p }; p.then((m) => { if (unpaidIdx?.p === p) Object.assign(unpaidIdx, { ready: true, m }); }, () => { if (unpaidIdx?.p === p) unpaidIdx = null; });
      return p;
    }
    function openBulk(text) {
      if (!bulk || (bulk.phase !== "paying" && text)) bulk = newBulk();
      view.mode = "bulk"; view.card = null; drawBody();
      // the unpaid list starts loading now, so the first long list doesn't wait for it
      if (!unpaidIdx) unpaidIndex((n, all) => { bulk.loading = `Loading unpaid invoices… ${n}/${all}`; findLabel(); }).catch(() => {}).finally(() => { bulk.loading = ""; findLabel(); });
      const ta = bulk.el.querySelector("textarea");
      if (text) { ta.value = text.trim(); find(); } else if (bulk.phase === "input") ta.focus();
    }
    // A pasted WhatsApp chat: "[16.13, 20/11/2026] TEK. BUDI: Contoh0903", "[20/11/2026, 16.13] …", "20/11/26 16.13 - Budi: …"
    // (or what's left of one cut at its comma: "20/11/2026] Budi: …") keeps only the message; times, dates and chat
    // notes on their own are left out.
    const CHAT = /^(?:\[?[\d\s/.:,apm-]{4,30}\]\s*|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}[.:]\d{2}(?:[.:]\d{2})?(?:\s*[ap]\.?m\.?)?\s*-\s*)[^:]{1,60}:\s*/i;
    // A line that starts with a username keeps only that ("Contoh0903 Oktober", "Contoh0903 b November 110rb" → the
    // username); a name with its village has months, amounts and "bulan" taken out.
    const USERISH = /^[a-z][a-z._]*\d{3,}[a-z]?(?![\w.])/i;
    const MONTH_WORDS = "januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december|jan|feb|mar|apr|jun|jul|agu|agt|aug|sep|sept|okt|oct|nov|des|dec";
    const EXTRA = new RegExp(`\\s+(?:(?:${MONTH_WORDS}|bulan|bln|b|bayar|lunas|rp\\.?)\\b|\\d[\\d.,]*\\s*(?:rb|ribu|k|jt)?\\b)`, "gi");
    const lineUser = (x) => { x = x.replace(/^(?:\d{1,3}\s*[.)]|[-*•·>])\s*/, ""); return USERISH.exec(x)?.[0] ?? x.replace(EXTRA, "").trim(); }; // "1. budi0101", "- budi0101"
    function tokensOf(text) {
      // invisible marks WhatsApp puts before lines (left-to-right, zero-width) and non-breaking spaces would spoil an exact match
      return String(text).replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "").replace(/\u00A0/g, " ").split(/\n+/).map((l) => l.replace(CHAT, "")).flatMap((l) => l.split(/[,;]+/)).map((x) => lineUser(x.trim()))
        .filter((x) => x && !/^\[?[\d\s/.:,-]+\]?$/.test(x) && !/^<.*>$|^(?:image|video|audio|sticker|document) omitted$|^pesan ini (?:dihapus|telah dihapus)/i.test(x));
    }
    // Pasting again (or pressing Find) while lines are still being looked up starts over at once: lines still in the box
    // keep their lookup, new ones join, removed ones are dropped before they reach the server. Stop drops the ones waiting.
    async function find() {
      const text = bulk.el.querySelector("textarea").value, gen = (bulk.gen = (bulk.gen || 0) + 1), lines = tokensOf(text); bulk.lastText = text;
      // lines already looked up (or being looked up) keep it; only new ones (and failed ones) go to the server
      const old = new Map(bulk.rows.map((r) => [r.token.toLowerCase(), r])), seen = new Set(); bulk.rows = [];
      for (const t of lines) { const k = t.toLowerCase(); if (seen.has(k)) continue; seen.add(k); const was = old.get(k);
        bulk.rows.push(was && !["error", "dupe", "stopped"].includes(was.state) ? was : { token: t, state: "looking", invs: [] }); }
      if (!bulk.rows.length) { bulk.phase = "input"; bulk.loading = ""; bulkDraw(); return; }
      const fresh = bulk.rows.filter((r) => r.state === "looking" && !r.p);
      bulk.phase = "looking"; bulk.armed = 0; bulkDraw();
      // each line is searched on its own at once; once the unpaid list has loaded (it keeps loading meanwhile), the lines
      // still waiting are found in it instead, so a list is never slower than the quicker of the two
      if (!unpaidIdx) unpaidIndex((n, all) => { bulk.loading = `Loading unpaid invoices… ${n}/${all}`; findLabel(); }).catch(() => {}).finally(() => { bulk.loading = ""; findLabel(); });
      for (const r of fresh) r.p = looks.add(() => { if (!bulk.rows.includes(r) || r.state !== "looking") return Promise.resolve(); r.idx = unpaidIdx?.ready ? unpaidIdx.m : null; return lookup(r); })
        .finally(() => { r.p = null; r.idx = null; });
      await Promise.all(bulk.rows.map((r) => r.p).filter(Boolean));
      if (bulk.gen !== gen) return;
      // one customer listed twice: keep the first
      const users = new Set();
      for (const r of bulk.rows) if (r.state === "found") { if (users.has(r.user)) { r.state = "dupe"; r.invs = []; } else users.add(r.user); }
      await radius(bulk.rows.flatMap((r) => r.invs.filter((v) => v.radius == null && !v.result)));
      if (bulk.gen !== gen) return;
      dayNote((d) => { for (const r of bulk.rows) if (["none", "pick", "error"].includes(r.state)) d.open[r.token] = bulk.method; else delete d.open[r.token]; });
      bulk.phase = "review"; bulkDraw();
    }
    function stopFind() {
      bulk.gen = (bulk.gen || 0) + 1; bulk.loading = "";
      for (const r of bulk.rows) if (r.state === "looking") r.state = "stopped"; // its lookup, if already running, is let finish but not shown
      bulk.phase = "review"; bulkDraw();
    }
    // "Djarmo Sumberagung": a name and a village, read the way the customer search reads it. The village (the last word
    // or two, when they name one) narrows to its customers; each name word must match the name, exactly, by its start or
    // by sound (Djarmo = Jarmo). Usernames in a village mostly end in its code (Sumberagung 0904), which breaks ties;
    // the code alone isn't enough, since two villages can share one.
    let villages = null;
    function villageIndex() {
      if (villages?.rows === customers) return villages;
      const by = new Map(), codes = new Map();
      for (const r of customers) { const k = vkey(r.desa || ""); if (!k) continue; (by.get(k) || by.set(k, []).get(k)).push(r);
        const c = codeOf(r.username); if (c) { const m = codes.get(k) || codes.set(k, new Map()).get(k); m.set(c, (m.get(c) || 0) + 1); } }
      const code = new Map(); for (const [k, m] of codes) { const [c, n] = [...m].sort((a, b) => b[1] - a[1])[0]; if (n >= by.get(k).length / 2) code.set(k, c); }
      return (villages = { rows: customers, by, code });
    }
    const codeOf = (u) => String(u || "").toLowerCase().match(/(\d{3,})[a-z]?$/)?.[1] || "";
    function nameLookup(q) {
      if (!customers) return [];
      const words = fold(q).split(" ").filter((w) => w && !/^\d+$/.test(w)), vi = villageIndex(); if (!words.length) return [];
      let vil = "", name = words;
      for (const n of [2, 1]) { const k = words.slice(-n).join(""); if (words.length > n && vi.by.has(k)) { vil = k; name = words.slice(0, -n); break; } }
      const code = vil ? vi.code.get(vil) : "", pool = vil ? vi.by.get(vil) : customers;
      const out = [];
      for (const r of pool) {
        const mine = r._name.split(" "); let score = 0;
        for (const w of name) { const sw = sound(w);
          const hit = mine.includes(w) ? 3 : mine.some((x) => w.length >= 3 && (x.startsWith(w) || (x.length >= 4 && w.startsWith(x)))) || mine.some((x) => sound(x) === sw) ? 2
            : w.length >= 4 && fuzzyHit(sw, mine.map(sound), w.length >= 9 ? 2 : 1) ? 1 : 0;
          if (!hit) { score = -1; break; } score += hit; }
        if (score < 0) continue;
        if (code && codeOf(r.username) === code) score += 1;
        if (sound(String(r.username).toLowerCase().match(/^[a-z]+/)?.[0] || "") === sound(name.join(""))) score += 1; // aprin0904 for "Aprin"
        if (r.isInactive) score -= 2;
        out.push({ r, score });
      }
      return out.sort((a, b) => b.score - a.score || (a.r._name < b.r._name ? -1 : 1)).map((x) => ({ ...x, vil, top: name.length * 3 }));
    }
    const about = (u) => { const r = customers?.find((x) => String(x.username).toLowerCase() === String(u).toLowerCase()); return r ? `${titleCase(r.nama || "")}${r.desa && !fold(r.nama).includes(fold(r.desa)) ? ` · ${titleCase(r.desa)}` : ""}` : ""; };
    async function lookup(row) {
      row.state = "looking"; row.err = "";
      try {
        // every month of that customer in one request (with month=all the server ignores the year); ~3 s each
        const q = row.pick || row.token, low = q.toLowerCase();
        if (!row.pick && /\s/.test(q.trim()) && customers) {
          const hits = nameLookup(q);
          // one clear best (a better score than the next, every name word matching well): taken, but left unticked
          if (hits.length && (hits.length === 1 || hits[0].score > hits[1].score) && hits[0].score >= hits[0].top - 1 && (hits[0].vil || hits.length === 1)) {
            row.pick = hits[0].r.username; row.guess = true; return await lookup(row); }
          if (hits.length) { row.state = "pick"; row.cands = hits.slice(0, 6).map((h) => h.r.username); return; }
        }
        const quick = !row.pick && row.idx?.get(low);
        if (quick) { // straight from the unpaid list: nothing to ask the server
          const mine = [...quick].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate)), last = mine[mine.length - 1];
          row.user = last.radiusUsername; row.name = last.customerName; row.where = [last.desa, last.paket].filter(Boolean).join(" · "); row.paidTo = null;
          row.invs = mine.map((v, i) => ({ no: v.invoiceNumber, period: v.period, amount: Number(v.amount) || 0, status: v.status, hutang: v.dihutangiSampai || "", on: i === 0, recharge: false, radius: null, result: null }));
          row.state = "found"; if (bulk?.skipOlder && bulk.rows.includes(row)) latestOnly(row, true); return;
        }
        const get = (text) => timed(looks, () => api(`/api/finance/invoices/list?month=all&year=${new Date().getFullYear()}&page=1&pageSize=200&q=${encodeURIComponent(text)}`)).then((j) => j.invoices || []);
        const all = [...new Map((await get(q)).map((v) => [v.invoiceNumber, v])).values()];
        const mine = all.filter((v) => String(v.radiusUsername || "").toLowerCase() === low);
        if (!mine.length && !row.pick) {
          // not an exact username: one that starts with it (yudianto0904 → yudianto0904a) is taken but left unticked;
          // otherwise look the name up (liani0904 → "liani") and offer the closest, same area code first
          const starts = [...new Set(all.map((v) => v.radiusUsername).filter((u) => u && u.toLowerCase().startsWith(low)))];
          if (starts.length === 1) { row.pick = starts[0]; row.guess = true; return await lookup(row); }
          let cands = starts;
          if (!cands.length) {
            const letters = low.replace(/[^a-z]+/g, ""), tail = low.match(/\d+[a-z]?$/)?.[0] ?? "";
            const near = letters.length >= 3 ? await get(letters) : [], score = new Map();
            for (const v of near) { const u = String(v.radiusUsername || ""); if (!u) continue;
              const n = (tail && u.toLowerCase().endsWith(tail.replace(/[a-z]$/, "")) || u.toLowerCase().replace(/[a-z]$/, "").endsWith(tail) ? 2 : 0)
                + (u.toLowerCase().startsWith(letters.slice(0, 4)) ? 1 : 0) + (fold(v.customerName).split(" ").some((w) => w === letters || (letters.length >= 5 && w.startsWith(letters.slice(0, -1)))) ? 1 : 0);
              if (n >= 2) score.set(u, Math.max(score.get(u) ?? 0, n)); }
            cands = [...score].sort((a, b) => b[1] - a[1]).map(([u]) => u);
            for (const r of findCustomers(q, 3)) if (!cands.includes(r.username)) cands.push(r.username);
          }
          row.state = cands.length ? "pick" : "none"; row.cands = cands.slice(0, 6); return;
        }
        if (!mine.length) { row.state = "none"; return; }
        mine.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
        const last = mine[mine.length - 1];
        row.user = last.radiusUsername; row.name = last.customerName; row.where = [last.desa, last.paket].filter(Boolean).join(" · ");
        row.paidTo = [...mine].reverse().find((v) => v.status === "Lunas")?.period || "";
        row.invs = mine.filter((v) => UNPAID.has(v.status)).map((v, i) => ({ no: v.invoiceNumber, period: v.period, amount: Number(v.amount) || 0, status: v.status,
          hutang: v.dihutangiSampai || "", on: i === 0 && !row.guess, recharge: false, radius: null, result: null }));
        row.state = "found"; if (bulk?.skipOlder && bulk.rows.includes(row)) latestOnly(row, true);
      } catch (e) { row.state = "error"; row.err = e.message; }
      finally { bulkDraw(); }
    }
    // what paying would do in RADIUS (the ERP's own preview): recharge on where it can and isn't already covered
    async function radius(invs) {
      for (let i = 0; i < invs.length; i += 20) {
        const part = invs.slice(i, i + 20);
        try {
          const j = await api("/api/finance/invoices/mark-paid-radius-preview", { invoiceNumbers: part.map((v) => v.no) });
          for (const it of j.items || []) { const v = part.find((x) => x.no === it.invoiceNumber); if (v) { v.radius = it; v.recharge = !!it.canRecharge && !it.alreadyCovered; } }
        } catch { for (const v of part) v.radius = { failed: true }; }
      }
    }
    // ticking a month ticks the older ones too (the server pays oldest first); unticking clears the newer ones. With
    // "skip older months" on, each month is ticked on its own.
    function tickMonth(row, i, on, st, redraw) { row.invs.forEach((v, j) => { if (st.skipOlder ? j === i : on ? j <= i : j >= i) v.on = on; }); st.armed = 0; redraw(); }
    // The ERP's own exception to oldest-first (Finance → Invoices, "Lunasi walau ada tagihan lebih tua"): for a customer
    // who pays only this month (away, didn't use the internet). The older months stay unpaid; the server wants a note of
    // 10+ letters and logs it as [OVERRIDE tertua-dulu]. Super admin, admin and finance manager always may; other roles
    // only with the ERP's permission "Tandai Lunas walau ada tagihan lebih tua" (finance_lunasi_lewati_tertua), which NOC
    // has by default. The ERP keeps the role's permissions on the signed-in user in localStorage, so that's read here.
    const SKIP_ROLES = ["super_admin", "admin", "finance_manager"], SKIP_PERM = "finance_lunasi_lewati_tertua";
    function maySkip() {
      let u = {}; try { u = JSON.parse(localStorage.getItem("user") || "{}") || {}; } catch {}
      const role = String(u.role || ""), p = u.permissions;
      if (!role || SKIP_ROLES.includes(role)) return true;
      if (Array.isArray(p)) return p.includes(SKIP_PERM);
      if (p && typeof p === "object" && SKIP_PERM in p) return p[SKIP_PERM] === true;
      return /^noc$/i.test(role); // the permission's default
    }
    // the default ticks: the oldest month, or with "latest month only" the newest one alone (a guessed customer stays unticked)
    function latestOnly(row, on) {
      const open = row.invs.filter((v) => !v.result?.ok); if (row.guess || !open.length) return;
      for (const v of open) v.on = on ? v === open[open.length - 1] : v === open[0];
    }
    // months left unpaid below a ticked one: those need the override and a note
    const skippedOf = (row) => { const top = row.invs.map((v) => v.on && !v.result?.ok).lastIndexOf(true); return row.invs.filter((v, j) => j < top && !v.on && !v.result?.ok).length; };
    const chosen = () => bulk.rows.filter((r) => r.state === "found").flatMap((r) => r.invs.filter((v) => v.on && !v.result?.ok).map((v) => [r, v]));
    // Pressing Mark sends the ticked months off as their own list, with this method, date and note, and clears the box
    // for the next one: paste the next collector's list while this one pays. What wasn't sent (not found, a choice to
    // make, nothing ticked) stays here.
    function pay() {
      const ch = chosen(); if (!ch.length) return;
      const rows = [...new Set(ch.map(([r]) => r))];
      const b = { id: `${Date.now()}${Math.random()}`, label: [bulk.method, bulk.note.trim()].filter(Boolean).join(" · "), method: bulk.method, date: bulk.date, note: bulk.note, skipOlder: !!bulk.skipOlder, rows, done: 0, total: 0 };
      bulk.sent.unshift(b);
      dayNote((d) => { for (const r of rows) { d.users[r.user] = { name: r.name, label: b.label, periods: r.invs.filter((v) => v.on && !v.result?.ok).map((v) => v.period), ok: false }; delete d.open[r.token]; } });
      bulk.rows = bulk.rows.filter((r) => !rows.includes(r) && r.state !== "dupe" && !(r.state === "found" && !r.invs.some((v) => !v.result?.ok)));
      bulk.el.querySelector("textarea").value = bulk.rows.map((r) => r.token).join("\n");
      bulk.phase = bulk.rows.length ? "review" : "input"; bulk.armed = 0; bulk.note = ""; bulk.skipOlder = false;
      sendList(b, ch);
    }
    async function sendList(b, ch) {
      await payQueue(ch, b, bulkDraw, "Bulk Lunas (Dock)");
      dayNote((d) => { for (const r of b.rows) { const u = d.users[r.user]; if (!u) continue; const bad = r.invs.find((v) => v.result && !v.result.ok);
        u.ok = !bad && r.invs.some((v) => v.result?.ok); u.why = bad ? `${bad.period}: ${bad.result.text}` : u.ok ? "" : "not paid"; }
        // what this list paid, to check against the cash its collector hands in (a retry recounts it, never twice)
        const paid = b.rows.flatMap((r) => r.invs.filter((v) => v.result?.ok).map((v) => [r, v]));
        (d.lists ||= {})[b.id] = { label: b.label, people: new Set(paid.map(([r]) => r.user)).size, months: paid.length, total: paid.reduce((n, [, v]) => n + v.amount, 0) }; });
      bulkDraw();
    }
    // pays a list of [row, invoice], one request each; a few customers at a time (shared by every list being paid), each
    // customer's months in order (the server pays oldest first). st holds the method, date, note and progress. A month
    // with an unpaid older one left out goes with the ERP's override, only when st.skipOlder is on.
    async function payQueue(queue, st, redraw, defaultNote) {
      if (!queue.length) return;
      st.phase = "paying"; st.stop = false; st.armed = 0; st.done = 0; st.total = queue.length; redraw();
      const groups = [...queue.reduce((m, [row, v]) => (m.get(row) || m.set(row, []).get(row)).push(v) && m, new Map())];
      payingNow++;
      try { await Promise.all(groups.map(([row, invs]) => pays.add(async () => {
        for (const v of invs) { if (st.stop) break; const ok = await payOne(row, v, st, redraw, defaultNote); st.done++; redraw(); if (!ok) break; } // a month that didn't go: the newer ones would be refused
      }))); } finally { payingNow--; }
      st.phase = "done"; redraw();
    }
    async function payOne(row, v, st, redraw, defaultNote) {
      v.result = { busy: true }; redraw();
      const over = !!st.skipOlder && row.invs.slice(0, row.invs.indexOf(v)).some((x) => !x.on && !x.result?.ok);
      try {
        const j = await timed(pays, () => api("/api/finance/invoices/bulk-mark-paid", { invoiceNumbers: [v.no], paymentMethod: st.method, notes: st.note.trim() || defaultNote,
          paymentDate: st.date || undefined, rechargeMap: v.recharge ? { [v.no]: true } : {}, ...(over ? { lunasiWalauAdaTertua: true } : {}) }));
        const sum = j.summary || {}, older = (j.tertuaDulu || [])[0], waiting = (j.results || []).find((x) => x?.belumDiproses), failed = (j.rechargeGagal || [])[0];
        const skip = (j.results || []).find((x) => x?.status === "skip" || x?.status === "error");
        if (sum.marked) { row.paidTo = v.period || row.paidTo; unpaidIdx?.p.then((m) => { const k = String(row.user).toLowerCase(), l = (m.get(k) || []).filter((x) => x.invoiceNumber !== v.no); l.length ? m.set(k, l) : m.delete(k); }).catch(() => {}); } // paid: out of the unpaid list
        v.result = sum.marked ? { ok: true, text: sum.recharged ? "Lunas · recharged" : "Lunas", warn: failed ? `RADIUS recharge failed: ${failed.reason}` : "" }
          : older ? { text: `Skipped: ${older.reason}` } : waiting ? { text: "Not processed yet (server restarting): try again" } : { text: `Skipped${skip?.reason ? `: ${skip.reason}` : ""}` };
      } catch (e) {
        // the request failed, but the server may have saved it anyway (a deploy restarting it mid-request):
        // ask the ERP what the invoice says now, so a retry can't pay it twice
        v.result = { busy: true }; redraw();
        const now = await settled(v.no);
        if (now === "Lunas") { row.paidTo = v.period || row.paidTo; v.result = { ok: true, text: "Lunas (saved, though the answer was lost)" }; }
        else v.result = { text: `${e.message || "Failed"} · ${now ? `checked: still ${now}, safe to try again` : "couldn't check: look at the invoice before trying again"}`, unsure: !now };
      }
      return !!v.result.ok;
    }
    // an invoice's status straight from the ERP, retried a few times while the server comes back
    async function settled(no) {
      for (let i = 0; i < 4; i++) {
        await new Promise((ok) => setTimeout(ok, 2500 + i * 2500));
        try {
          const j = await api(`/api/finance/invoices/list?month=all&year=${new Date().getFullYear()}&page=1&pageSize=20&q=${encodeURIComponent(no)}`);
          const v = (j.invoices || []).find((x) => x.invoiceNumber === no); if (v) return v.status;
        } catch {}
      }
      return null;
    }
    // a customer's unpaid months, each with its RADIUS recharge and, once paid, the result
    function monthRows(r, key, busy, st, redraw) {
      return r.invs.map((v, i) => {
        const m = el("label", "mrow"), cb = el("input"); cb.type = "checkbox"; cb.checked = v.on; cb.disabled = busy || v.result?.ok; cb.dataset.k = `${key}-${i}`;
        cb.onchange = () => tickMonth(r, i, cb.checked, st, redraw);
        const t = el("span"); t.append(v.period || v.no, " ", el("span", v.status === "Jatuh Tempo" ? "late" : "sub", v.status === "Jatuh Tempo" ? "· overdue" : ""));
        m.append(cb, t, el("span", "mono", rupiah(v.amount)));
        const x = el("span", "x");
        if (v.radius?.canRecharge) {
          const l = el("label"), rc = el("input"); rc.type = "checkbox"; rc.checked = v.recharge; rc.disabled = busy || v.result?.ok; rc.dataset.k = `${key}-${i}-r`;
          rc.onchange = () => { v.recharge = rc.checked; st.armed = 0; redraw(); }; rc.onclick = (ev) => ev.stopPropagation();
          l.append(rc, v.radius.alreadyCovered ? "recharge (already covered)" : `recharge RADIUS (expires ${v.radius.expiryDate || "?"})`); x.append(l);
        } else if (v.radius) x.append(el("span", null, v.radius.failed ? "RADIUS preview failed: pays without recharge" : "no RADIUS account linked"));
        if (v.hutang) x.append(el("span", "warn", `promised to pay by ${String(v.hutang).slice(0, 10)}`));
        if (v.result?.busy) x.append(el("span", null, "Paying…"));
        else if (v.result) { x.append(el("span", v.result.ok ? "good" : "late", v.result.text)); if (v.result.warn) x.append(el("span", "warn", v.result.warn)); }
        m.append(x); return m;
      });
    }
    // method, payment date and note
    function payFields(st, busy, key, redraw) {
      const method = el("select", "field"); method.disabled = busy; method.dataset.k = `${key}method`;
      for (const m of METHODS) { const o = el("option", null, m); o.value = m; o.selected = m === st.method; method.append(o); }
      method.onchange = () => { st.method = method.value; st.armed = 0; redraw(); };
      const date = el("input", "field"); date.type = "date"; date.value = st.date; date.max = todayIso(); date.disabled = busy; date.dataset.k = `${key}date`;
      date.onchange = () => { st.date = date.value; st.armed = 0; redraw(); };
      const note = el("input", "field"); note.placeholder = st.defaultNote; note.value = st.note; note.disabled = busy; note.dataset.k = `${key}note`;
      note.oninput = () => { st.note = note.value; st.armed = 0; st.onNote?.(); };
      const lab = (t, f) => { const l = el("label", "lbl"); l.append(t, f); return l; };
      const two = el("div", "row2"); two.append(lab("Method", method), lab("Payment date", date));
      return [two, lab("Note", note)];
    }
    // press once to arm (5 s), again to pay
    // a button that asks for a second click (5 s); quiet: a secondary button until it's armed (one primary per place)
    function armButton(st, label, armedLabel, onPay, redraw, key, quiet) {
      const armed = st.armed > Date.now();
      const btn = el("button", `btn wide ${armed ? "arm" : quiet ? "" : "primary"}`, armed ? armedLabel : label); btn.type = "button"; btn.dataset.k = key;
      btn.onclick = () => { if (st.armed > Date.now()) onPay(); else { st.armed = Date.now() + 5000; redraw(); setTimeout(() => { if (st.armed && st.armed <= Date.now()) { st.armed = 0; redraw(); } }, 5100); } };
      return btn;
    }
    // ---- Pay from the customer card ----
    const bills = new Map(); // username → { row, st, el }
    function payBox(r) {
      let b = bills.get(r.username);
      if (!b || (b.st.phase !== "paying" && Date.now() - b.at > 60000)) { // a minute old: ask again
        b = { at: Date.now(), row: { token: r.username, pick: r.username, state: "looking", invs: [] },
          st: { method: METHODS[0], date: todayIso(), note: "", defaultNote: "Lunas (Dock)", phase: "looking", armed: 0 }, el: el("div", "near bill rise") };
        b.el.style.setProperty("--i", "2"); bills.set(r.username, b);
        const load = async () => { b.row.state = "looking"; b.st.phase = "looking"; billDraw(b); await lookup(b.row); await radius(b.row.invs); b.st.phase = "review"; billDraw(b); };
        b.load = load; load();
      }
      return b.el;
    }
    function billDraw(b) {
      const { row, st } = b, focus = document.activeElement?.dataset?.k, busy = st.phase !== "review" && st.phase !== "done", redraw = () => billDraw(b);
      const open = row.invs.filter((v) => !v.result?.ok), ch = open.filter((v) => v.on), total = ch.reduce((a, v) => a + v.amount, 0);
      const head = el("div", "row"), e = el("div", "eyebrow"); e.style.margin = "0"; e.append("Pay");
      head.append(e, el("span", "sub", row.state === "found" ? (open.length ? `${open.length} unpaid · ${rupiah(open.reduce((a, v) => a + v.amount, 0))}` : `Nothing unpaid${row.paidTo ? ` · paid to ${row.paidTo}` : ""}`) : ""));
      const parts = [head];
      if (row.state === "looking") parts.push(el("p", "note ld", "Loading this customer's bills…"));
      else if (row.state === "error") { parts.push(el("p", "note late", row.err)); const again = el("button", "btn", "Try again"); again.type = "button"; again.onclick = () => b.load(); parts.push(again); }
      else if (row.state !== "found") parts.push(el("p", "note", "No invoices for this username."));
      else {
        parts.push(...monthRows(row, `c${row.user}`, busy, st, redraw));
        if (open.length) {
          if (open.length > 1 || st.skipOlder) {
            const may = maySkip(), sk = el("label", "skipold"), cb = el("input"); cb.type = "checkbox"; cb.checked = !!st.skipOlder;
            cb.disabled = busy || !may; cb.dataset.k = `c${row.user}skip`;
            cb.onchange = () => { st.skipOlder = cb.checked; st.armed = 0;
              if (!cb.checked) { const top = open.map((v) => row.invs.indexOf(v)).filter((j) => row.invs[j].on).pop(); if (top != null) row.invs.forEach((v, j) => { if (j <= top && !v.result?.ok) v.on = true; }); } // back to oldest first
              redraw(); };
            const t = el("span"); t.append(el("b", null, "Skip older months"), el("span", "sub", may ? "Pay only the months you tick, for a customer who was away or didn't use the internet. The older months stay unpaid; the note must say why (10+ letters) and the ERP logs it as [OVERRIDE tertua-dulu]."
              : "Only finance, admin or NOC can skip older months (the ERP's \"Tandai Lunas walau ada tagihan lebih tua\" permission)."));
            sk.append(cb, t); parts.push(sk);
          }
          const f = el("div", "bform"); f.append(...payFields(st, busy, `c${row.user}`, redraw)); parts.push(f);
          const what = ch.length === 1 ? ch[0].period : `${ch.length} months`, rc = ch.filter((v) => v.recharge).length;
          const newest = ch.length ? row.invs.indexOf(ch[ch.length - 1]) : -1, skipped = st.skipOlder ? open.filter((v) => !v.on && row.invs.indexOf(v) < newest).length : 0;
          if (st.phase === "paying") { const s = el("button", "btn wide", `Paying ${Math.min(st.done + 1, st.total)} of ${st.total}…`); s.type = "button"; s.disabled = true; parts.push(s); }
          else { const btn = armButton(st, ch.length ? `Mark ${what} Lunas · ${rupiah(total)}${skipped ? ` · skip ${skipped} older` : ""}${rc ? " · recharge" : ""}` : "Tick a month to pay",
              `Click again: ${what} paid by ${st.method}, ${rupiah(total)}${skipped ? `, ${skipped} older left unpaid` : ""}`, () => payQueue(ch.map((v) => [row, v]), st, redraw, st.defaultNote), redraw, `c${row.user}pay`);
            btn.style.marginTop = "10px"; parts.push(btn);
            const why = el("p", "note warn"); why.hidden = true; parts.push(why);
            // skipping needs the reason first; checked as you type, without redrawing the note you're typing in
            (st.onNote = () => { const short = !!skipped && st.note.trim().length < 10; btn.disabled = !ch.length || short;
              why.hidden = !short; why.textContent = `Write in Note why the older months are skipped (${st.note.trim().length}/10 letters), e.g. "pelanggan di luar kota Oktober".`; })(); }
        } else if (st.phase === "done") parts.push(el("p", "note good", "Paid."));
      }
      b.el.replaceChildren(...parts);
      if (focus && b.el.isConnected) b.el.querySelector(`[data-k="${focus}"]`)?.focus();
    }
    function bulkView() {
      if (bulk.el) return bulk.el;
      const wrap = el("div", "bulk");
      const head = el("div", "head"), e = el("div", "eyebrow"); e.append("Bulk Lunas");
      const back = el("button", "back", "← Back"); back.type = "button"; back.onclick = () => { view.mode = null; drawBody(); panel.querySelector("input")?.focus(); };
      head.append(e, back);
      const ta = el("textarea", "field"); ta.placeholder = "Paste usernames, names with their village, or a WhatsApp chat"; ta.setAttribute("aria-label", "Usernames"); ta.spellcheck = false;
      ta.onpaste = () => setTimeout(() => find(), 0);
      ta.onkeydown = (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); find(); } };
      // while looking: Stop, or Find again once the box has changed
      const go = el("button", "btn", "Find them"); go.type = "button"; go.onclick = () => (bulk.phase === "looking" && ta.value === bulk.lastText ? stopFind() : find());
      ta.oninput = () => findLabel(); go.style.marginTop = "8px"; go.dataset.k = "find";
      wrap.append(head, el("div", "bday"), el("div", "bsent"), ta, go, el("div", "bform"), el("div", "blist"), el("div", "bpay"));
      return (bulk.el = wrap);
    }
    function bulkDraw() {
      if (!bulk?.el) return;
      const list = bulk.el.querySelector(".blist"), form = bulk.el.querySelector(".bform"), foot = bulk.el.querySelector(".bpay"), focus = document.activeElement?.dataset?.k;
      const busy = bulk.phase === "looking";
      dayDraw(bulk.el.querySelector(".bday")); bulk.el.querySelector(".bsent").replaceChildren(...bulk.sent.map(sentView));
      findLabel();
      const rows = [];
      for (const [ri, r] of bulk.rows.entries()) {
        const box = el("div", `brow${r.shown ? "" : " rise"}${r.state === "found" && r.invs.length ? "" : " off"}`); box.style.setProperty("--i", String(Math.min(ri, 12))); r.shown = true;
        const h = el("div", "h");
        if (r.state === "found") {
          h.append(el("b", null, r.name || r.user), el("span", `mono${r.guess ? " warn" : ""}`, r.user.toLowerCase() !== r.token.toLowerCase() ? `${r.token} → ${r.user}` : r.user)); box.append(h);
          if (r.guess && r.invs.length) box.append(el("div", "sub warn", /\s/.test(r.token.trim()) ? "Found by name and village: tick it if this is the right customer" : "Not the exact username you pasted: tick it if this is the right customer"));
          if (r.guess && !busy && !r.invs.some((v) => v.result)) box.append(rowSearch(r, ri));
          box.append(el("div", "sub", [r.where, r.paidTo ? `paid to ${r.paidTo}` : r.paidTo === null ? "" : "nothing paid yet"].filter(Boolean).join(" · ")));
          if (!r.invs.length) box.append(el("div", "sub good", "Nothing unpaid"));
          box.append(...monthRows(r, ri, busy, bulk, bulkDraw));
        } else {
          h.append(el("b", null, r.token), el("span", "mono", { looking: "looking…", none: "not found", pick: "which one?", dupe: "listed twice", error: "failed", stopped: "stopped" }[r.state])); box.append(h);
          if (r.state === "error") box.append(el("div", "sub late", r.err));
          if (r.state === "dupe") box.append(el("div", "sub", "Same customer as a line above: shown once"));
          if (r.state === "stopped") box.append(el("div", "sub", "Not looked up: press Find to look it up"));
          if (r.state === "none") box.append(el("div", "sub", "No invoice has this username or anything close. Check the spelling."));
          if (r.state === "pick") box.append(el("div", "sub", /\s/.test(r.token.trim()) ? "More than one customer fits: which one?" : "No exact username: is it one of these?"));
          if (r.state === "pick" || r.state === "error") {
            const p = el("div", "picks");
            for (const c of r.state === "pick" ? r.cands : [r.pick || r.token]) { const b = el("button", "btn", c), who = r.state === "pick" ? about(c) : ""; if (who) b.append(el("span", "who", ` · ${who}`)); b.type = "button"; b.disabled = busy;
              b.onclick = async () => { r.pick = c; r.guess = false; await lookup(r); await radius(r.invs); bulkDraw(); }; p.append(b); }
            box.append(p);
          }
          if (["pick", "none", "error", "stopped"].includes(r.state) && !busy) box.append(rowSearch(r, ri));
        }
        rows.push(box);
      }
      list.replaceChildren(...rows);
      // the pay bar
      const ch = chosen(), people = new Set(ch.map(([r]) => r.user)).size, total = ch.reduce((a, [, v]) => a + v.amount, 0), recharges = ch.filter(([, v]) => v.recharge).length;
      const parts = [], fields = [];
      if (bulk.rows.length && bulk.phase !== "looking") {
        const found = bulk.rows.filter((r) => r.state === "found").length, open = bulk.rows.length - found - bulk.rows.filter((r) => r.state === "dupe").length;
        const sum = el("div", "sum"); sum.append(el("span", null, `${found} of ${bulk.rows.length} found${open ? ` · ${open} need a look` : ""}`), el("b", null, `${ch.length} invoices · ${rupiah(total)}`));
        fields.push(...payFields(bulk, busy, "", bulkDraw)); parts.push(sum);
        if (bulk.rows.some((r) => r.state === "found" && r.invs.filter((v) => !v.result?.ok).length > 1) || bulk.skipOlder) {
          const may = maySkip(), sk = el("label", "skipold"), cb = el("input"); cb.type = "checkbox"; cb.checked = !!bulk.skipOlder;
          cb.disabled = busy || !may; cb.dataset.k = "skip";
          cb.onchange = () => { bulk.skipOlder = cb.checked; bulk.armed = 0; for (const r of bulk.rows) if (r.state === "found") latestOnly(r, cb.checked); bulkDraw(); };
          const t = el("span"); t.append(el("b", null, "Latest month only"), el("span", "sub", may ? "Ticks each customer's newest month alone; you can still tick others yourself. The older months stay unpaid; the note must say why (10+ letters) and the ERP logs it as [OVERRIDE tertua-dulu]."
            : "Only finance, admin or NOC can skip older months (the ERP's \"Tandai Lunas walau ada tagihan lebih tua\" permission)."));
          sk.append(cb, t); fields.push(sk);
        }
        {
          const skipped = bulk.skipOlder ? bulk.rows.filter((r) => r.state === "found").reduce((n, r) => n + skippedOf(r), 0) : 0;
          const btn = armButton(bulk, ch.length ? `Mark ${ch.length} Lunas · ${rupiah(total)}${skipped ? ` · skip ${skipped} older` : ""}${recharges ? ` · ${recharges} recharge` : ""}` : "Tick the months to pay",
            `Click again: mark ${ch.length} paid (${people} customers, ${rupiah(total)})${skipped ? `, ${skipped} older left unpaid` : ""}`, pay, bulkDraw, "pay");
          const why = el("p", "note warn"); why.hidden = true;
          parts.push(btn, why);
          // skipping needs the reason first; checked as you type, without redrawing the note you're typing in
          (bulk.onNote = () => { const short = !!skipped && bulk.note.trim().length < 10; btn.disabled = !ch.length || short;
            why.hidden = !short; why.textContent = `Write in Note why the older months are skipped (${bulk.note.trim().length}/10 letters), e.g. "pelanggan di luar kota".`; })();
        }
      }
      form.replaceChildren(...fields); foot.replaceChildren(...parts); foot.hidden = !parts.length;
      if (bulk.sent.length && !bulk.rows.length) list.replaceChildren(el("p", "note", "Paste the next list: the ones above keep paying meanwhile."));
      if (focus) bulk.el.querySelector(`[data-k="${focus}"]`)?.focus();
    }
    // a list sent to be paid: its own progress and Stop, then what didn't go, to try again
    function sentView(b) {
      const box = el("div", "brow sent"), all = b.rows.flatMap((r) => r.invs.filter((v) => v.result).map((v) => [r, v]));
      const ok = all.filter(([, v]) => v.result.ok).length, bad = b.phase === "done" ? all.filter(([, v]) => !v.result.ok && !v.result.busy) : [];
      const h = el("div", "h"); h.append(el("b", null, b.label), el("span", "mono", b.phase === "paying" ? `${b.done} of ${b.total}` : `${ok} Lunas${bad.length ? ` · ${bad.length} not` : ""}`)); box.append(h);
      const acts = el("div", "picks"), btn = (label, fn) => { const x = el("button", "btn", label); x.type = "button"; x.onclick = fn; acts.append(x); return x; };
      if (b.phase === "paying") {
        const bar = el("div", "bar"), i = el("i"); i.style.width = `${(b.done / b.total) * 100}%`; bar.append(i); box.append(bar);
        btn(b.stop ? "Stopping after the ones in progress…" : "Stop", () => { b.stop = true; bulkDraw(); }).disabled = !!b.stop;
      } else {
        for (const [r, v] of bad) box.append(el("div", "sub late", `${r.name || r.user} · ${v.period || v.no}: ${v.result.text}`));
        const again = bad.filter(([, v]) => !v.result.unsure); // an answer lost without a check: look at the invoice first
        if (again.length) btn(`Try ${again.length} again`, () => { for (const [, v] of again) v.result = null; sendList(b, again.map(([r]) => r).filter((r, i, a) => a.indexOf(r) === i).flatMap((r) => r.invs.filter((v) => v.on && !v.result?.ok && !v.result?.unsure).map((v) => [r, v]))); });
        btn("Clear", () => { bulk.sent = bulk.sent.filter((x) => x !== b); bulkDraw(); });
      }
      if (acts.childNodes.length) box.append(acts);
      return box;
    }
    // the end-of-day check: everyone from today's lists that isn't paid, and the lines never sorted out
    function dayDraw(box) {
      const d = today(), users = Object.entries(d.users), paid = users.filter(([, u]) => u.ok).length;
      const left = [...users.filter(([, u]) => !u.ok).map(([user, u]) => ({ token: user, text: `${u.name || user} · ${u.label}${u.why ? ` · ${u.why}` : ""}` })),
        ...Object.entries(d.open).map(([token, label]) => ({ token, text: `${token} · ${label} · never found` }))];
      if (!users.length && !left.length) { box.replaceChildren(); return; }
      const det = el("details", "dayck"); det.open = !!bulk.dayOpen; det.ontoggle = () => { bulk.dayOpen = det.open; };
      det.append(el("summary", null, `Today: ${paid} paid${left.length ? ` · ${left.length} not yet` : ""}`));
      // per collector: the lists with the same method and note added up
      const by = new Map(); for (const x of Object.values(d.lists || {})) { const t = by.get(x.label) || by.set(x.label, { people: 0, months: 0, total: 0 }).get(x.label); t.people += x.people; t.months += x.months; t.total += x.total; }
      if (by.size) {
        const tot = el("div", "tots"), lines = [...by].sort((a, b) => b[1].total - a[1].total);
        for (const [label, t] of lines) { const r = el("div", "tot"); r.append(el("span", null, label), el("span", "mono", `${t.people} · ${rupiah(t.total)}`)); tot.append(r); }
        const all = lines.reduce((n, [, t]) => n + t.total, 0), sumR = el("div", "tot all"); sumR.append(el("span", null, "All"), el("span", "mono", rupiah(all))); tot.append(sumR);
        const cp = el("button", "btn", "Copy totals"); cp.type = "button";
        cp.onclick = () => copy([`Setoran ${d.day}`, ...lines.map(([label, t]) => `${label}: ${t.people} pelanggan, ${rupiah(t.total)}`), `Total: ${rupiah(all)}`].join("\n"), cp);
        det.append(tot, cp);
      }
      for (const x of left.slice(0, 200)) det.append(el("div", "sub", x.text));
      if (left.length) {
        const acts = el("div", "picks"), b = el("button", "btn", `Put the ${left.length} here to check again`); b.type = "button";
        b.onclick = () => { const ta = bulk.el.querySelector("textarea"); ta.value = [ta.value.trim(), ...left.map((x) => x.token)].filter(Boolean).join("\n"); find(); }; acts.append(b);
        // lines never found (a typo, a chat line read wrong) are forgotten here; what was paid and the totals stay
        const open = Object.keys(d.open).length;
        if (open) { const c = el("button", "btn", `Forget the ${open} never found`); c.type = "button"; c.onclick = () => { dayNote((x) => { x.open = {}; }); bulkDraw(); }; acts.append(c); }
        det.append(acts);
      }
      box.replaceChildren(det);
    }
    function findLabel() {
      const b = bulk?.el?.querySelector('[data-k="find"]'); if (!b) return;
      const looking = bulk.phase === "looking", changed = bulk.el.querySelector("textarea").value !== bulk.lastText;
      b.textContent = looking && changed ? "Find again (drops the old search)" : `${looking ? `Looking… ${bulk.rows.filter((r) => r.state !== "looking").length}/${bulk.rows.length}${bulk.loading ? ` (${bulk.loading.replace(/^Loading /, "").replace(/…/, "")})` : ""}` : bulk.loading || (bulk.rows.length ? "Find again" : "Find them")}${looking ? " · Stop" : ""}`;
    }
    // a line's customer found by hand: type a name, username or phone. The Dock's customer list answers at once; when it
    // has nothing, the ERP's invoices are searched. Picking one looks that customer up for this line.
    function rowSearch(r, ri) {
      const wrap = el("div", "rsearch"), inp = el("input", "field"), out = el("div", "picks");
      inp.placeholder = r.state === "found" ? "Not this one? Search the customer" : "Search the customer: name, username or phone"; inp.value = r.q || ""; inp.dataset.k = `q${ri}`;
      inp.setAttribute("aria-label", `Search the customer for ${r.token}`);
      const pickBtn = ([u, who]) => { const b = el("button", "btn", u); if (who) b.append(el("span", "who", ` · ${who}`)); b.type = "button";
        b.onclick = async () => { r.pick = u; r.guess = false; r.q = ""; r.qres = null; r.state = "looking"; bulkDraw(); await lookup(r); await radius(r.invs); bulkDraw(); }; return b; };
      const who = (name, desa) => [titleCase(name || ""), desa && !fold(name).includes(fold(desa)) ? titleCase(desa) : ""].filter(Boolean).join(" · "); // the village, unless the name has it
      const put = (list) => out.replaceChildren(...(list.length ? list.map(pickBtn) : [el("span", "sub", "No customer matches")]));
      const show = async () => {
        const q = (r.q = inp.value).trim(); clearTimeout(r.qt); if (q.length < 2) { out.replaceChildren(); return; }
        if (r.qres?.q === q) return put(r.qres.list); // the same search, kept through a redraw
        let list = findCustomers(q, 6).map((c) => [c.username, who(c.nama, c.desa)]);
        if (!list.length && q.length >= 3) {
          out.replaceChildren(el("span", "sub", "Searching the ERP…"));
          await new Promise((ok) => { r.qt = setTimeout(ok, 400); }); if (inp.value.trim() !== q) return;
          try { const j = await api(`/api/finance/invoices/list?month=all&year=${new Date().getFullYear()}&page=1&pageSize=50&q=${encodeURIComponent(q)}`), m = new Map();
            for (const v of j.invoices || []) if (v.radiusUsername && !m.has(v.radiusUsername)) m.set(v.radiusUsername, who(v.customerName, v.desa));
            list = [...m].slice(0, 6); } catch { list = []; }
          if (inp.value.trim() !== q) return;
        }
        r.qres = { q, list }; if (inp.isConnected) put(list);
      };
      inp.oninput = show; if (r.q) show();
      wrap.append(inp, out); return wrap;
    }
    // ---- Outage radar ----
    // Every 5 minutes one ERP tab reads the LDN panel's router feed (how many sessions each router has open right now,
    // 20 KB) and keeps 48 hours of it, so each router has its own usual level; well below its last two hours is an
    // outage, and the Dock button gets a red dot. Opening a router reads the live session list (6 MB, ~1 s) to show
    // which of its customers are offline, by village and on a map.
    const RADAR_AT = "erpDock.radarAt", RADAR_EVERY = 5 * 60000, RADAR_KEEP = 48 * 3600000;
    let radar = null, radarOff = "", radarDrawn = 0, areas = null, live = null, liveLoading = null;
    // each session's byte counters at the last two readings give its rate between them (see Traffic)
    let lastLive = null; const liveRates = new Map();
    const median = (a) => { const x = a.filter((v) => v != null).sort((p, q) => p - q); return x.length ? x[Math.floor(x.length / 2)] : null; };
    const hhmm = (t) => new Date(t).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    async function radarTick(force) {
      if (radarOff && !force) return;
      const last = Number(ls.get(RADAR_AT, 0)); let fetched = false;
      if (force || Date.now() - last >= RADAR_EVERY) {
        ls.set(RADAR_AT, Date.now()); // the other tabs wait
        try {
          const ov = await api("/api/admin/ldn-radius/panel?view=overview");
          const hist = (await idbGet("radar")) || { s: [] }, c = {};
          for (const f of ov.feed || []) c[f.nasname] = Number(f.open) || 0;
          hist.s = [...hist.s.filter((x) => x.t > Date.now() - RADAR_KEEP), { t: Date.now(), c }];
          hist.feed = (ov.feed || []).map((f) => ({ ip: f.nasname, name: f.shortname, open: Number(f.open) || 0, healthy: !!f.healthy, newest: f.newest }));
          hist.at = Date.now(); radarOff = ""; fetched = true;
          await idbPut("radar", hist);
        } catch (e) {
          ls.set(RADAR_AT, last);
          if (/HTTP 40[13]|izin|akses|forbidden/i.test(e.message)) radarOff = "Your account can't read the LDN panel, so the radar can't run.";
          else if (force) radarOff = e.message;
        }
      }
      const hist = await idbGet("radar");
      radar = hist ? assess(hist) : null;
      // the router map's view: a router it can't reach is down now (its sessions stay "open" in RADIUS for a while)
      if (fetched || panel) await mapDownRead().then((list) => { if (list) ls.set(MAP_DOWN, { at: Date.now(), list }); }).catch(() => {});
      const md = ls.get(MAP_DOWN); if (radar && md?.list && Date.now() - md.at < 6 * 60000) applyMapDown(radar, md.list);
      feedStuck.clear(); for (const x of radar?.list || []) if (x.level === "nofeed") feedStuck.set(roWord(x.name), x.since || hist.at);
      if (fetched) { linkSample().catch(() => {}); bwLoad(true).catch(() => {}); } // each link's load, for its peak hours
      if (fetched) pathMapLoad().then((m) => { const text = erpTopoText(m); if (text) { ls.set(TOPO_ERP, { text, at: Date.now() }); topoMemo = null; } }).catch(() => {}); // the ERP's router map, for the radar's topology
      if (fetched) incRadar(radar).catch(() => {}); // only the tab that took the reading: one alert, not one per tab
      if (fab) { const a = radar?.alerts ?? []; fab.classList.toggle("alert", a.length > 0); fab.title = a.length ? `Dock (Alt+K): outage on ${a.map((x) => x.name).join(", ")}` : "Dock (Alt+K)"; }
      if (panel && (view.mode === "radar" || (!view.q.trim() && !view.card && !view.mode)) && radar?.at !== radarDrawn) drawBody();
    }
    // each router against its own last two hours (ignoring the latest 20 minutes): down below 30%, a drop from 8 or 10%;
    // a feed that stopped with its count still near usual is "nofeed": the ERP stopped hearing from the router, so the
    // count is frozen, not a measured outage (the router, or only its RADIUS accounting, may be down: check it)
    function assess(hist) {
      const now = Date.now(), samples = hist.s || [], list = [];
      for (const f of hist.feed || []) {
        const vals = samples.map((x) => [x.t, x.c[f.ip]]).filter(([, v]) => v != null);
        const usual = median(vals.filter(([t]) => t < now - 20 * 60000 && t > now - 120 * 60000).map(([, v]) => v));
        const cur = f.open, gap = usual == null ? 0 : usual - cur, step = usual == null ? 0 : Math.max(8, usual * 0.1);
        let level = "ok";
        if (usual == null) level = cur > 0 ? "learning" : "silent";
        else if (usual < 5 && cur < 5) level = "silent";
        else if (cur <= usual * 0.3) level = "down";
        else if (!f.healthy && usual >= 10) level = "nofeed";
        else if (gap >= step) level = "drop";
        let since = null; // when the dip began
        if (level === "nofeed") since = Date.parse(f.newest) || null;
        else if (level === "down" || level === "drop") for (let i = vals.length - 1; i >= 0 && vals[i][1] <= usual - step / 2; i--) since = vals[i][0];
        list.push({ ...f, usual, gap, level, since, series: vals.filter(([t]) => t > now - 24 * 3600000) });
      }
      const rank = { down: 0, nofeed: 1, drop: 2, learning: 3, ok: 4, silent: 5 };
      list.sort((a, b) => rank[a.level] - rank[b.level] || b.open - a.open);
      const alerts = list.filter((x) => x.level === "down" || x.level === "drop" || x.level === "nofeed"), watched = list.filter((x) => x.level !== "silent");
      return { at: hist.at, list, alerts, wide: watched.length >= 4 && alerts.filter((x) => x.level !== "nofeed").length >= watched.length * 0.6, learning: !samples.length || now - samples[0].t < 25 * 60000 };
    }
    const nameNorm = (n) => String(n || "").toUpperCase().replace(/^RO[\s-]+/, "").trim();
    async function areaNames() {
      if (areas && Date.now() - areas.at < 30 * 60000) return areas;
      try { const j = await api("/api/admin/ldn-radius/panel?view=area-summary"); areas = { at: Date.now(), rows: j.rows || [] }; } catch { areas = { at: Date.now(), rows: [] }; }
      return areas;
    }
    // the live sessions: who is online right now, on which router, for how long
    function liveSessions() {
      if (live && Date.now() - live.at < 2 * 60000) return Promise.resolve(live);
      return (liveLoading ||= api("/api/admin/ldn-radius/panel?view=online").then((j) => {
        const by = new Map(); for (const x of j.sessions || []) by.set(String(x.username).toLowerCase(), { ip: x.nasipaddress, up: Number(x.uptimeSec) || 0, addr: x.framedipaddress, ro: x.router, type: x.userType,
          start: Date.parse(x.acctstarttime) || 0, upd: Date.parse(x.acctupdatetime) || 0, mac: x.mac || "", dl: Number(x.download) || 0, ul: Number(x.upload) || 0, sid: x.acctsessionid || "" });
        if (lastLive) for (const [u, s] of by) { const p = lastLive.by.get(u);
          if (p && p.sid === s.sid && s.upd > p.upd && s.dl >= p.dl && s.ul >= p.ul) liveRates.set(u, { down: ((s.dl - p.dl) * 8000) / (s.upd - p.upd), up: ((s.ul - p.ul) * 8000) / (s.upd - p.upd), from: p.upd, to: s.upd }); }
        return (live = lastLive = { at: Date.now(), by });
      }).finally(() => { liveLoading = null; }));
    }
    // ---- Network topology: where an outage starts ----
    // The links between routers as the NOC's map draws them, kept in this browser only (Outage radar → Topology), one
    // line per router and what hangs below it: "RO UPSTREAM > RO A, RO B". A name alone on a line is a router with
    // nothing below it. With the map, routers that fall together are read as one fault: the highest one down and
    // everything behind it, rather than an alert each. A router the feed doesn't report (an aggregation router with no
    // customers of its own) still links what's below it; two or more of its branches failing at once points at it.
    const TOPO = "erpDock.topology", TOPO_ERP = "erpDock.topologyErp"; // pasted by hand; else the ERP's router map, as text (kept by the radar)
    const topoKey = (s) => String(s || "").toUpperCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim().replace(/^RO /, "");
    let topoMemo = null;
    function topology() {
      const own = String(ls.get(TOPO, "") || ""), text = own || String(ls.get(TOPO_ERP)?.text || "");
      if (topoMemo?.text === text) return topoMemo;
      const up = new Map(), down = new Map(), names = new Map(), add = (s) => { const k = topoKey(s); if (k && !names.has(k)) names.set(k, s.trim().toUpperCase()); return k; };
      for (const line of text.split("\n")) {
        const [a, b] = line.split(">"), p = add(a || ""); if (!p || b == null) continue;
        for (const c of b.split(",")) { const k = add(c); if (!k || k === p) continue;
          (up.get(k) || up.set(k, []).get(k)).push(p); const d = down.get(p) || down.set(p, []).get(p); if (!d.includes(k)) d.push(k); }
      }
      return (topoMemo = { text, up, down, names, erp: !own && !!text });
    }
    // each node's reading in the feed: the same name, else the longest name it starts with (RO PUNUNG NEW is PUNUNG),
    // else the only node starting with the same word (RO PACITAN 2116 is PACITAN KOTA); of several feed routers on one node, the busiest (an old one sits at 0)
    function topoState(topo, list) {
      const first = new Map(); for (const k of topo.names.keys()) { const w = k.split(" ")[0]; first.set(w, first.has(w) ? null : k); }
      const at = new Map();
      const pre = (k) => [...topo.names.keys()].filter((t) => k.startsWith(`${t} `)).sort((a, b) => b.length - a.length)[0];
      for (const x of list) { const k = topoKey(x.name), node = topo.names.has(k) ? k : pre(k) || first.get(k.split(" ")[0]);
        if (node && (!at.has(node) || (x.usual ?? x.open) > (at.get(node).usual ?? at.get(node).open))) at.set(node, x); }
      return at;
    }
    const topoBad = (x) => !!x && (x.level === "down" || x.level === "nofeed" || x.level === "drop");
    // the faults: each failing router whose upstream is fine heads one, with everything failing behind it; a router the
    // feed doesn't see, or one that is fine, with two or more failing branches, heads the lot instead
    function topoFaults(radar) {
      const topo = topology(); if (!topo.names.size || !radar) return null;
      const at = topoState(topo, radar.list), bad = (k) => topoBad(at.get(k));
      // only a router that is down (or silent) explains what's behind it; one merely dropping doesn't take in a branch
      // that is down below it: that branch is its own fault (RO A −15% and RO B under it at 5%: start at B)
      const severe = (k) => ["down", "nofeed"].includes(at.get(k)?.level);
      const heads = [...topo.names.keys()].filter((k) => bad(k) && !(topo.up.get(k) || []).some(severe));
      const behind = (k, out = []) => { for (const c of topo.down.get(k) || []) { if (heads.includes(c)) continue; if (bad(c)) out.push(c); behind(c, out); } return out; };
      const faults = [], taken = new Set();
      // shared parents first, deepest first, so a split under a split names the nearer one
      const depth = (k, seen = new Set()) => { if (seen.has(k)) return 0; seen.add(k); return 1 + Math.max(0, ...(topo.up.get(k) || []).map((p) => depth(p, seen))); };
      const parents = [...new Set(heads.flatMap((k) => topo.up.get(k) || []))].sort((a, b) => depth(b) - depth(a));
      for (const p of parents) {
        const mine = heads.filter((k) => !taken.has(k) && (topo.up.get(k) || []).includes(p));
        if (mine.length < 2) continue;
        for (const k of mine) taken.add(k);
        faults.push({ at: p, x: at.get(p) || null, split: true, heads: mine, behind: mine.flatMap((k) => [k, ...behind(k)]) });
      }
      for (const k of heads) if (!taken.has(k)) faults.push({ at: k, x: at.get(k), split: false, heads: [k], behind: behind(k) });
      const under = (k, p) => (topo.up.get(k) || []).some((u) => u === p || under(u, p));
      for (const f of faults) f.apart = faults.filter((g) => g !== f && !f.split && under(g.at, f.at)).map((g) => g.at); // branches below with a card of their own
      for (const f of faults) f.lost = [...(f.x && topoBad(f.x) ? [f.x] : []), ...f.behind.map((k) => at.get(k)).filter(Boolean)].reduce((n, x) => n + Math.max(0, x.gap || 0), 0);
      return { topo, at, faults: faults.sort((a, b) => b.lost - a.lost) };
    }
    const topoName = (topo, k) => topo.names.get(k) || k;
    // the customers behind a point on the map: it and everything below it, each router's usual count (online on a normal
    // day) and how many are online now; an outage there reaches about that many
    function behindOf(t, k) {
      const all = [], walk = (x) => { if (all.includes(x)) return; all.push(x); for (const c of t.topo.down.get(x) || []) walk(c); }; walk(k);
      const rs = all.map((x) => t.at.get(x)).filter(Boolean);
      return rs.length ? { usual: rs.reduce((n, x) => n + (x.usual ?? x.open ?? 0), 0), now: rs.reduce((n, x) => n + (x.open || 0), 0), routers: rs.length } : null;
    }
    function reachText(x) {
      return !x ? "" : x.modems ? `${x.modems.toLocaleString("id-ID")} modems hang off it`
        : x.usual ? `about ${x.usual.toLocaleString("id-ID")} customers are usually online behind it${x.now < x.usual * 0.9 ? `, ${x.now.toLocaleString("id-ID")} now` : ""}` : "";
    }
    // one sentence per fault, for the radar and the copied report
    function faultText(t, f) {
      const n = (k) => topoName(t.topo, k), lv = (x) => (x ? { down: "down", nofeed: "no data", drop: "dropping" }[x.level] || "" : "");
      const list = f.behind.map((k) => `${n(k)} (${lv(t.at.get(k))})`);
      if (f.split) {
        const self = !f.x ? "reports no customers of its own" : topoBad(f.x) ? `is ${lv(f.x)} too` : "is fine";
        return { head: `Likely at ${n(f.at)}: ${f.heads.length} branches below it failing at once`,
          body: `${n(f.at)} ${self}. Behind it: ${list.join(", ")}. The fault is most likely ${f.x && !topoBad(f.x) ? `on ${n(f.at)}'s ports or links toward them` : `${n(f.at)} itself or its uplink`}.` };
      }
      const ups = (t.topo.up.get(f.at) || []).map(n).join(" / "), upBad = (t.topo.up.get(f.at) || []).filter((k) => topoBad(t.at.get(k)));
      const also = upBad.length ? ` ${upBad.map((k) => `${n(k)} upstream is ${lv(t.at.get(k))} too`).join("; ")}.` : "";
      return { head: `${n(f.at)} ${lv(f.x)}${f.behind.length ? ` and ${f.behind.length} behind it` : ""}`,
        body: (f.behind.length ? `Behind it: ${list.join(", ")}: those follow from ${n(f.at)}, so start there${ups ? ` (or its link from ${ups})` : ""}.`
          : `${f.apart.length ? `Apart from ${f.apart.map(n).join(", ")} (a card of its own), nothing below it is failing` : "Nothing below it on the map is failing"}${ups && !upBad.length ? `; ${ups} upstream is fine` : ""}: the fault is at ${n(f.at)}${ups ? `, its link from ${ups}` : ""} or on its own customers' side.`) + also };
    }
    // the map as an indented list with each router's state, from the top
    function topoTree(t, open) {
      const box = el("div", "topo"), seen = new Set();
      const tops = [...t.topo.names.keys()].filter((k) => !(t.topo.up.get(k) || []).length);
      const row = (k, d) => {
        if (seen.has(k)) return; seen.add(k);
        const x = t.at.get(k), b = el("button", "item trow"); b.type = "button"; b.style.paddingLeft = `${10 + d * 16}px`;
        const st = !x ? "" : x.level === "nofeed" ? "drop" : x.level === "learning" ? "" : x.level;
        b.append(el("span", `dot ${st}`), el("span", "t", topoName(t.topo, k)),
          el("span", "n", !x ? (/^OLT\b/.test(k) ? "OLT" : "no feed") : x.level === "nofeed" ? "no data" : `${x.open}${x.usual != null ? ` / ${x.usual}` : ""}`));
        if (x) b.onclick = () => open(x.ip); else b.disabled = true;
        box.append(b);
        for (const c of t.topo.down.get(k) || []) row(c, d + 1);
      };
      for (const k of tops) row(k, 0);
      return box;
    }
    // the editor: paste the map as text; shows which names found a router in the feed
    function topoEditor(done) {
      const box = el("div", "card topoedit"), ta = el("textarea", "field"); ta.value = topology().text; ta.rows = 14; ta.spellcheck = false;
      ta.placeholder = "RO UPSTREAM > RO A, RO B\nRO A > RO C, OLT D\nRO LONE";
      const said = el("p", "note");
      const check = () => { const keep = topoMemo, saved = ls.get(TOPO, ""); topoMemo = null; ls.set(TOPO, ta.value);
        const t = topology(), at = topoState(t, radar?.list || []); ls.set(TOPO, saved); topoMemo = keep;
        const miss = [...t.names.keys()].filter((k) => !at.has(k) && !/^OLT\b/.test(k));
        said.textContent = !t.names.size ? "One line per router: the router, then > and the routers and OLTs below it, separated by commas."
          : `${t.names.size} names, ${at.size} found in the router feed${miss.length ? `. Not in the feed (fine for an aggregation router with no customers): ${miss.map((k) => t.names.get(k)).join(", ")}` : ""}.`; };
      ta.oninput = check; check();
      const acts = el("div", "actions"), save = el("button", "btn primary", "Save"), cancel = el("button", "btn", "Cancel"); save.type = cancel.type = "button";
      save.onclick = () => { ls.set(TOPO, ta.value.trim()); topoMemo = null; done(); }; cancel.onclick = done;
      acts.append(save, cancel);
      const erp = ls.get(TOPO_ERP);
      box.append(el("div", "eyebrow", "Network topology"), el("p", "note", erp?.text ? `Empty: the ERP's router map is used (Network → Topology, read ${ago(erp.at)}). Text here replaces it, in this browser only. Each line: a router, then > and what's below it.` : "Kept in this browser only. Each line: a router, then > and what's below it."), ta, said, acts);
      return box;
    }
    // ---- Drop log ----
    // The ERP keeps no history of when a customer's line went down (RADIUS only counts sessions, the OLT lists say online
    // or offline). So every 15 minutes one ERP tab reads the live session list (6 MB, ~1 s) and keeps, per customer, the
    // start of every session seen in the last 7 days (each new one is a reconnect, at its exact time) and the last time
    // they were seen online; someone online in one reading and gone in the next went down between the two.
    const DROP_AT = "erpDock.dropAt", DROP_EVERY = 15 * 60000, DROP_KEEP = 7 * 86400000;
    let drops = null;
    async function dropTick(force) {
      if (!force && Date.now() - Number(ls.get(DROP_AT, 0)) < DROP_EVERY) return;
      ls.set(DROP_AT, Date.now()); // the other tabs wait
      try {
        live = null; const lv = await liveSessions(), t = Date.now(), d = (await idbGet("drops")) || { first: t, u: {}, off: {} }, seen = new Set(), was = new Set(Object.keys(d.off));
        for (const [u, x] of lv.by) { seen.add(u); const r = d.u[u] ||= { s: [] };
          if (x.start && !r.s.includes(x.start)) r.s.push(x.start);
          r.s = r.s.filter((v) => v > t - DROP_KEEP).slice(-40); Object.assign(r, { last: t, ip: x.addr, mac: x.mac, nas: x.ip, ro: x.ro }); delete d.off[u]; }
        for (const [u, r] of Object.entries(d.u)) {
          if (!seen.has(u) && !d.off[u]) d.off[u] = { from: r.last, seen: t };
          if (r.last < t - DROP_KEEP) { delete d.u[u]; delete d.off[u]; } }
        // who went down and who came back since the last reading, 24 h of them, so a map can be wound back (Replay)
        const now = Object.keys(d.off), gone = now.filter((u) => !was.has(u)), back = [...was].filter((u) => !d.off[u] && d.u[u]);
        d.ev = [...(d.ev || []).filter((e) => e[0] > t - 86400000), [t, gone, back]];
        d.at = t; idbPut("drops", d); drops = d;
        incDrops(gone, d).catch(() => {});
      } catch { /* the next reading tries again */ }
    }
    const dropsOf = async () => (drops && Date.now() - drops.at < DROP_EVERY) ? drops : (drops = (await idbGet("drops")) || drops);
    // the ERP's own row for a feed router: the same name when it's a real one, else the biggest look-alike
    // (RO ARJOSARI and the old ARJOSARI are different routers; RO-NGADIROJO-E2E is NGADIROJO)
    function areaOf(name) {
      const rows = areas?.rows ?? [], n = nameNorm(name), exact = rows.find((r) => r.router === name);
      if (exact && exact.active >= 50) return exact;
      const like = rows.filter((r) => r.router && r.router !== "(?)" && (nameNorm(r.router) === n || n.includes(nameNorm(r.router)) || nameNorm(r.router).includes(n)));
      return like.sort((a, b) => b.active - a.active)[0] || exact || null;
    }
    function spark(cv, series, usual, big) {
      requestAnimationFrame(() => {
        const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight; if (!w || series.length < 2) return;
        cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext("2d"); g.scale(dpr, dpr);
        const vs = series.map(([, v]) => v), max = Math.max(...vs, usual ?? 0, 1) * 1.08, t0 = Date.now() - 24 * 3600000;
        const X = (t) => ((t - t0) / (24 * 3600000)) * w, Y = (v) => h - 2 - (v / max) * (h - 4);
        if (usual != null) { g.strokeStyle = INK.edge; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, Y(usual)); g.lineTo(w, Y(usual)); g.stroke(); g.setLineDash([]); }
        g.strokeStyle = INK.body; g.lineWidth = big ? 1.5 : 1; g.beginPath();
        series.forEach(([t, v], i) => (i && t - series[i - 1][0] < 20 * 60000 ? g.lineTo(X(t), Y(v)) : g.moveTo(X(t), Y(v)))); g.stroke();
        const [lt, lv] = series[series.length - 1]; g.fillStyle = lv < (usual ?? 0) * 0.9 ? INK.redInk : INK.bone; g.beginPath(); g.arc(X(lt), Y(lv), big ? 3 : 2, 0, Math.PI * 2); g.fill();
      });
    }
    function radarView() {
      if (view.nas) return [routerView(view.nas)];
      if (view.topoEdit) return [topoEditor(() => { view.topoEdit = false; drawBody(); })];
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Outage radar");
      const tools = el("div", "tools"), again = el("button", "btn", "Check now"); again.type = "button";
      again.onclick = async () => { again.disabled = true; again.textContent = "Checking…"; await radarTick(true); drawBody(); };
      const mapBtn = el("button", "btn", topology().names.size ? "Topology" : "Add topology"); mapBtn.type = "button"; mapBtn.title = "The links between routers, so an outage is traced to where it starts";
      mapBtn.onclick = () => { view.topoEdit = true; drawBody(); };
      tools.append(radar?.at ? `checked ${ago(radar.at)}` : "", mapBtn, again); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (radarOff) { out.push(el("p", "note late", radarOff)); if (!radar) return out; }
      if (!radar) { out.push(el("p", "note ld", "Reading the routers…")); radarTick(true); return out; }
      radarDrawn = radar.at;
      const said = (x) => `${x.open} online · usually ${x.usual}${x.since ? ` · since ${hhmm(x.since)}` : ""}`;
      if (radar.wide) out.push(el("div", "ralert", "Most routers dropped at once: more likely the central link or the RADIUS server than one area."));
      const stuck = radar.alerts.filter((x) => x.level === "nofeed");
      if (stuck.length > 1 && new Set(stuck.map((x) => x.since)).size === 1) out.push(el("div", "ralert drop", `${stuck.length} routers stopped reporting at the same moment (${hhmm(stuck[0].since)}): more likely the RADIUS accounting link or the ERP's reader than ${stuck.length} outages.`));
      // the backbone fibre toward the upstream (the ERP's Bandwidth page): faded light warns before the span breaks
      if (!bw.fibreAt) bwLoad(true).then(() => { if (panel && bw.fibreAt) drawBody(); }).catch(() => {});
      for (const a of fibreAlerts(bw)) { const b = el("a", `ralert item${a.down ? "" : " drop"}`); b.href = "/noc-dashboard/bandwidth"; b.append(el("b", null, a.head), el("span", null, a.body)); out.push(b); }
      // with the map: one card per fault, and the routers behind it aren't repeated as alerts of their own
      const tf = topoFaults(radar), covered = new Set();
      for (const f of tf?.faults || []) {
        const t = faultText(tf, f), b = el("button", `ralert item${[f.x, ...f.behind.map((k) => tf.at.get(k))].some((x) => x?.level === "down") ? "" : " drop"}`); b.type = "button";
        const reach = behindOf(tf, f.at);
        b.append(el("b", null, `${t.head}${reach?.usual ? ` · ≈${reach.usual.toLocaleString("id-ID")} customers` : ""}`), el("span", null, t.body));
        const md = f.x?.mapDown; if (md) b.append(el("span", "reach", `The NOC can't reach ${f.x.name}${md.since ? ` since ${hhmm(md.since)}` : ""}${md.up ? ` and ${md.up}` : ""}. RADIUS still shows its ${f.x.open} sessions open until they time out.`));
        if (reach?.usual) b.append(el("span", "reach", `${reachText(reach)[0].toUpperCase()}${reachText(reach).slice(1)}.`));
        for (const k of f.behind) { const x = tf.at.get(k); if (x) covered.add(x.ip); }
        if (f.x && topoBad(f.x)) covered.add(f.x.ip);
        const crew = crewLine(crewOf(areaOf(f.x?.name || tf.at.get(f.heads[0])?.name || "")?.router)); if (crew) b.append(el("span", "crew", crew));
        const go = f.x || tf.at.get(f.heads[0]); if (go) b.onclick = () => { view.nas = go.ip; drawBody(); }; out.push(b);
      }
      for (const x of radar.alerts) {
        if (covered.has(x.ip)) continue;
        const b = el("button", `ralert item${x.level === "down" ? "" : " drop"}`); b.type = "button";
        if (x.level === "nofeed") b.append(el("b", null, `${x.name}: no data since ${x.since ? hhmm(x.since) : "?"}`), el("span", null, `count frozen at ${x.open} (usually ${x.usual}): the ERP stopped hearing from this router, so whether its customers are online isn't known. Check the router, or its OLT's ONT list.`));
        else if (x.mapDown) b.append(el("b", null, `${x.name}: down${x.mapDown.since ? ` since ${hhmm(x.mapDown.since)}` : ""}`), el("span", null, `The NOC can't reach it${x.mapDown.up ? ` and ${x.mapDown.up}` : ""}. RADIUS still shows ${x.open} sessions open: a router that's down can't report them ending, so they stay until they time out.`));
        else b.append(el("b", null, `${x.name}: ${x.level === "down" ? "down" : `${x.gap} fewer online`}`), el("span", null, x.healthy ? said(x) : `${said(x)} · its session feed has stopped`));
        const crew = crewLine(crewOf(areaOf(x.name)?.router)); if (crew) b.append(el("span", "crew", crew));
        b.onclick = () => { view.nas = x.ip; drawBody(); }; out.push(b);
      }
      if (!radar.alerts.length && !radar.learning) out.push(el("div", "rok", `All ${radar.list.filter((x) => x.level !== "silent").length} routers at their usual level.`));
      if (radar.learning) out.push(el("p", "note", "Learning each router's usual level from a reading every 5 minutes while an ERP tab is open. Alerts start after about 25 minutes; the lines fill in over a day."));
      if (tf) { const e3 = el("div", "eyebrow"); e3.append("Network"); out.push(e3, topoTree(tf, (ip) => { view.nas = ip; drawBody(); })); }
      // the links' load by hour over the last week: the ones that fill up, and when
      if (!linkHist) linkHistLoad().then(() => { if (panel) drawBody(); }).catch(() => {});
      else { const lk = linkPeaks(linkHist), days = Math.max(0, ...lk.map((x) => x.of)), hot = lk.filter((x) => x.full >= 2 || x.busy >= 2).slice(0, 8);
        const e4 = el("div", "eyebrow"); e4.append("Uplinks at peak"); out.push(e4);
        for (const x of upstreamRows(bw)) { const row = el("a", "peak"); row.href = "/noc-dashboard/bandwidth"; row.append(el("b", null, `${x.full ? "● " : ""}${x.name}`), el("span", null, x.text)); out.push(row); }
        if (days < 2) out.push(el("p", "note", "Each link's load is noted every 5 minutes while an ERP tab is open; the hours it fills up show after two days."));
        else if (!hot.length) out.push(el("div", "rok", `No link reached 75% on two or more of the last ${days} days.`));
        for (const x of hot) { const row = el("div", "peak"); row.append(el("b", null, x.name), el("span", null, `${peakText(x)} · ${capText(x.cap)}`), hourStrip(x.hours)); out.push(row); }
      }
      const e2 = el("div", "eyebrow"); e2.append("Routers"); out.push(e2);
      radar.list.forEach((x, i) => {
        const b = el("button", "item rrow rise"); b.type = "button"; b.style.setProperty("--i", String(Math.min(i, 14)));
        const area = areaOf(x.name);
        const cv = el("canvas"); cv.setAttribute("aria-hidden", "true");
        const n = el("span", "n"); n.append(String(x.open));
        const dark = x.level === "silent" && (area?.active ?? 0) >= 20; // nothing reported, yet customers on file: the feed or the router
        n.append(el("small", x.level === "down" ? "late" : x.level === "drop" || x.level === "nofeed" || dark ? "warn" : null, dark ? "no sessions: check" : x.level === "nofeed" ? "no data" : x.level === "silent" ? "no sessions" : x.usual == null ? "learning" : x.gap > 0 ? `−${x.gap} vs ${x.usual}` : `usual ${x.usual}`));
        b.append(el("span", `dot ${x.level === "learning" ? "" : x.level === "nofeed" ? "drop" : x.level}`), el("span", "t", x.name), cv, n, el("span", "s", [area?.district, area ? `${area.active} active customers` : ""].filter(Boolean).join(" · ") || " "));
        const crew = crewLine(crewOf(area?.router)); if (crew) b.append(el("span", "s crew", crew));
        b.onclick = () => { view.nas = x.ip; drawBody(); };
        out.push(b); spark(cv, x.series, x.usual);
      });
      if (!areas) areaNames().then(() => view.mode === "radar" && !view.nas && drawBody());
      if (!techMap) techIndex().then(() => view.mode === "radar" && drawBody()).catch(() => {}); // the crew lines come in after
      return out;
    }
    function routerView(ip) {
      const x = radar?.list.find((r) => r.ip === ip), wrap = el("div", "card");
      const back = el("button", "back", "← All routers"); back.type = "button"; back.onclick = () => { view.nas = null; view.desa = null; drawBody(); };
      wrap.append(back);
      if (!x) { wrap.append(el("p", "note", "This router isn't in the feed any more.")); return wrap; }
      const who = el("div", "who rise"), pill = el("span", "pill");
      pill.append(el("span", `dot ${x.level === "nofeed" ? "drop" : x.level}`), { down: "Down", drop: "Dropping", nofeed: "No data", ok: "Normal", learning: "Learning", silent: "No sessions" }[x.level]);
      who.append(el("h3", null, x.name), pill); wrap.append(who);
      const crew = crewOf(areaOf(x.name)?.router);
      if (crew && (crew.field.length || crew.ka.length)) {
        const box = el("div", "techs rise"); box.style.cssText = "margin-top:10px"; box.style.setProperty("--i", "1");
        for (const t of [...crew.field, ...crew.ka]) { const row = el("div", "team"), kind = teamKind(t.name);
          row.append(el("span", `tag k-${kind}`, kind === "area" ? "KA" : "Field"), el("b", null, titleCase(t.name).replace(/^Ka /, "KA ")), el("span", "sub", t.members.map((m) => (m.lead ? `${titleCase(m.n)} (lead)` : titleCase(m.n))).join(", ") || "no members"));
          box.append(row); }
        wrap.append(box);
      }
      const stats = el("div", "stats rise"); stats.style.cssText = "margin-top:12px;padding:0"; stats.style.setProperty("--i", "1");
      const stat = (v, l, cls = "") => { const d = el("div", `stat ${cls}`); d.append(el("b", null, String(v)), el("span", null, l)); stats.append(d); return d; };
      stat(x.open, "online now", x.level === "down" || x.level === "drop" ? "bad" : "on"); stat(x.usual ?? "–", "usually"); const back15 = stat("…", "reconnected ≤15 min");
      wrap.append(stats);
      const chart = el("div", "near rise"); chart.style.setProperty("--i", "2");
      const cv = el("canvas", "big"); cv.setAttribute("aria-label", `${x.name} sessions over the last 24 hours`);
      const ticks = el("div", "ticks"); for (const hAgo of [24, 18, 12, 6, 0]) ticks.append(el("span", null, hAgo ? hhmm(Date.now() - hAgo * 3600000) : "now"));
      chart.append(el("div", "sub", `Sessions, last 24 hours${x.usual != null ? " · dashed: usual level" : ""}${x.since ? ` · dropping since ${hhmm(x.since)}` : ""}`), cv, ticks);
      wrap.append(chart); spark(cv, x.series, x.usual, true);
      const who2 = el("div", "near rise"); who2.style.setProperty("--i", "3"); wrap.append(who2);
      if (!customers) { who2.append(custLoad()); return wrap; }
      who2.append(el("p", "note ld", "Reading the live sessions…"));
      liveSessions().then((lv) => { if (view.nas === ip && who2.isConnected) offlineView(who2, back15, ip, lv); }).catch((e) => { who2.replaceChildren(el("p", "note late", e.message)); });
      return wrap;
    }
    // which customers belong to this router: online ones by their session, offline ones by their LDN router name
    // (each name goes to the router most of its online customers are on)
    function routerOff(ip, lv) {
      const votes = {};
      for (const c of customers) { const s = lv.by.get(String(c.username).toLowerCase()); if (s) { const v = (votes[c.router] ||= {}); v[s.ip] = (v[s.ip] || 0) + 1; } }
      const home = {}; for (const [r, v] of Object.entries(votes)) home[r] = Object.entries(v).sort((a, b) => b[1] - a[1])[0][0];
      const mine = [], off = []; let fresh = 0;
      for (const c of customers) {
        if (c.isolir || c.isInactive) continue;
        const s = lv.by.get(String(c.username).toLowerCase());
        if (s ? s.ip === ip : home[c.router] === ip) { mine.push(c); if (!s) off.push(c); else if (s.up < 900) fresh++; }
      }
      return { mine, off, fresh };
    }
    function offlineView(box, back15, ip, lv) {
      const { mine, off, fresh } = routerOff(ip, lv);
      back15.querySelector("b").textContent = String(fresh);
      const parts = [];
      const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append(`Offline now `, el("b", null, `${off.length} of ${mine.length} active customers`)); parts.push(e);
      if (fresh >= 10) parts.push(el("p", "note good", `${fresh} customers reconnected in the last 15 minutes: the line is coming back.`));
      const rx = radar?.list.find((r) => r.ip === ip);
      if (off.length) parts.push(causeBox(off, x_name(ip)));
      if (off.length) parts.push(reportBox({ title: x_name(ip), down: off.length, total: mine.length, since: rx?.level === "down" || rx?.level === "drop" ? rx.since : null, custs: off }));
      // where the offline ones are, on the map
      const pts = mine.map((c) => ({ c, p: where(c), on: !off.includes(c) })).filter((z) => z.p);
      if (pts.length) { parts.push(areaMap(pts, `${off.length} offline customers on a map of ${x_name(ip)}`, { what: `Router ${x_name(ip)}`, since: rx?.level === "down" || rx?.level === "drop" ? rx.since : null }));
        parts.push(el("p", "note", `On the map: ${pts.length} of ${mine.length} customers (the ones with a saved location), problems named on the map.`)); }
      // villages, most offline first
      const by = new Map(); for (const c of mine) { const d = c.desa || "No village"; const g = by.get(d) || { all: 0, off: [] }; g.all++; if (off.includes(c)) g.off.push(c); by.set(d, g); }
      const rows = [...by].filter(([, g]) => g.off.length).sort((a, b) => b[1].off.length - a[1].off.length || b[1].off.length / b[1].all - a[1].off.length / a[1].all);
      if (!rows.length) parts.push(el("p", "note", "Everyone on this router is online."));
      rows.slice(0, 15).forEach(([d, g], i) => {
        const b = el("button", "item desa rise"); b.type = "button"; b.style.setProperty("--i", String(i));
        const m = el("span", "meter"), fill = el("i"); fill.style.width = `${Math.round((g.off.length / g.all) * 100)}%`; m.append(fill);
        b.append(el("span", "t", d), m, el("span", "r", `${g.off.length} / ${g.all}`));
        b.onclick = () => { view.desa = view.desa === d ? null : d; offlineView(box, back15, ip, lv); };
        parts.push(b);
        if (view.desa === d) parts.push(...g.off.slice(0, 40).map((c, j) => custItem(c, j)));
      });
      box.replaceChildren(...parts);
      items = [...panel.querySelectorAll(".scroll .item, .scroll .tile")];
    }
    const x_name = (ip) => radar?.list.find((r) => r.ip === ip)?.name || "this router";
    function radarItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      const a = radar?.alerts ?? [];
      b.append(el("span", `dot ${a.some((x) => x.level === "down") ? "down" : a.length ? "drop" : radar && !radar.learning ? "ok" : ""}`), el("span", "t", "Outage radar"),
        el("span", "r", a.length ? `${a.length} alert${a.length > 1 ? "s" : ""}` : radar?.learning ? "learning" : radar ? "all normal" : ""),
        el("span", "s", a.length ? a.map((x) => `${x.name} ${x.level === "down" ? "down" : x.level === "nofeed" ? "no data" : `−${x.gap}`}`).join(" · ") : "Routers against their usual level; who's offline, by village and on a map"));
      b.onclick = () => { view.mode = "radar"; view.nas = null; view.card = null; drawBody(); }; return b;
    }

    // ---- Incidents ----
    // An outage becomes one incident with its own record: a router well below its usual level (the radar), or a PON
    // port where several customers went down in the same drop-log reading. The tab that took the reading opens,
    // updates and closes them (so one desktop alert, not one per tab); each keeps a timeline of what happened and what
    // was done, which the shift journal turns into Jurnal Piket entries. Kept 90 days, in this browser (Outage history).
    const INC_KEEP = 90 * 86400000, NOTIFY = "erpDock.notify";
    let incidents = null;
    const incList = async () => (incidents = (await idbGet("incidents")) || []);
    const incSave = (l) => { incidents = l.filter((x) => x.state === "open" || (x.end || x.start) > Date.now() - INC_KEEP); idbPut("incidents", incidents); };
    const incOpen = () => (incidents || []).filter((x) => x.state === "open");
    function notify(title, body, inc) { // a desktop alert, when you've switched them on
      if (!ls.get(NOTIFY, false) || !("Notification" in window) || Notification.permission !== "granted") return;
      try { const n = new Notification(title, { body, tag: inc ? `erpdock-${inc.id}` : undefined, silent: false });
        n.onclick = async () => { window.focus(); n.close(); if (!panel) await open(); view.mode = "incident"; view.inc = inc?.id; view.card = null; drawBody(); }; } catch { /* not allowed here */ }
    }
    // from each radar reading: routers that dropped open an incident, deeper drops are logged, routers back close it
    async function incRadar(r) {
      if (!r || r.learning) return;
      const l = await incList(), now = Date.now();
      for (const x of r.alerts) {
        let inc = l.find((i) => i.state === "open" && i.kind === "router" && i.key === x.ip);
        const what = x.level === "nofeed" ? `${x.name}: no session data since ${x.since ? hhmm(x.since) : "?"} (count frozen at ${x.open})` : `${x.name} ${x.level === "down" ? "down" : "dropping"}: ${x.open} online, usually ${x.usual}`;
        if (!inc) {
          inc = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind: "router", key: x.ip, title: `Router ${x.name}`, start: x.since || now, state: "open", level: x.level, affected: x.gap, peak: x.gap, log: [[x.since || now, what, 1]] };
          l.push(inc); notify(x.level === "nofeed" ? `Tanpa data: ${inc.title}` : `Gangguan: ${inc.title}`, x.level === "nofeed" ? `Data sesi berhenti sejak ${x.since ? hhmm(x.since) : "?"}: cek router atau OLT` : `${x.gap} sesi hilang · ${x.open} online, biasanya ${x.usual}`, inc);
        } else {
          if (x.level !== inc.level) inc.log.push([now, what, 1]);
          inc.level = x.level; inc.affected = x.gap; inc.peak = Math.max(inc.peak || 0, x.gap);
        }
      }
      for (const inc of l.filter((i) => i.state === "open" && i.kind === "router" && !r.alerts.some((x) => x.ip === i.key))) {
        const x = r.list.find((y) => y.ip === inc.key);
        inc.state = "recovered"; inc.end = now; inc.affected = 0; inc.log.push([now, `Back to its usual level${x ? `: ${x.open} online` : ""}`, 1]);
        notify(`Pulih: ${inc.title}`, `Setelah ${lama(now - inc.start)}`, inc);
      }
      incSave(l); incDrawn();
    }
    // from each drop-log reading: 3+ customers of one PON port going down together (and a quarter of the port) open a
    // PON incident; it closes when 80% of them are back online
    async function incDrops(gone, d) {
      const l = await incList(), now = Date.now();
      if (gone.length && customers && (onts || (await ontIndex().catch(() => null)))) {
        const byUser = new Map(customers.map((c) => [lower(c.username), c])), ports = new Map();
        for (const u of gone) { const c = byUser.get(u), o = c && modemOf(c).ont; if (!o) continue;
          const k = `${o.pid}|${o.pon}`; if (!ports.has(k)) ports.set(k, { o, users: [] }); ports.get(k).users.push(u); }
        for (const [k, p] of ports) {
          const size = onts.rows.filter((x) => x.pid === p.o.pid && x.pon === p.o.pon).length;
          let inc = l.find((i) => i.state === "open" && i.kind === "pon" && i.key === k);
          if (inc) { const add = p.users.filter((u) => !inc.users.includes(u)); if (add.length) { inc.users.push(...add); inc.log.push([now, `${add.length} more down`, 1]); } }
          else if (p.users.length >= 3 && p.users.length >= size * 0.25) {
            inc = { id: `${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind: "pon", key: k, title: `${p.o.olt} · PON ${p.o.pon}`, start: d.off[p.users[0]]?.from || now, state: "open", users: [...p.users], size, log: [[now, `${p.users.length} of ${size} on the port down together`, 1]] };
            l.push(inc); notify(`Gangguan: ${inc.title}`, `${p.users.length} dari ${size} pelanggan di port ini mati bersamaan`, inc);
          }
          if (inc) { inc.affected = inc.users.filter((u) => d.off[u]).length; inc.peak = Math.max(inc.peak || 0, inc.users.length); }
        }
      }
      for (const inc of l.filter((i) => i.state === "open" && i.kind === "pon")) {
        inc.affected = inc.users.filter((u) => d.off[u]).length;
        if (inc.affected <= inc.users.length * 0.2) { inc.state = "recovered"; inc.end = now; inc.log.push([now, `${inc.users.length - inc.affected} of ${inc.users.length} back online`, 1]); notify(`Pulih: ${inc.title}`, `Setelah ${lama(now - inc.start)}`, inc); }
      }
      incSave(l); incDrawn();
    }
    // what was done, from the Dock's own buttons: into the incident on screen, and the shift's own list for the journal
    function incidentNote(text) {
      const inc = view.mode === "incident" && (incidents || []).find((x) => x.id === view.inc); if (!inc) return;
      inc.log.push([Date.now(), text]); incSave(incidents);
    }
    function shiftNote(kategori, teks, rujukan = "") {
      idbGet("shiftlog").then((l) => { l = (l || []).filter((x) => x.t > Date.now() - 2 * 86400000); l.push({ t: Date.now(), kategori, teks, rujukan }); idbPut("shiftlog", l); });
    }
    const incDrawn = () => { if (panel && (view.mode === "incident" || (!view.q.trim() && !view.card && !view.mode))) drawBody(); };

    // the open incidents at the top of the home view
    function incidentRows() {
      const out = [], list = incOpen().sort((a, b) => b.start - a.start);
      if (!incidents) { incList().then(() => incOpen().length && incDrawn()); return out; }
      if (!list.length) return out;
      const e = el("div", "eyebrow"); e.append("Incidents ", el("b", null, `${list.length} open`)); out.push(e);
      list.forEach((inc, i) => {
        const b = el("button", "item rise incident"); b.type = "button"; b.style.setProperty("--i", String(i));
        b.append(el("span", "dot down"), el("span", "t", inc.title), el("span", "r", `${lama(Date.now() - inc.start)}`),
          el("span", "s", inc.kind === "router" ? `${inc.level === "nofeed" ? "no session data" : `${inc.affected} sessions below usual`} · since ${hhmm(inc.start)}` : `${inc.affected} of ${inc.users.length} still down · since ${hhmm(inc.start)}`));
        b.onclick = () => { view.mode = "incident"; view.inc = inc.id; view.card = null; drawBody(); }; out.push(b);
      });
      if ("Notification" in window && (!ls.get(NOTIFY, false) || Notification.permission !== "granted")) {
        const n = el("button", "copy", "Desktop alerts for new incidents"); n.type = "button";
        n.onclick = async () => { const p = await Notification.requestPermission().catch(() => "denied"); ls.set(NOTIFY, p === "granted"); drawBody(); };
        const p = el("p", "note"); p.append(n); out.push(p);
      }
      return out;
    }

    // one incident: what, since when, the timeline, notes, and the tools for it (cause & dispatch, report, map)
    function incidentView(id) {
      const inc = (incidents || []).find((x) => x.id === id), wrap = el("div", "card");
      const back = el("button", "back", "← Back"); back.type = "button"; back.onclick = () => { view.mode = null; view.inc = null; drawBody(); }; wrap.append(back);
      if (!inc) { wrap.append(el("p", "note", "This incident isn't kept any more.")); return wrap; }
      // who's down comes from the drop log, which another tab may have read: take its newest copy (once a minute)
      if (Date.now() - (view.incDropsRead || 0) > 60000) { view.incDropsRead = Date.now(); idbGet("drops").then((d) => { if (d && d.at !== drops?.at) { drops = d; if (view.mode === "incident") drawBody(); } }); }
      const who = el("div", "who rise"), pill = el("span", "pill"); pill.append(el("span", `dot ${inc.state === "open" ? "down" : "on"}`), inc.state === "open" ? "Open" : "Recovered");
      who.append(el("h3", null, inc.title), pill); wrap.append(who);
      const facts = el("dl", "facts rise"), fact = (k, v) => { if (v) facts.append(el("dt", null, k), el("dd", null, v)); };
      fact("Since", `${hhmm(inc.start)} · ${lama((inc.end || Date.now()) - inc.start)}${inc.end ? ` · recovered ${hhmm(inc.end)}` : ""}`);
      fact("Affected", inc.kind === "router" ? (inc.level === "nofeed" ? "Not known: the ERP stopped receiving this router's sessions" : `${inc.affected} sessions below usual now · ${inc.peak} at the worst`) : `${inc.affected} of ${inc.users.length} still down · ${inc.size || "?"} on the port`);
      wrap.append(facts);
      // timeline and a note
      const tl = el("div", "near timeline rise"), e = el("div", "eyebrow"); e.style.margin = "0 0 6px"; e.append("Timeline"); tl.append(e);
      for (const [t, text, auto] of [...inc.log].sort((a, b) => a[0] - b[0])) { const r = el("div", `tl${auto ? " auto" : ""}`); r.append(el("span", "mono", hhmm(t)), el("span", null, text)); tl.append(r); }
      const note = el("input", "field"); note.placeholder = "Add a note: who you called, what they found…"; note.dataset.k = `inc${inc.id}note`;
      const add = () => { const v = note.value.trim(); if (!v) return; inc.log.push([Date.now(), v]); incSave(incidents); drawBody(); };
      note.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); add(); } };
      const acts = el("div", "actions"), btn = (l, f) => { const b = el("button", "btn", l); b.type = "button"; b.onclick = f; acts.append(b); return b; };
      btn("Add note", add);
      if (inc.state === "open") btn("Mark resolved", () => { inc.state = "recovered"; inc.end = Date.now(); inc.log.push([inc.end, "Marked resolved"]); incSave(incidents); drawBody(); });
      tl.append(note, acts); wrap.append(tl);
      // the tools: for a router, its own view; for a PON, its customers here
      if (inc.kind === "router") {
        const go = el("button", "btn primary", "Who's offline, cause & dispatch, report, map"); go.type = "button"; go.style.marginTop = "8px";
        go.onclick = () => { view.mode = "radar"; view.nas = inc.key; drawBody(); }; wrap.append(go);
      } else if (customers) {
        const byUser = new Map(customers.map((c) => [lower(c.username), c])), custs = inc.users.map((u) => byUser.get(u)).filter(Boolean);
        const down = custs.filter((c) => drops?.off[lower(c.username)]);
        if (down.length) wrap.append(causeBox(down, inc.title), reportBox({ title: inc.title, down: down.length, total: inc.size || custs.length, since: inc.start, custs: down }));
        const pts = custs.map((c) => ({ c, p: where(c), on: !drops?.off[lower(c.username)] })).filter((z) => z.p);
        if (pts.length) wrap.append(areaMap(pts, `Map of ${inc.title}`, { what: inc.title, key: `inc:${inc.id}`, since: inc.start }));
      }
      const rm = el("button", "copy", "Remove this incident"); rm.type = "button"; rm.style.marginTop = "10px";
      rm.onclick = () => { incSave(incidents.filter((x) => x.id !== inc.id)); view.mode = null; view.inc = null; drawBody(); }; wrap.append(rm);
      setTimeout(() => wrap.querySelector(`[data-k="inc${inc.id}note"]`) && document.activeElement === document.body && note.focus(), 0);
      return wrap;
    }
    // ---- Shift journal: a draft for the ERP's Jurnal Piket NOC ----
    // The incidents of the shift that's running (with their timelines) and what was done from the Dock (SPKs, Fix RO,
    // reboots) become entries written the way the journal's own example is: time, what happened, what was done, when it
    // came back. Each can be edited and recorded with the journal's own "Catat" (an entri: category, text, reference);
    // closing the shift (serah terima) stays in the ERP.
    const JP_DONE = "erpDock.jpDone", JP_KAT = { gangguan: "Gangguan / insiden", tiket: "Tiket pelanggan", pemantauan: "Pemantauan rutin", pemeliharaan: "Pemeliharaan / konfigurasi", koordinasi: "Koordinasi lapangan", lainnya: "Lain-lain" };
    let jp = null; // { at, shift: { id, shift, mulaiMs, selesaiMs }, err }
    const wibDate = (t = Date.now()) => new Date(t + 7 * 3600000).toISOString().slice(0, 10);
    async function jpLoad() {
      try { const j = await api(`/api/noc/jurnal-piket?tanggal=${wibDate()}`); jp = { at: Date.now(), shift: j.sekarang?.berjalan || null, write: j.bolehTulis !== false }; }
      catch (err) { jp = { at: Date.now(), err: err.message }; }
    }
    function incidentEntry(inc) {
      const notes = inc.log.filter(([, , auto]) => !auto).map(([t, x]) => `${hhmm(t)} ${x}`);
      const what = inc.kind === "router" ? (inc.level === "nofeed" && !inc.peak ? `${inc.title}: data sesi berhenti masuk ke ERP` : `${inc.title} turun, ${inc.peak} sesi di bawah biasanya`) : `${inc.title}: ${inc.peak} pelanggan mati bersamaan${inc.size ? ` (dari ${inc.size} di port)` : ""}`;
      return `${hhmm(inc.start)} ${what}.${notes.length ? ` ${notes.join("; ")}.` : ""} ${inc.state === "open" ? "Masih berlangsung." : `Pulih ${hhmm(inc.end)} (${lama(inc.end - inc.start)}).`}`;
    }
    function journalView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Shift journal");
      const erp = el("a", "btn", "Jurnal Piket ↗"); erp.href = "/noc-dashboard/jurnal-piket"; const tools = el("div", "tools"); tools.append(erp); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (!jp || Date.now() - jp.at > 5 * 60000) { out.push(el("p", "note ld", "Reading the journal's current shift…")); Promise.all([jpLoad(), incList(), idbGet("shiftlog").then((l) => (view.jpLog = l || []))]).then(() => view.mode === "journal" && drawBody()); return out; }
      if (jp.err) { out.push(el("p", "note late", `The journal didn't answer: ${jp.err}`)); return out; }
      const s = jp.shift; if (!s) { out.push(el("p", "note", "No shift is running in the journal right now.")); return out; }
      out.push(el("p", "note", `Shift ${s.shift}, ${hhmm(s.mulaiMs)}–${hhmm(s.selesaiMs)} (${s.tanggalPiket}). Each draft below can be edited, then recorded with Catat; closing the shift stays in the ERP.`));
      const done = new Set(ls.get(JP_DONE, {})[s.id] || []), mark = (k) => { const all = ls.get(JP_DONE, {}); all[s.id] = [...new Set([...(all[s.id] || []), k])]; ls.set(JP_DONE, Object.fromEntries(Object.entries(all).slice(-6))); };
      const drafts = [
        ...(incidents || []).filter((i) => i.start < s.selesaiMs && (i.end || Date.now()) >= s.mulaiMs).map((i) => ({ k: `inc:${i.id}:${i.state}`, t: i.start, kategori: "gangguan", teks: incidentEntry(i), rujukan: i.title })),
        ...(view.jpLog || []).filter((x) => x.t >= s.mulaiMs && x.t < s.selesaiMs).map((x) => ({ k: `log:${x.t}`, t: x.t, kategori: x.kategori, teks: `${hhmm(x.t)} ${x.teks}`, rujukan: x.rujukan })),
      ].sort((a, b) => a.t - b.t);
      if (!drafts.length) { out.push(el("p", "note", "Nothing from the Dock in this shift yet: incidents, SPKs, Fix RO and reboots show up here.")); return out; }
      if (!jp.write) out.push(el("p", "note warn", "Your account can read the journal but not write to it: copy the drafts instead."));
      const st = (view.jpSt ||= {});
      drafts.forEach((d, i) => {
        const box = el("div", `near jp rise${done.has(d.k) ? " done" : ""}`); box.style.setProperty("--i", String(Math.min(i, 10)));
        const f = (st[d.k] ||= { kategori: d.kategori, teks: d.teks, rujukan: d.rujukan });
        const sel = el("select", "field"); for (const [k, l] of Object.entries(JP_KAT)) { const o = el("option", null, l); o.value = k; o.selected = f.kategori === k; sel.append(o); }
        sel.onchange = () => { f.kategori = sel.value; };
        const ta = el("textarea", "field"); ta.rows = 3; ta.value = f.teks; ta.dataset.k = `jp${i}`; ta.oninput = () => { f.teks = ta.value; };
        const ref = el("input", "field"); ref.value = f.rujukan; ref.placeholder = "Rujukan (opsional): tiket / router / OLT"; ref.oninput = () => { f.rujukan = ref.value; };
        const acts = el("div", "actions");
        if (done.has(d.k)) acts.append(el("span", "sub", "Recorded in the journal"));
        else {
          const rec = el("button", "btn primary", f.busy ? "Recording…" : "Catat"); rec.type = "button"; rec.disabled = !!f.busy || !jp.write;
          rec.onclick = async () => { f.busy = true; drawBody();
            try { await api("/api/noc/jurnal-piket", { aksi: "entri", jurnalId: s.id, kategori: f.kategori, teks: f.teks.trim(), rujukan: f.rujukan.trim() }); mark(d.k); f.err = ""; }
            catch (err) { f.err = `Not recorded: ${err.message}`; }
            f.busy = false; drawBody(); };
          const cp = el("button", "btn", "Copy"); cp.type = "button"; cp.onclick = () => copy(f.teks, cp);
          const skip = el("button", "copy", "Skip"); skip.type = "button"; skip.onclick = () => { mark(d.k); drawBody(); };
          acts.append(rec, cp, skip);
        }
        box.append(sel, ta, ref, acts); if (f.err) box.append(el("p", "note late", f.err)); out.push(box);
      });
      // a summary for closing the shift in the ERP (serah terima)
      const open = (incidents || []).filter((i) => i.state === "open");
      const sum = [`Shift ${s.shift} ${s.tanggalPiket}: ${drafts.filter((d) => d.kategori === "gangguan").length} gangguan, ${drafts.length - drafts.filter((d) => d.kategori === "gangguan").length} tindakan lain.`,
        open.length ? `Masih menggantung: ${open.map((i) => i.title).join(", ")}.` : "Tidak ada gangguan yang menggantung."].join(" ");
      const sb = el("div", "near rise"), se = el("div", "eyebrow"); se.style.margin = "0 0 6px"; se.append("For the handover"); const pre = el("div", "pw msg"); pre.textContent = sum;
      const c = el("button", "btn", "Copy summary"); c.type = "button"; c.onclick = () => copy(sum, c); const a = el("div", "actions"); a.append(c);
      sb.append(se, pre, a); out.push(sb);
      return out;
    }
    function journalItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(svg("M6 3h10l3 3v15H6zM9 8h7M9 12h7M9 16h4"), el("span", "t", "Shift journal"), el("span", "r", ""), el("span", "s", "This shift's incidents and actions, drafted for the NOC journal"));
      b.onclick = () => { view.mode = "journal"; view.card = null; jp = null; drawBody(); }; return b;
    }
    // ---- Outage history: where and when the outages keep happening ----
    // From the incidents this browser recorded (kept 90 days): router incidents that started within 15 minutes of each
    // other are one event, placed with the network map at its top (the highest router in it, or the router above two or
    // more of its branches); without a map each router counts on its own. Per place: how many, how long, the time of
    // day, and whether they were real drops or the router only going quiet (no data). PON ports have their own list.
    const HIST_GAP = 15 * 60000;
    function histEvents(list, since) {
      const topo = topology(), map = topo.names.size > 0;
      const nodeOf = (name) => { if (!map) return null; const at = topoState(topo, [{ name, open: 0, usual: 0 }]); return [...at.keys()][0] || null; };
      const routers = list.filter((i) => i.kind === "router" && (i.end || Date.now()) > since).sort((a, b) => a.start - b.start), events = [];
      for (const inc of routers) {
        const name = inc.title.replace(/^Router /, ""), e = events.find((x) => inc.start - x.start <= HIST_GAP && !x.incs.some((y) => y.key === inc.key));
        const row = { inc, name, node: nodeOf(name) };
        if (e) { e.incs.push(inc); e.rows.push(row); } else events.push({ start: inc.start, incs: [inc], rows: [row] });
      }
      for (const e of events) {
        e.end = Math.max(...e.incs.map((i) => i.end || Date.now())); e.open = e.incs.some((i) => i.state === "open");
        e.level = e.incs.some((i) => i.level === "down" || /down/.test(i.log?.map((l) => l[1]).join(" ") || "")) ? "down" : e.incs.every((i) => i.level === "nofeed") ? "nofeed" : "drop";
        e.lost = e.incs.reduce((n, i) => n + (i.peak || 0) * ((i.end || Date.now()) - i.start) / 3600000, 0); // session-hours
        // where it starts: the routers in it with no ancestor in it; two or more under one parent name the parent
        const nodes = new Set(e.rows.map((r) => r.node).filter(Boolean)), anc = (k, seen = new Set()) => (topo.up.get(k) || []).flatMap((p) => (seen.has(p) ? [] : (seen.add(p), [p, ...anc(p, seen)])));
        let tops = [...nodes].filter((k) => !anc(k).some((a) => nodes.has(a)));
        const parents = [...new Set(tops.flatMap((k) => topo.up.get(k) || []))].filter((p) => tops.filter((k) => (topo.up.get(k) || []).includes(p)).length >= 2);
        if (parents.length === 1 && tops.length >= 2) tops = [parents[0]];
        e.where = tops.length ? tops.map((k) => topoName(topo, k)) : [...new Set(e.rows.filter((r) => !r.node).map((r) => r.name))];
        e.where.push(...e.rows.filter((r) => !r.node && tops.length).map((r) => r.name).filter((n) => !e.where.includes(n)));
        e.behind = e.rows.length - 1;
      }
      return { events: events.filter((e) => e.end > since), map };
    }
    function historyView() {
      const out = [], head = el("div", "rhead"), eb = el("div", "eyebrow"); eb.style.margin = "10px 6px 6px"; eb.append("Outage history");
      const days = view.histDays || 30, seg = el("div", "tools");
      for (const d of [7, 30, 90]) { const b = el("button", `btn${d === days ? " primary" : ""}`, `${d} days`); b.type = "button"; b.onclick = () => { view.histDays = d; drawBody(); }; seg.append(b); }
      head.append(eb, seg);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (!incidents) { out.push(el("p", "note ld", "Reading the incident log…")); incList().then(() => view.mode === "history" && drawBody()); return out; }
      const since = Date.now() - days * 86400000, { events, map } = histEvents(incidents, since);
      const first = Math.min(...incidents.map((i) => i.start)), kept = Number.isFinite(first) ? Math.round((Date.now() - first) / 86400000) : 0;
      if (kept < days) out.push(el("p", "note", `This browser has ${kept ? `${kept} day${kept === 1 ? "" : "s"}` : "less than a day"} of incidents so far (the log keeps 90 days from Dock 3.6 on, 7 before). It fills in while an ERP tab is open.`));
      if (!map) out.push(el("p", "note warn", "No network map yet (Outage radar → Add topology): each router counts on its own instead of outages being traced to where they start."));
      if (!events.length) { out.push(el("div", "rok", `No router outages recorded in the last ${days} days.`)); }
      else {
        const hrs = events.reduce((n, e) => n + (e.end - e.start), 0) / 3600000, real = events.filter((e) => e.level !== "nofeed");
        const stats = el("div", "stats rise"), stat = (v, l) => { const d = el("div", "stat"); d.append(el("b", null, String(v)), el("span", null, l)); stats.append(d); };
        stat(real.length, "outages"); stat(events.length - real.length, "data stops"); stat(`${Math.round(hrs)} h`, "in total"); out.push(stats);
        // per place
        const by = new Map();
        for (const e of events) for (const w of e.where.slice(0, 1)) { const p = by.get(w) || { w, n: 0, nofeed: 0, ms: 0, long: 0, last: 0, lost: 0, behind: 0 };
          p.n++; if (e.level === "nofeed") p.nofeed++; p.ms += e.end - e.start; p.long = Math.max(p.long, e.end - e.start); p.last = Math.max(p.last, e.start); p.lost += e.lost; p.behind += e.behind; by.set(w, p); }
        const e1 = el("div", "eyebrow"); e1.append(map ? "Where they start" : "By router"); out.push(e1);
        [...by.values()].sort((a, b) => b.n - a.n || b.ms - a.ms).slice(0, 15).forEach((p, i) => {
          const b = el("div", "item hrow rise"); b.style.setProperty("--i", String(Math.min(i, 12)));
          const n = el("span", "n"); n.append(String(p.n), el("small", null, p.n === 1 ? "time" : "times"));
          b.append(el("span", `dot ${p.nofeed === p.n ? "drop" : "down"}`), el("span", "t", p.w), n,
            el("span", "s", [`${lama(p.ms)} in all, longest ${lama(p.long)}`, p.nofeed ? `${p.nofeed} only data stops` : "", p.behind ? `took ${p.behind} router${p.behind === 1 ? "" : "s"} behind it` : "", `last ${ago(p.last)}`].filter(Boolean).join(" · ")));
          out.push(b);
        });
        // time of day (WIB, the browser's clock)
        const hours = Array(24).fill(0); for (const e of real) hours[new Date(e.start).getHours()]++;
        const e2 = el("div", "eyebrow"); e2.append("Time of day"); const bars = el("div", "hbars"), max = Math.max(1, ...hours);
        hours.forEach((v, h) => { const c = el("div", "hb"); c.title = `${String(h).padStart(2, "0")}:00 · ${v} outage${v === 1 ? "" : "s"}`; const f = el("i"); f.style.height = `${(v / max) * 100}%`; c.append(f); bars.append(c); });
        const ticks = el("div", "ticks"); for (const h of [0, 6, 12, 18, 23]) ticks.append(el("span", null, `${String(h).padStart(2, "0")}:00`));
        const worst = hours.indexOf(max); out.push(e2, bars, ticks, el("p", "note", real.length ? `Most often around ${String(worst).padStart(2, "0")}:00 (${max} of ${real.length}).` : "Only data stops so far."));
        // recent events
        const e3 = el("div", "eyebrow"); e3.append("Recent"); out.push(e3);
        [...events].reverse().slice(0, 12).forEach((e) => {
          const b = el("button", "item"); b.type = "button";
          const when = new Date(e.start).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
          b.append(el("span", `dot ${e.open ? (e.level === "nofeed" ? "drop" : "down") : "ok"}`), el("span", "t", e.where.join(", ")), el("span", "n", e.open ? "open" : lama(e.end - e.start)),
            el("span", "s", [when, { down: "down", drop: "dropping", nofeed: "no data" }[e.level], e.behind ? `${e.rows.length} routers` : ""].filter(Boolean).join(" · ")));
          b.onclick = () => { view.mode = "incident"; view.inc = e.incs[0].id; drawBody(); }; out.push(b);
        });
      }
      // PON ports that keep failing
      const pons = new Map(); for (const i of incidents.filter((x) => x.kind === "pon" && x.start > since)) { const p = pons.get(i.title) || { t: i.title, n: 0, ms: 0 }; p.n++; p.ms += (i.end || Date.now()) - i.start; pons.set(i.title, p); }
      if (pons.size) { const e4 = el("div", "eyebrow"); e4.append("PON ports"); out.push(e4);
        [...pons.values()].sort((a, b) => b.n - a.n).slice(0, 8).forEach((p) => { const r = el("div", "item hrow"); const n = el("span", "n"); n.append(String(p.n), el("small", null, p.n === 1 ? "time" : "times"));
          r.append(el("span", "dot drop"), el("span", "t", p.t), n, el("span", "s", `${lama(p.ms)} in all`)); out.push(r); }); }
      return out;
    }
    function historyItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(svg("M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4"), el("span", "t", "Outage history"), el("span", "r", ""), el("span", "s", "Where and when outages keep happening, traced with the network map"));
      b.onclick = () => { view.mode = "history"; view.card = null; drawBody(); }; return b;
    }
    // ---- Modems: any ONT by its SN, its OLT port and signal, and remote work on it ----
    // The ERP's own calls: each OLT's cached ONT list (46 OLTs, ~11,000 ONTs, kept 2 hours), live signal per ONT,
    // reboot through the OLT by SN, and for modems on TR-069 (GenieACS): the WiFi password, a WiFi change and a reboot.
    // Nothing on a modem changes until its button is pressed twice.
    let onts = null, ontsLoading = null, acs = null, acsLoading = null;
    const snNorm = (x) => String(x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const lower = (x) => String(x ?? "").toLowerCase().trim();
    function refreshOnts() {
      return (ontsLoading ||= (async () => {
        const pr = (await api("/api/olt/profiles")).data || [], rows = [], queue = [...pr];
        await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) { const p = queue.shift();
          try { for (const o of (await api(`/api/olt/profiles/${p.id}/onts?cached=1`)).data || []) if (o.serialNumber) rows.push(ontRow(o, p)); } catch { /* that OLT is skipped */ } } }));
        // each OLT's own record: whether the ERP can reach it, and why not
        const olts = pr.map((p) => ({ id: p.id, name: p.name, ip: p.ipAddress || "", ok: p.lastTestSuccess, err: p.lastDiscoveryError || p.lastTestError || "", disc: p.lastDiscoveryAt || null }));
        const v = { at: Date.now(), rows, olts }; idbPut("onts", v); onts = indexOnts(v);
        if (panel && !document.activeElement?.closest?.(".modem")) drawBody();
        return onts;
      })().finally(() => { ontsLoading = null; }));
    }
    const ontRow = (o, p) => ({ sn: snNorm(o.serialNumber), raw: o.serialNumber, pid: p.id, olt: p.name, pon: [o.frame, o.slot, o.port].filter((x) => x != null).join("/"), id: o.ontId,
      st: o.status, rx: o.rxPower ?? null, dist: o.distance ?? o.signalDistance ?? null, pppoe: o.pppoeUsername || "", name: o.customerName || "", model: o.model || o.vendor || p.vendor || "",
      seen: o.signalPolledAt || o.lastSeenAt || null });
    const indexOnts = (v) => ({ at: v.at, rows: v.rows, olts: v.olts || [], bySn: new Map(v.rows.map((o) => [o.sn, o])), byUser: new Map(v.rows.filter((o) => o.pppoe).map((o) => [lower(o.pppoe), o])) });
    async function ontIndex() {
      if (!onts) { const kept = await idbGet("onts"); if (kept?.rows) onts = indexOnts(kept); }
      if (!onts || Date.now() - onts.at > 2 * 3600000) { const p = refreshOnts(); if (!onts) await p; }
      return onts;
    }
    function acsIndex() {
      if (acs && Date.now() - acs.at < 15 * 60000) return Promise.resolve(acs);
      return (acsLoading ||= api("/api/olt/acs/devices").then((j) => {
        const rows = (j.data || []).map((d) => ({ id: d._id, sn: snNorm(d.serialNumber), model: [d.manufacturer, d.productClass].filter(Boolean).join(" "), inform: d.lastInform,
          ssid: d.ssid24 || d.ssid || "", ssid5: d.ssid5g || "", pppoe: d.pppoeUsername || d.wan?.usernameModem || "", mgmt: d.externalIpAddress || d.wan?.ip || "" }));
        return (acs = { at: Date.now(), bySn: new Map(rows.map((d) => [d.sn, d])), byUser: new Map(rows.filter((d) => d.pppoe).map((d) => [lower(d.pppoe), d])) });
      }).catch(() => (acs = { at: Date.now(), bySn: new Map(), byUser: new Map(), failed: true })).finally(() => { acsLoading = null; }));
    }
    // a customer's modem: the SN on file, else the ONT or TR-069 device that logs in with their username
    function modemOf(r) {
      const sn = snNorm(r.ontSerial), u = lower(r.username);
      const ont = (sn && onts?.bySn.get(sn)) || onts?.byUser.get(u) || null;
      const dev = acs?.bySn.get(ont?.sn || sn) || acs?.byUser.get(u) || null;
      return { sn: ont?.sn || dev?.sn || sn, ont, dev };
    }
    let custBySn = null;
    function customerOf(sn, ont, dev) {
      if (!customers) return null;
      if (!custBySn || custBySn.n !== customers) { custBySn = new Map(customers.filter((c) => c.ontSerial).map((c) => [snNorm(c.ontSerial), c])); custBySn.n = customers; }
      const u = lower(ont?.pppoe || dev?.pppoe);
      return custBySn.get(sn) || (u && customers.find((c) => lower(c.username) === u)) || null;
    }
    const snLike = (q) => { const t = q.trim(); return /^[a-z0-9:-]{5,}$/i.test(t) && /\d/.test(t) && !/^0?8\d{8,}$/.test(t); };
    function findModems(q, max = 6) {
      const n = snNorm(q), out = [], seen = new Set();
      for (const o of onts?.rows ?? []) { if (out.length >= max) break; if (o.sn.includes(n) && !seen.has(o.sn)) { seen.add(o.sn); out.push({ sn: o.sn, ont: o, dev: acs?.bySn.get(o.sn) }); } }
      for (const d of acs?.bySn.values() ?? []) { if (out.length >= max) break; if (d.sn.includes(n) && !seen.has(d.sn)) { seen.add(d.sn); out.push({ sn: d.sn, ont: null, dev: d }); } }
      for (const c of customers ?? []) { if (out.length >= max) break; const sn = snNorm(c.ontSerial); if (sn && sn.includes(n) && !seen.has(sn)) { seen.add(sn); out.push({ sn, ont: null, dev: null, cust: c }); } }
      return out.map((m) => ({ ...m, cust: m.cust || customerOf(m.sn, m.ont, m.dev) }));
    }
    const rxClass = (rx) => (rx == null ? "" : rx >= -26 ? "good" : rx >= -28 ? "warn" : "late");
    const dbm = (rx) => (rx == null || rx === 0 ? "–" : `${Number(rx).toFixed(1).replace(".", ",")} dBm`);
    const when = (t) => { if (!t) return ""; const m = Math.floor((Date.now() - new Date(t)) / 60000); return m < 1 ? "just now" : m < 120 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
    const ontState = (o) => (!o ? "" : /online|working/i.test(o.st) ? "on" : /los|dying|offline/i.test(o.st) ? "off" : "");
    function modemItem(m, i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      b.append(el("span", `dot ${ontState(m.ont)}`), el("span", "t", m.cust?.nama || m.ont?.name || m.dev?.model || m.sn), el("span", "r", m.ont?.raw || m.sn),
        el("span", "s", [m.ont?.model || m.dev?.model, m.ont && `${m.ont.olt} · ${m.ont.pon}:${m.ont.id}`, m.ont?.rx ? dbm(m.ont.rx) : "", m.cust ? m.cust.username : "no customer linked"].filter(Boolean).join(" · ")));
      b.onclick = () => { if (m.cust) { view.card = m.cust; remember(m.cust); } else view.modem = m.sn; view.sel = 0; draw(); };
      return b;
    }
    // the modem box: on a customer's card, or alone for a modem no customer is linked to
    const mods = new Map(); // key → { el, st, live, pw, form, msg }
    // ---- Remote: one button to the modem's own page ----
    // Remote finds the live session and opens the modem's page through the ERP's 5-minute port on the RO (logged; any
    // PC), and copies the modem's login password when one is saved for its model. (Straight to the modem's IP over the
    // NOC WireGuard never got through, so that way is gone.)
    const LOGINS = "erpDock.modemLogins", KEEP_OPEN = "erpDock.keepOpen"; // the logins stay in this browser, never in the script
    const modelKey = (x) => fold(x || "").trim();
    function loginFor(model) { // the model's own login, else one saved for its brand (the first word, e.g. "zte")
      const all = ls.get(LOGINS, {}), k = modelKey(model); if (!k) return null;
      return all[k] ? { ...all[k], key: k } : all[k.split(" ")[0]] ? { ...all[k.split(" ")[0]], key: k.split(" ")[0] } : null;
    }
    // ---- the router bridge (erp-router-bridge.user.js, a second userscript) ----
    // With it installed and the session's RO set up there, Remote opens the modem without the ERP: a port on the RO
    // itself, only for your own IP, which the router removes after 30 minutes. The bridge keeps the router logins in
    // Tampermonkey's storage and builds the router commands itself; the Dock can only ask it to open or close.
    const bridgeCalls = new Map(); let bridgeN = 0;
    window.addEventListener("message", (e) => { const d = e.data; if (e.source !== window || d?.erpBridge !== "res") return;
      const c = bridgeCalls.get(d.id); if (!c) return; bridgeCalls.delete(d.id); if (d.ok) c.ok(d.data); else { const err = new Error(d.error); err.code = d.code; c.no(err); } });
    const bridge = (op, args = {}, ms = 45000) => new Promise((ok, no) => { const id = `b${++bridgeN}`; bridgeCalls.set(id, { ok, no });
      window.postMessage({ erpBridge: "req", id, op, ...args }, "*"); setTimeout(() => { if (bridgeCalls.delete(id)) no(Object.assign(new Error("router bridge not installed"), { code: "none" })); }, ms); });
    let bridgeInfo = null; // { ros: [{ name, nas }] } once the bridge answered; null when it isn't installed
    const bridgeKnows = (ro, nas) => !!bridgeInfo?.ros.some((c) => (nas && c.nas === nas) || fold(nameNorm(c.name)).split(/[\s-]/)[0] === fold(nameNorm(ro || "")).split(/[\s-]/)[0]);
    const bridgeStatus = () => bridge("status", {}, 700).then((x) => (bridgeInfo = x)).catch(() => (bridgeInfo = null));
    // The ERP opens modems only inside one address range (172.16.0.0/13 in Nov 2026) and refuses others with HTTP 422
    // "di luar rentang". That's the server's rule, so the Dock only says it plainly: which address, which range, and
    // what still works (the network team widening the range, or the router bridge, which doesn't go through the ERP).
    function remoteErr(err, s) {
      const msg = String(err?.message || err || ""), range = /di luar rentang[^(]*\(([\d./]+)\)/i.exec(msg)?.[1];
      if (!range) return null;
      const ro = (s && (realRo(s) || s.ro)) || "this RO", at = s?.addr ? ` (${s.addr})` : "";
      return `the ERP won't open this modem: its address${at} is outside the only range the ERP allows (${range}), because ${ro} gives its customers addresses from another pool. The network team can add that pool to the ERP's Remote range; until then the router bridge opens it without the ERP${bridgeInfo ? ` (Set up ${ro} under Web page)` : " (a second userscript)"}.`;
    }
    async function remoteOwn(m, r, s, win, copied) { // true when the bridge handled it (opened, or failed with a reason)
      if (!(await bridgeStatus())) return false;
      m.msg = { text: "Remote: opening a port on the RO through the router bridge…" }; modemDraw(m);
      try {
        const o = await bridge("open", { ro: s.ro, nas: s.ip, modemIp: s.addr, minutes: 30, tag: r.username });
        m.web.own = o; m.web.tunnel = null;
        if (win && !win.closed) win.location.replace(o.url); else window.open(o.url, "_blank", "noopener");
        m.msg = { good: true, text: `Remote: opened ${o.url} on ${o.ro} without the ERP${/^http:\/\/10\.99\.98\./.test(o.url) ? " over the NOC WireGuard" : ""}, for your IP (${o.me}) only; the router removes it in 30 minutes.${copied}` };
      } catch (err) {
        if (err.code === "noro") { // not set up for this RO yet: offer the setup instead of the ERP's access (WireGuard-only, 2 a 10 min)
          m.web.needSetup = realRo(s) || s.ro; win?.close(); m.msg = { text: `Remote: the router bridge doesn't know ${m.web.needSetup} yet. Press "Set up ${m.web.needSetup}" under Web page, then Remote again.` }; modemDraw(m); return true; }
        win?.close(); m.msg = { bad: true, text: `Remote (router bridge): ${err.message}` };
      }
      modemDraw(m); return true;
    }
    // ---- Open from anywhere: the ERP's port on the RO's public address ----
    // The ERP's 5-minute access gives the RO's WireGuard address, which loads only on a PC on the NOC WireGuard. The
    // port it opens is on the RO itself, so with the RO's public address saved (once per RO, in this browser only) the
    // same port opens from any network. While open, anyone who knows the address and port reaches the modem's login
    // page, as with the ERP's own link; it closes after 5 minutes.
    const RO_PUBLIC = "erpDock.roPublic";
    const roPubKey = (ro) => fold(nameNorm(ro || "")).trim();
    const innerUrl = (url) => /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(url || "");
    function roPublic(ro) { // saved for this RO, else for the one RO with the same main word (PUNUNG NEW is PUNUNG)
      if (!ro) return ""; const all = ls.get(RO_PUBLIC, {}), k = roPubKey(ro); if (all[k]) return all[k];
      const same = Object.keys(all).filter((x) => x.split(" ")[0] === k.split(" ")[0]); return same.length === 1 ? all[same[0]] : "";
    }
    function publicUrl(url, ro) {
      const host = roPublic(ro); if (!host || !innerUrl(url)) return null;
      try { const u = new URL(url); u.hostname = host.replace(/^\w+:\/\//, "").replace(/[:/].*$/, ""); return u.toString(); } catch { return null; }
    }
    // the RO's public address: shown with Edit, or a field to add it
    function roPublicRow(m, ro, redraw) {
      const box = el("p", "note pubrow"), cur = roPublic(ro), f = (m.pubEdit ||= {});
      if (f.ro === ro) {
        const i = el("input", "field"); i.placeholder = "public IP or hostname"; i.value = f.v ?? cur; i.dataset.k = `${m.key}pub`; i.autocomplete = "off"; i.spellcheck = false; i.oninput = () => { f.v = i.value; };
        const save = el("button", "copy", "Save"); save.type = "button";
        save.onclick = () => { const v = String(f.v ?? cur).trim().replace(/^\w+:\/\//, "").replace(/[:/].*$/, ""); const all = ls.get(RO_PUBLIC, {});
          if (v) all[roPubKey(ro)] = v; else delete all[roPubKey(ro)]; ls.set(RO_PUBLIC, all); m.pubEdit = {}; if (m.web?.tunnel) m.web.tunnel.pub = publicUrl(m.web.tunnel.url, m.web.tunnel.ro); redraw(); };
        const cancel = el("button", "copy", "Cancel"); cancel.type = "button"; cancel.onclick = () => { m.pubEdit = {}; redraw(); };
        box.append(`${ro}'s public address: `, i, save, cancel); return box;
      }
      const ed = el("button", "copy", cur ? "Edit" : `Add ${ro}'s public address`); ed.type = "button"; ed.onclick = () => { m.pubEdit = { ro, v: cur }; redraw(); };
      if (cur) box.append("Open from anywhere: ", el("span", "mono", cur), " ", ed); else box.append("To open from any network, not only the NOC WireGuard: ", ed);
      return box;
    }
    async function remoteGo(r) {
      const key = `u:${r.username}`, m = mods.get(key); if (!m) return;
      let win = null; try { win = window.open("about:blank", "_blank"); if (win) win.opener = null; } catch { /* blocked: the access opens in a new tab instead */ }
      const redraw = () => modemDraw(m);
      m.msg = { text: "Remote: finding the modem…" }; redraw(); m.el.scrollIntoView({ block: "nearest" });
      await openWeb(m, r.username, redraw);
      const w = m.web, s = w.sess, { ont, dev } = modemOf(r), login = loginFor(ont?.model || dev?.model);
      if (!s) { win?.close(); m.msg = { bad: true, text: `Remote: not online now (no PPPoE session), so the modem can't be reached.${ont || dev ? " Reboot still works through TR-069 or the OLT." : ""}` }; return redraw(); }
      const copied = login ? " Login password copied." : "";
      if (login) navigator.clipboard?.writeText(login.p).catch(() => {});
      if (s.ip && await remoteOwn(m, r, s, win, copied)) return;
      if (!w.id || !w.erpFound) { win?.close(); m.msg = { bad: true, text: `Remote: the ERP's Remote ONU can't find this session${w.erpRo && w.erpRo !== s.ro ? ` (it has the customer on ${w.erpRo}, the session is on ${s.ro}: correct the RO in the ERP)` : ""}, so the 5-minute access can't be opened.${realRo(s) && w.erpRo && fold(w.erpRo) !== fold(realRo(s)) ? " Fix RO under Web page, then press Remote again." : ""}` }; return redraw(); }
      try {
        w.tunnel = null; await openTunnel(m, w, win);
        if (ls.get(KEEP_OPEN, false)) { w.keep = true; keepTick(m, w); }
        // the ERP's "from anywhere" address is often inside the NOC WireGuard (10.99.98.x), so it opens only on a PC on it
        const inner = innerUrl(w.tunnel?.url) && !w.tunnel?.pub;
        m.msg = { good: !inner, text: `Remote: opened through the ERP's 5-minute access${w.tunnel?.pub ? ` on ${w.tunnel.ro || "the RO"}'s public address, so it loads from any network` : ""}${w.keep ? ", kept open while this tab is" : ""}.${inner ? ` Its address (${w.tunnel.url}) is inside the NOC WireGuard, so it only loads on a PC connected to it. Add ${w.tunnel.ro || "the RO"}'s public address under Web page to open it from anywhere.` : ""}${copied}` };
      } catch (err) { win?.close(); const why = remoteErr(err, s); m.msg = { bad: true, text: why ? `Remote: ${why}` : `Remote: access not opened (${err.message}).` }; }
      redraw();
    }
    // The ERP's access is a port on the RO that the router removes after 5 minutes, on purpose. Keep open (off unless you
    // turn it on) asks for it again ~30 s before it closes, as pressing the button again would (each one logged), for
    // at most 30 minutes, and stops as soon as the modem's tab is closed; when the new access has another address, the
    // modem's tab is moved to it (its login may need entering again).
    async function openTunnel(m, w, win) {
      const j = await api("/api/noc/remote-modem", { customerId: w.id }), min = Number(j.menit) > 0 ? Number(j.menit) : 5, secs = Number(j.kedaluwarsaDetik) || min * 60;
      const url = String(j.url), moved = w.tunnel && w.tunnel.url !== url;
      const ro = String(j.ro || w.erpRo || ""), pub = publicUrl(url, ro), go = pub || url; // from anywhere when the RO's public address is saved
      w.tunnel = { url, pub, ro, until: Date.now() + secs * 1000, note: j.keterangan || "", since: w.tunnel?.since || Date.now() };
      if (win) w.win = win;
      if (w.win && !w.win.closed) { if (!w.renewing || moved) try { w.win.location.replace(go); } catch { window.open(go, "_blank", "noopener"); } }
      else if (!w.renewing) window.open(go, "_blank", "noopener");
      return moved;
    }
    function keepTick(m, w) {
      clearInterval(w.keepTimer);
      w.keepTimer = setInterval(async () => {
        const t = w.tunnel;
        if (!w.keep || !t) return clearInterval(w.keepTimer);
        const stop = (text) => { w.keep = false; m.msg = { text }; modemDraw(m); clearInterval(w.keepTimer); };
        if (w.win?.closed) return stop("Keep open stopped: the modem's tab was closed, so the access closes when its time runs out.");
        if (Date.now() - t.since > 30 * 60000) return stop("Keep open stopped after 30 minutes; press Remote again if you still need the modem.");
        if (t.until - Date.now() > 30000 || w.renewing) return;
        w.renewing = true;
        try { const moved = await openTunnel(m, w); m.msg = { good: true, text: moved ? "Access renewed at a new address: the modem's tab was moved there (log in again if it asks)." : "Access renewed for another 5 minutes." }; }
        catch (err) { w.keep = false; m.msg = { bad: true, text: `Access not renewed (${err.message}); it closes when the time runs out.` }; }
        w.renewing = false; modemDraw(m);
      }, 5000);
    }
    function loginRow(m, model) {
      const box = el("span"), f = m.login, saved = loginFor(model);
      if (f) { // the form: model (or just the brand, for all its models), user, password
        const inp = (k, ph, type = "text") => { const i = el("input", "field"); i.type = type; i.placeholder = ph; i.value = f[k] || ""; i.autocomplete = "off"; i.dataset.k = `${m.key}lg${k}`; i.setAttribute("aria-label", ph); i.oninput = () => { f[k] = i.value; }; return i; };
        const save = el("button", "copy", "Save"); save.type = "button";
        save.onclick = () => { const k = modelKey(f.model); if (!k || !f.u) return; const all = ls.get(LOGINS, {}); all[k] = { u: f.u.trim(), p: f.p || "" }; ls.set(LOGINS, all); m.login = null; modemDraw(m); };
        const cancel = el("button", "copy", "Cancel"); cancel.type = "button"; cancel.onclick = () => { m.login = null; modemDraw(m); };
        const form = el("span", "loginform"); form.append(inp("model", "model, or brand for all"), inp("u", "user"), inp("p", "password", "password"), save, cancel,
          el("span", "sub", "Kept unencrypted in this browser: save it only on your own PC, never a shared one.")); box.append(form);
        return box; }
      if (saved) {
        box.append(el("span", "mono", `${saved.u} · ${"•".repeat(Math.min(8, saved.p.length || 1))}`));
        const cu = el("button", "copy", "Copy user"); cu.type = "button"; cu.onclick = () => copy(saved.u, cu);
        const cp = el("button", "copy", "Copy password"); cp.type = "button"; cp.onclick = () => copy(saved.p, cp);
        const ed = el("button", "copy", "Edit"); ed.type = "button"; ed.onclick = () => { m.login = { model: saved.key, u: saved.u, p: saved.p }; modemDraw(m); };
        const rm = el("button", "copy", "Remove"); rm.type = "button"; rm.onclick = () => { const all = ls.get(LOGINS, {}); delete all[saved.key]; ls.set(LOGINS, all); modemDraw(m); };
        box.append(cu, cp, ed, rm); if (saved.key !== modelKey(model)) box.append(el("span", "sub", ` (saved for all ${saved.key.toUpperCase()})`)); return box; }
      const add = el("button", "copy", model ? `Save a login for ${model}` : "Save a login"); add.type = "button";
      add.onclick = () => { m.login = { model: model || "", u: "", p: "" }; modemDraw(m); }; box.append(add); return box;
    }
    // Putus sesi: the ERP's Kick (RADIUS page → a customer's row → Kick, "Putus paksa sesi"): drops the PPPoE session on
    // the router so the modem logs in again by itself, a quick restart of the connection without touching the modem.
    // Same request as the ERP's button (logged in its audit); the ERP allows it to roles with "Putus Sesi Pengguna" (NOC).
    function kickButton(m, redraw) {
      const u = m.r?.username; if (!u) return null;
      m.kick ||= { armed: 0 };
      const b = armButton(m.kick, "Putus sesi", "Click again: drop the session · back in seconds", async () => {
        m.kick.armed = 0; m.msg = { text: "Dropping the session…" }; redraw();
        try {
          const j = await api("/api/admin/ldn-radius/billing", { action: "kick", username: u });
          if (!j?.success) throw new Error(j?.error || j?.result?.error || "not dropped");
          shiftNote("tiket", `Putus sesi ${u} (PPPoE login ulang)`, u);
          m.msg = { good: true, text: `Session dropped: the modem logs in again by itself, usually within 10–30 seconds.` };
        } catch (err) { m.msg = { bad: true, text: `Putus sesi failed: ${err.message}` }; }
        redraw(); }, redraw, `${m.key}kick`);
      b.classList.remove("wide", "primary"); if (!b.classList.contains("arm")) b.classList.add("btn"); return b;
    }
    function modemBox(key, r) {
      let m = mods.get(key);
      if (!m) { m = { el: el("div", "near modem rise"), rb: { armed: 0 }, wf: { armed: 0 }, key, r }; m.el.style.setProperty("--i", "3"); mods.set(key, m); } // reboot and WiFi each arm on their own
      m.r = r; modemDraw(m);
      if (!onts || !acs) Promise.all([ontIndex(), acsIndex()]).then(() => modemDraw(m)).catch((e) => { m.msg = { bad: true, text: e.message }; modemDraw(m); });
      return m.el;
    }
    function modemDraw(m) {
      const redraw = () => modemDraw(m), focus = document.activeElement?.dataset?.k, parts = [];
      const head = el("div", "row"), e = el("div", "eyebrow"); e.style.margin = "0"; e.append("Modem"); head.append(e); parts.push(head);
      if (!onts || !acs) { parts.push(el("p", "note ld", "Looking the modem up on the OLTs… (the first time takes about 10 seconds)")); m.el.replaceChildren(...parts); return; }
      const { sn, ont, dev } = m.r ? modemOf(m.r) : { sn: m.key, ont: onts.bySn.get(m.key), dev: acs.bySn.get(m.key) };
      if (!ont && !dev) { parts.push(el("p", "note", sn ? `${sn} isn't on any OLT's list or on TR-069.` : "No modem serial on file, and no ONT or TR-069 modem logs in with this username."));
        if (m.r) { const b = el("button", "btn primary", "Remote ↗"); b.type = "button"; b.dataset.k = `${m.key}remote`; b.onclick = () => remoteGo(m.r); const a = el("div", "actions"); a.append(b); const k = kickButton(m, redraw); if (k) a.append(k); parts.push(a);
          parts.push(webSection(m, m.r.username, null, redraw)); }
        if (m.msg) parts.push(el("p", `note ${m.msg.bad ? "late" : m.msg.good ? "good" : ""}`, m.msg.text));
        m.el.replaceChildren(...parts); return; }
      const live = m.live, st = live?.status || ont?.st, pill = el("span", "pill");
      pill.append(el("span", `dot ${ontState({ st })}`), st ? st[0].toUpperCase() + st.slice(1) : "TR-069 only"); head.append(pill);
      const facts = el("dl", "facts"), fact = (label, value, opts = {}) => { if (!value) return; const dd = el("dd", opts.cls || null);
        if (value instanceof Node) dd.append(value); else dd.append(value);
        if (opts.copy) { const c = el("button", "copy", "Copy"); c.type = "button"; c.onclick = () => copy(String(opts.copy), c); dd.append(c); }
        if (opts.extra) dd.append(opts.extra); facts.append(el("dt", null, label), dd); };
      fact("SN", ont?.raw || sn, { cls: "mono", copy: ont?.raw || sn });
      fact("Model", ont?.model || dev?.model);
      if (ont) fact("OLT", `${ont.olt} · PON ${ont.pon} · ONU ${ont.id}`);
      if (ont) {
        const rx = live?.rxPower ?? ont.rx, sig = el("span"); sig.append(el("span", `rx ${rxClass(rx)}`, dbm(rx)));
        const more = [live?.rxPowerOlt ? `OLT side ${dbm(live.rxPowerOlt)}` : "", (live?.distance ?? ont.dist) ? `${Math.round(live?.distance ?? ont.dist)} m` : "", live ? (live.lastUpdated ? when(live.lastUpdated) : "now") : when(ont.seen)].filter(Boolean);
        if (more.length) sig.append(el("span", "sub", ` · ${more.join(" · ")}`));
        const read = el("button", "copy", m.reading ? "Reading…" : "Read now"); read.type = "button"; read.disabled = !!m.reading; read.dataset.k = `${m.key}read`;
        read.onclick = async () => { m.reading = true; redraw();
          try { const j = await api(`/api/olt/profiles/${ont.pid}/onts/${encodeURIComponent(ont.raw)}/signal`); m.live = j.data || null; m.msg = j.cached ? { text: "The OLT only had a stored reading." } : null; }
          catch (err) { m.msg = { bad: true, text: `Couldn't read the signal: ${err.message}` }; }
          m.reading = false; redraw(); };
        fact("Signal", sig, { extra: read });
      }
      if (dev) {
        const pend = m.pending && (m.pending.ssid && m.pending.ssid !== dev.ssid || m.pending.ssid5 && m.pending.ssid5 !== dev.ssid5) ? m.pending : null;
        if (m.pending && !pend && (m.pending.ssid || m.pending.ssid5)) { m.pending = null; m.msg = { good: true, text: "The modem now reports the new WiFi name." }; }
        fact("TR-069", `last report ${when(dev.inform) || "never"}${dev.ssid ? ` · WiFi ${dev.ssid}${dev.ssid5 ? ` / ${dev.ssid5}` : ""}` : ""}${pend ? ` → changing to ${[pend.ssid, pend.ssid5].filter(Boolean).join(" / ")} (shows here once the modem reports it)` : ""}`);
      }
      else fact("TR-069", "not connected: WiFi can't be changed from here, reboot goes through the OLT");
      if (m.r && ont?.pppoe && lower(ont.pppoe) !== lower(m.r.username)) fact("Note", `the OLT has this ONT under ${ont.pppoe}`, { cls: "warn" });
      fact("Login", loginRow(m, ont?.model || dev?.model || ""));
      parts.push(facts);
      // actions
      const acts = el("div", "actions"), btn = (label, fn, k) => { const b = el("button", "btn", label); b.type = "button"; b.onclick = fn; b.dataset.k = `${m.key}${k}`; acts.append(b); return b; };
      if (m.r) { const b = btn("Remote ↗", () => remoteGo(m.r), "remote"); b.classList.add("primary"); b.title = "Open the modem's page (R on the card)"; }
      if (dev) {
        btn(m.pw ? "Hide password" : m.pwBusy ? "Opening…" : "WiFi password", async () => {
          if (m.pw) { m.pw = null; return redraw(); }
          m.pwBusy = true; redraw();
          try { const j = await api(`/api/olt/acs/devices/${encodeURIComponent(dev.id)}/sandi-wifi`, {}); m.pw = j.data?.sandi ? j.data : { ...(j.data || {}), none: true }; clearTimeout(m.pwTimer); m.pwTimer = setTimeout(() => { m.pw = null; redraw(); }, 30000); }
          catch (err) { m.msg = { bad: true, text: `Password not shown: ${err.message}` }; }
          m.pwBusy = false; redraw(); }, "pw");
        btn(m.form ? "Cancel" : "Change WiFi", () => { m.form = m.form ? null : { pita: dev.ssid5 ? "keduanya" : "2.4GHz", ssid: dev.ssid, ssid5: dev.ssid5, password: "" }; m.wf.armed = 0; redraw(); }, "wifi");
      }
      const viaAcs = dev && Date.now() - new Date(dev.inform) < 15 * 60000, via = viaAcs ? "TR-069" : ont ? "the OLT" : null;
      if (via) {
        const rb = armButton(m.rb, `Reboot (via ${via})`, "Click again: reboot · offline ~1 min", async () => {
          m.rb.armed = 0; m.msg = { text: "Sending the reboot…" }; redraw();
          try {
            const j = viaAcs ? await api(`/api/olt/acs/devices/${encodeURIComponent(dev.id)}`, { action: "reboot" }) : await api("/api/admin/reboot-onu-by-sn", { serialNumber: ont.raw });
            const q = j.data?.status;
            shiftNote("tiket", `Reboot modem ${m.r?.username || ont?.raw || m.key} lewat ${via}`, m.r?.username || "");
            m.msg = { good: true, text: q === "queued-offline" ? "The modem isn't answering TR-069: the reboot waits until it does." : q === "queued-natbound" ? "Queued: it reboots at the modem's next report (within ~5 min)." : `Reboot sent via ${via}. Back in 1–3 minutes.` };
          } catch (err) { m.msg = { bad: true, text: `Reboot failed: ${err.message}` }; }
          redraw(); }, redraw, `${m.key}reboot`);
        rb.classList.remove("wide", "primary"); if (!rb.classList.contains("arm")) rb.classList.add("btn"); acts.append(rb);
      }
      { const k = kickButton(m, redraw); if (k) acts.append(k); }
      parts.push(acts);
      { const u = m.r?.username || ont?.pppoe || dev?.pppoe; if (u) parts.push(webSection(m, u, dev, redraw)); }
      if (m.pw) { // the ERP's answer: the password it last set (the modem itself never reveals it), for which network, and whose modem it is
        const box = el("div", "pw"), net = m.pw.ssidTercatat || m.pw.ssid || m.pw.ssidModem?.ssid24 || dev?.ssid || "", who = m.pw.pelanggan?.nama || "";
        if (m.pw.none) box.append(el("span", null, "No WiFi password on record: the modem doesn't reveal it, and none was ever set through the ERP. Set a new one with Change WiFi."));
        else { box.append(el("span", null, `${net ? `${net} · ` : ""}${m.pw.sandi}`)); const c = el("button", "copy", "Copy"); c.type = "button"; c.onclick = () => copy(m.pw.sandi, c); box.append(c); }
        parts.push(box);
        if (!m.pw.none) parts.push(el("p", `note${m.pw.sandiTakPasti || m.pw.ssidBeda ? " warn" : ""}`, [
          m.pw.sumber === "catatan-erp" || !m.pw.sumber ? "The last password set through the ERP: if the customer changed it on the modem themselves, it no longer works." : "",
          m.pw.ssidBeda ? `It was set for ${m.pw.ssidTercatat}, but the modem's WiFi is now ${m.pw.ssidModem?.ssid24 || dev?.ssid || "another name"}.` : "",
          m.pw.sandiTakPasti ? "The ERP isn't sure it's still current." : "", "Hidden again in 30 seconds. Only give it to this modem's customer."].filter(Boolean).join(" ")));
        if (who && m.r?.nama && fold(who) !== fold(m.r.nama)) parts.push(el("p", "note warn", `The ERP has this modem under ${who}, not ${m.r.nama}: check the modem serial before giving the password out.`)); }
      if (m.form && dev) parts.push(wifiForm(m, dev, redraw));
      if (m.msg) parts.push(el("p", `note ${m.msg.bad ? "late" : m.msg.good ? "good" : ""}`, m.msg.text));
      m.el.replaceChildren(...parts);
      if (focus && m.el.isConnected) m.el.querySelector(`[data-k="${focus}"]`)?.focus();
    }
    // ---- the modem's own web page ----
    // The ERP's Remote ONU looks for the session only on the RO the customer record names, and about 1 in 10 online
    // customers are really on another RO (old ARJOSARI/TREMAS records), so it finds nothing. Here the address comes
    // from RADIUS (the live session: its IP and real RO). The page opens through the ERP's temporary port on the RO
    // (5 minutes, logged), which needs the ERP to find the session too.
    function webSection(m, username, dev, redraw) {
      const w = m.web, box = el("div", "webbox");
      const head = el("div", "row"), e = el("div", "eyebrow"); e.style.margin = "12px 0 0"; e.append("Web page"); head.append(e); box.append(head);
      if (!w) {
        const b = el("button", "btn", "Find the modem's address"); b.type = "button"; b.dataset.k = `${m.key}web`; b.style.marginTop = "8px";
        b.onclick = () => openWeb(m, username, redraw); box.append(b); return box;
      }
      if (w.busy) { box.append(el("p", "note ld", "Reading the live session and asking the ERP…")); return box; }
      if (w.err) box.append(el("p", "note late", w.err));
      const s = w.sess;
      if (!s) { box.append(el("p", "note", "Not online now (no PPPoE session in RADIUS), so the modem can't be reached.")); return box; }
      const facts = el("dl", "facts"), ip = el("dd", "mono", s.addr); const c = el("button", "copy", "Copy"); c.type = "button"; c.onclick = () => copy(s.addr, c); ip.append(c);
      facts.append(el("dt", null, "Modem IP"), ip, el("dt", null, "On"), el("dd", null, `${s.ro} · online ${dur(s.up)}`)); box.append(facts);
      // the RO the session is really on, as the ERP names it: the NAS with the session's NAS address and the same name
      const real = realRo(s);
      if (w.erpRo && real && fold(w.erpRo) !== fold(real)) {
        box.append(el("p", "note warn", `The ERP has this customer on ${w.erpRo}, but the session is on ${real}: the ERP's Remote ONU and its 5-minute access look on ${w.erpRo} and can't find it.`));
        const fx = armButton(w.fix ||= { armed: 0 }, `Fix RO: set to ${real}`, `Click again: set the ERP record to ${real}`, async () => {
          w.fix.armed = 0; w.fixing = true; redraw();
          try {
            const j = await api("/api/admin/ldn-radius/bulk-set-router", { usernames: [username], router: real });
            if (!j?.success && !j?.mapUpdated) throw new Error(j?.error || (j?.errors || []).join("; ") || "not set");
            if (m.r) m.r.router = real;
            shiftNote("pemeliharaan", `Fix RO ${username}: ${w.erpRo} → ${real} (data ERP disamakan dengan sesi)`, username);
            await openWeb(m, username, redraw);
            // Remote ONU reads its own copy of the customer list, which Set Router doesn't refresh right away
            const stale = m.web?.erpRo && fold(m.web.erpRo) !== fold(real);
            m.msg = { good: true, text: `RO set to ${real} (LDN ${j.mapUpdated ?? "?"}, ERP master ${j.fsUpdated ?? "?"}). Only the record changed; the connection stays as it is.${stale ? ` The ERP's Remote ONU still reads ${m.web.erpRo} from its own copy of the customer list, which Set Router doesn't refresh; Remote works once the ERP updates that copy.` : ""}` };
          } catch (err) { m.msg = { bad: true, text: `RO not changed: ${err.message}` }; }
          w.fixing = false; redraw(); }, redraw, `${m.key}fixro`);
        fx.classList.remove("wide"); if (w.fixing) { fx.disabled = true; fx.textContent = "Setting…"; }
        box.append(fx, el("p", "note", "Uses the ERP's own Set Router (LDN → Pelanggan): it changes the record (Router column and ERP master), not the PPPoE connection."));
      } else if (w.erpRo && !real && fold(nameNorm(w.erpRo)) !== fold(nameNorm(s.ro || "")))
        box.append(el("p", "note warn", `The ERP has this customer on ${w.erpRo}, but the session is on ${s.ro}; which ERP router that is isn't certain, so fix it in LDN → Pelanggan → Set Router.`));
      // the router bridge's own access: countdown and Close now
      if (w.own && w.own.until > Date.now()) {
        const p = el("p", "note good"), a = el("a", null, w.own.url); a.href = w.own.url; a.target = "_blank"; a.rel = "noreferrer noopener";
        const cl = el("button", "copy", "Close now"); cl.type = "button"; cl.dataset.k = `${m.key}ownclose`;
        cl.onclick = async () => { cl.disabled = true; try { await bridge("close", { handle: w.own.handle }); w.own = null; m.msg = { good: true, text: "Closed on the router." }; } catch (err) { m.msg = { bad: true, text: `Not closed: ${err.message} (the router removes it by itself at the end).` }; } redraw(); };
        p.append("Open (router bridge): ", a, ` · until ${hhmm(w.own.until)} · `, cl); box.append(p);
      }
      const want = realRo(s) || s.ro;
      if (bridgeInfo && want && !bridgeKnows(want, s.ip)) {
        const su = el("button", "btn", `Set up ${want} by hand`); su.type = "button"; su.dataset.k = `${m.key}bsetup`;
        su.onclick = async () => { await bridge("setup", { ro: want }, 600000).catch(() => null); await bridgeStatus(); w.needSetup = null; redraw(); }; // cancelled halfway: still not known, so the button stays
        const p = el("p", "note"); p.append(`The router bridge doesn't know ${want} yet. Find all ROs on the NOC WireGuard at once (one RouterOS login; needs this PC on the WireGuard), or set this one up by hand, then press Remote.`);
        const fa = el("button", "btn", w.finding ? "Looking at 10.99.98.1–254… (~30 s)" : "Find all ROs on the WireGuard"); fa.type = "button"; fa.disabled = !!w.finding; fa.dataset.k = `${m.key}bfind`;
        fa.onclick = async () => { w.finding = true; redraw();
          try { const r = await bridge("discover", {}, 600000); m.msg = r ? { good: r.found.length > 0, text: `Router bridge: found ${r.found.length} RO${r.found.length === 1 ? "" : "s"} on the WireGuard${r.found.length ? ` (${r.found.join(", ")})` : " (is this PC on the NOC WireGuard, and is the RouterOS www service on?)"}${r.refused.length ? `; login refused on ${r.refused.join(", ")}` : ""}.` } : null; }
          catch (err) { m.msg = { bad: true, text: `Router bridge: ${err.message}` }; }
          w.finding = false; await bridgeStatus(); redraw(); };
        const acts = el("div", "actions"); acts.append(fa, su); box.append(p, acts);
      }
      // test and 5-minute access, through the ERP when it found the session
      const acts = el("div", "actions");
      if (w.id && w.erpFound) {
        const t = el("button", "btn", w.probing ? "Testing… (~20 s)" : "Test from the RO"); t.type = "button"; t.disabled = !!w.probing; t.dataset.k = `${m.key}probe`;
        t.onclick = async () => { w.probing = true; redraw();
          try { const j = await api("/api/noc/remote-onu", { customerId: w.id, probe: true }); w.probe = j.probe; } catch (err) { w.err = `Test failed: ${err.message}`; }
          w.probing = false; redraw(); };
        acts.append(t);
        if (!w.tunnel || w.tunnel.until < Date.now()) {
          const go = armButton(w.st, roPublic(w.erpRo) ? "Open from anywhere · 5 min" : "Open on the NOC WireGuard · 5 min", "Click again: open a 5-minute port on the RO (logged)", () => {
            let win = null; try { win = window.open("about:blank", "_blank"); if (win) win.opener = null; } catch { /* blocked */ }
            w.st.armed = 0; w.opening = true; redraw();
            w.tunnel = null;
            openTunnel(m, w, win).then(() => { if (ls.get(KEEP_OPEN, false)) { w.keep = true; keepTick(m, w); } }).catch((err) => { win?.close(); const why = remoteErr(err, w.sess); w.err = why ? `Access not opened: ${why}` : `Access not opened: ${err.message}. Dashbor NOC → Remote ONU → "Buka Akses 5 Menit" sends the same request.`; }).finally(() => { w.opening = false; redraw(); });
          }, redraw, `${m.key}tunnel`);
          go.classList.remove("wide", "primary"); if (w.opening) { go.disabled = true; go.textContent = "Opening…"; } acts.append(go);
        }
      } else if (!w.id) acts.append(el("span", "sub", "The ERP's Remote ONU doesn't know this username, so there's no 5-minute access."));
      box.append(acts);
      if (w.id && (w.tunnel?.ro || w.erpRo)) box.append(roPublicRow(m, w.tunnel?.ro || w.erpRo, redraw));
      if (w.tunnel && w.tunnel.until > Date.now()) {
        const go = w.tunnel.pub || w.tunnel.url, p = el("p", "note good"), a = el("a", null, go); a.href = go; a.target = "_blank"; a.rel = "noreferrer noopener";
        const left = el("b"); p.append(w.tunnel.pub ? "Open from anywhere: " : "Open now: ", a, w.keep ? " · renews in " : " · closes in ", left); box.append(p);
        if (w.tunnel.pub) { const wg = el("p", "note"), b = el("a", null, w.tunnel.url); b.href = w.tunnel.url; b.target = "_blank"; b.rel = "noreferrer noopener"; wg.append("On the NOC WireGuard: ", b); box.append(wg); }
        const kp = el("button", `copy${w.keep ? " on" : ""}`, w.keep ? "Keep open: on" : "Keep open: off"); kp.type = "button"; kp.dataset.k = `${m.key}keep`;
        kp.title = "Ask for the access again before it closes, up to 30 minutes, until the modem's tab is closed (each renewal is logged like a press)";
        kp.onclick = () => { w.keep = !w.keep; ls.set(KEEP_OPEN, w.keep); if (w.keep) { w.tunnel.since = Date.now(); keepTick(m, w); } else clearInterval(w.keepTimer); redraw(); };
        p.append(" ", kp);
        const tick = (first) => { if (!w.tunnel) return; const sLeft = Math.max(0, Math.round((w.tunnel.until - Date.now()) / 1000)); left.textContent = `${Math.floor(sLeft / 60)}:${String(sLeft % 60).padStart(2, "0")}`;
          if (!sLeft && !w.keep) { w.tunnel = null; redraw(); } else if (!sLeft) redraw(); else if (first || left.isConnected) setTimeout(tick, 1000); }; // the first tick runs before the box is on the page
        tick(true);
      }
      if (w.probe) {
        const say = { menjawab: "answers", tidakMenjawab: "no answer", takDiuji: "not tested", takTerbaca: "unclear" };
        const r = el("p", "note"); r.append(`From ${s.ro}: ping ${say[w.probe.ping?.status] || "–"}`);
        for (const x of w.probe.http || []) { r.append(" · "); r.append(el("span", x.status === "menjawab" ? "good" : x.status === "tidakMenjawab" ? "late" : "", `port ${x.port} ${say[x.status] || x.status}${x.http ? ` (${x.http})` : ""}`)); }
        box.append(r);
        if ((w.probe.http || []).length && w.probe.http.every((x) => x.status === "tidakMenjawab")) // only a clear "no" on every port
          box.append(el("p", "note warn", dev ? "This modem doesn't serve its web page on the internet side. Use WiFi password, Change WiFi or Reboot above: they go through TR-069." : "This modem doesn't serve its web page on the internet side, and it isn't on TR-069: it needs a visit, or TR-069 set up on it."));
      }
      return box;
    }
    const dur = (sec) => { const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), mi = Math.floor((sec % 3600) / 60); return d ? `${d} d ${h} h` : h ? `${h} h ${mi} min` : `${mi} min`; };
    // the ERP's router list (LDN → Router (NAS)): name and address. A session's RO is the NAS with the session's NAS
    // address, if its main name agrees too (ARJOSARI and RO ARJOSARI are different routers; the address tells them apart)
    let nasList = null;
    const nasIndex = () => (nasList ? Promise.resolve(nasList) : api("/api/admin/ldn-radius/nas").then((j) => (nasList = j.nas || [])).catch(() => []));
    function realRo(s) {
      if (!s?.ip || !nasList) return null;
      const word = (x) => fold(nameNorm(x)).split(/[\s-]/)[0]; // "PUNUNG" is RO PUNUNG NEW, "RO-NGADIROJO-E2E" is NGADIROJO
      const n = nasList.find((x) => x.nasname === s.ip && (!s.ro || word(x.shortname) === word(s.ro)));
      return n ? String(n.shortname).trim() : null;
    }
    async function openWeb(m, username, redraw) {
      const w = (m.web = { busy: true, st: { armed: 0 } }); redraw();
      const u = lower(username);
      await Promise.all([nasIndex(), bridgeStatus()]); // tiny lists, kept after the first time
      const [lv, erp] = await Promise.all([
        (live && Date.now() - live.at < 30000 ? Promise.resolve(live) : (live = null, liveSessions())).catch((e) => { w.err = `RADIUS sessions not read: ${e.message}`; return null; }),
        api(`/api/noc/remote-onu?q=${encodeURIComponent(username)}`).then(async (j) => { const c = (j.hasil || []).find((x) => lower(x.username) === u); if (!c) return null;
          const d = await api("/api/noc/remote-onu", { customerId: c.customerId, probe: false }); return { id: c.customerId, ro: c.ro, found: d.sumberSesi === "live" || d.sumberSesi === "snapshot", ip: d.sesi?.ip }; }).catch(() => null),
      ]);
      const s = lv?.by.get(u);
      w.sess = s && s.addr ? s : erp?.ip ? { addr: erp.ip, ro: erp.ro, up: 0 } : null;
      w.id = erp?.id; w.erpRo = erp?.ro; w.erpFound = !!erp?.found; w.busy = false; redraw();
    }
    function wifiForm(m, dev, redraw) {
      const f = m.form, form = el("form"); form.onsubmit = (ev) => ev.preventDefault();
      const seg = el("div", "seg");
      for (const [v, l] of [["2.4GHz", "2,4 GHz"], ["5GHz", "5 GHz"], ["keduanya", "Both"]]) { const b = el("button", null, l); b.type = "button"; b.setAttribute("aria-pressed", String(f.pita === v)); b.onclick = () => { f.pita = v; m.wf.armed = 0; redraw(); }; seg.append(b); }
      const lab = (t, x) => { const l = el("label", "lbl"); l.append(t, x); return l; };
      const inp = (k, ph, val) => { const i = el("input", "field"); i.value = val ?? ""; i.placeholder = ph; i.dataset.k = `${m.key}${k}`; i.autocomplete = "off"; i.spellcheck = false; i.oninput = () => { f[k] = i.value; m.wf.armed = 0; }; return i; };
      const parts = [lab("Band", seg)];
      if (f.pita !== "5GHz") parts.push(lab("WiFi name (2,4 GHz)", inp("ssid", "keep as it is", f.ssid)));
      if (f.pita !== "2.4GHz") parts.push(lab("WiFi name (5 GHz)", inp("ssid5", dev.ssid5 ? "keep as it is" : "this modem reports no 5 GHz", f.ssid5)));
      const pw = inp("password", "new password, 8–63 characters (empty keeps it)", f.password);
      const gen = el("button", "copy", "Make one"); gen.type = "button";
      gen.onclick = () => { const a = "abcdefghjkmnpqrstuvwxyz23456789"; f.password = Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => a[x % a.length]).join(""); m.wf.armed = 0; redraw(); };
      const pl = lab("New password", pw); pl.append(gen); parts.push(pl);
      const body = { action: "wifi-update", pita: f.pita };
      if (f.pita !== "5GHz" && f.ssid?.trim() && f.ssid.trim() !== dev.ssid) body.ssid = f.ssid.trim();
      if (f.pita !== "2.4GHz" && f.ssid5?.trim() && f.ssid5.trim() !== dev.ssid5) body.ssid5g = f.ssid5.trim();
      if (f.password) body.password = f.password;
      const bad = f.password && (f.password.length < 8 || f.password.length > 63), what = [body.ssid || body.ssid5g ? "name" : "", body.password ? "password" : ""].filter(Boolean).join(" and ");
      const go = armButton(m.wf, bad ? "The password needs 8–63 characters" : what ? `Change the WiFi ${what}` : "Change the name or type a new password", `Click again: send to the modem${body.password ? ` (new password: ${body.password})` : ""}`, async () => {
        m.wf.armed = 0; m.msg = { text: "Sending to the modem…" }; redraw();
        try { const j = await api(`/api/olt/acs/devices/${encodeURIComponent(dev.id)}`, body), q = j.data?.status;
          m.msg = { good: true, text: q === "queued-offline" ? "The modem isn't answering TR-069: the change waits until it reports again." : q === "queued-natbound" ? "Queued: it applies at the modem's next report (within ~5 min)." : `Sent. The modem applies it in a few seconds${body.password ? "; the customer's devices need the new password" : ""}.` };
          m.form = null; acs = null; // read the device list again next time
          // TR-069 shows the new name only after the modem reports it: keep it on the card until then, and look again
          m.pending = { ssid: body.ssid, ssid5: body.ssid5g, at: Date.now() };
          for (const t of [20000, 60000, 180000]) setTimeout(() => { if (!m.pending || !m.el.isConnected) return; acs = null; acsIndex().then(redraw); }, t);
        } catch (err) { m.msg = { bad: true, text: `Not changed: ${err.message}` }; }
        redraw(); }, redraw, `${m.key}wifigo`);
      go.disabled = bad || !what; parts.push(go);
      form.append(...parts); return form;
    }

    // ---- Weak signal and the PON board: from the OLTs' cached ONT lists (the modem search's index) ----
    // Signal classes are the ERP's own (ONT management): good from −26 dBm, warning to −28, critical below.
    // Readings come from each OLT's last poll, so every row says how old its reading is.
    const ponKey = (o) => `${o.pid}|${o.pon}`;
    const usable = (o) => o.st === "online" && o.rx != null && o.rx < 0 && o.rx > -40; // 0 and −40 are OLTs saying "no reading"
    const sigLevel = (rx) => (rx < -28 ? "crit" : rx < -26 ? "warn" : "good");
    const old = (o) => !o.seen || Date.now() - new Date(o.seen) > 24 * 3600000;
    function ponGroups() {
      if (onts.groups?.at === onts.at) return onts.groups.list;
      const by = new Map();
      for (const o of onts.rows) { const k = ponKey(o); let g = by.get(k); if (!g) by.set(k, (g = { key: k, olt: o.olt, pon: o.pon, pid: o.pid, all: [], off: 0, crit: 0, warn: 0 })); g.all.push(o);
        const t = o.seen ? new Date(o.seen).getTime() : 0; if (t > (g.fresh || 0)) g.fresh = t;
        if (o.st !== "online") g.off++; else if (usable(o)) { const l = sigLevel(o.rx); if (l === "crit") g.crit++; else if (l === "warn") g.warn++; } }
      const list = [...by.values()]; onts.groups = { at: onts.at, list }; return list;
    }
    function boardHead(title, out) {
      const head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append(title);
      const tools = el("div", "tools"), again = el("button", "btn", ontsLoading ? "Reading…" : "Read the OLTs again"); again.type = "button"; again.disabled = !!ontsLoading;
      again.onclick = () => { refreshOnts().then(() => drawBody()).catch(() => drawBody()); drawBody(); };
      tools.append(onts ? `OLT lists ${when(onts.at)}` : "", again); head.append(e, tools); out.push(head);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px";
      back.onclick = () => { if (view.pon) { view.pon = null; if (view.from) { view.mode = view.from; view.from = null; } } else view.mode = null; drawBody(); };
      out.push(back);
    }
    const needOnts = (out) => { if (onts) return true; out.push(el("p", "note ld", "Reading the OLTs' ONT lists… (about 6 seconds the first time)")); ontIndex().then(() => drawBody()).catch((e) => { out.length = 0; }); return false; };
    function ontItem(o, i, right) {
      const c = customerOf(o.sn, o, null), b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(Math.min(i, 14)));
      const lv = o.st !== "online" ? "off" : usable(o) ? { crit: "bad", warn: "drop", good: "on" }[sigLevel(o.rx)] : "";
      b.append(el("span", `dot ${lv}`), el("span", "t", c?.nama || o.name || o.raw), el("span", "r", right ?? (usable(o) ? dbm(o.rx) : o.st)),
        el("span", "s", [`${o.olt} · ${o.pon}:${o.id}`, c?.desa, c?.username || "no customer linked", o.st !== "online" ? o.st : old(o) ? `old reading (${when(o.seen)})` : when(o.seen)].filter(Boolean).join(" · ")));
      b.onclick = () => { if (c) { view.card = c; remember(c); } else view.modem = o.sn; view.sel = 0; draw(); };
      return b;
    }
    function ponItem(g, i, kind) {
      const b = el("button", "item desa rise"); b.type = "button"; b.style.setProperty("--i", String(Math.min(i, 14)));
      const n = g.all.length, v = kind === "weak" ? g.crit : g.off, m = el("span", "meter"), fill = el("i"); fill.style.width = `${Math.round((v / n) * 100)}%`; m.append(fill);
      b.append(el("span", "t", `${g.olt} · ${g.pon}`), m, el("span", "r", kind === "weak" ? `${g.crit} critical · ${g.warn} warn` : `${g.off} / ${n} offline`),
        el("span", "s", g.fresh ? `newest reading on this port ${when(g.fresh)}` : "no reading time"));
      b.onclick = () => { view.from = view.mode; view.mode = "pon"; view.pon = g.key; drawBody(); };
      return b;
    }
    function signalView() {
      const out = []; boardHead("Weak signal", out); if (!needOnts(out)) return out;
      const lvl = view.sigLevel || "crit", seg = el("div", "seg"); seg.style.margin = "4px 6px";
      for (const [k, l] of [["crit", "Critical (below −28)"], ["warn", "Weak (below −26)"]]) { const b = el("button", null, l); b.type = "button"; b.setAttribute("aria-pressed", String(lvl === k)); b.onclick = () => { view.sigLevel = k; drawBody(); }; seg.append(b); }
      out.push(seg);
      const read = onts.rows.filter(usable), weak = read.filter((o) => (lvl === "crit" ? o.rx < -28 : o.rx < -26)).sort((a, b) => a.rx - b.rx);
      const crit = read.filter((o) => o.rx < -28).length, warn = read.filter((o) => o.rx < -26 && o.rx >= -28).length;
      out.push(el("p", "note", `${crit} critical and ${warn} warning of ${read.length.toLocaleString("id-ID")} online modems with a reading. Several weak on one PON port usually means a dirty connector or a bad splitter on that line.`));
      // clusters: PON ports with several weak modems
      const by = new Map(); for (const o of weak) { const k = ponKey(o); by.set(k, [...(by.get(k) || []), o]); }
      const groups = ponGroups(), clusters = [...by].filter(([, l]) => l.length >= 3).sort((a, b) => b[1].length - a[1].length).slice(0, 12);
      if (clusters.length) { const e = el("div", "eyebrow"); e.append("PON ports with several weak"); out.push(e);
        clusters.forEach(([k, l], i) => { const g = groups.find((x) => x.key === k), b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
          const avg = l.reduce((a, o) => a + o.rx, 0) / l.length;
          b.append(el("span", `dot ${lvl === "crit" ? "bad" : "drop"}`), el("span", "t", `${g?.olt || l[0].olt} · ${l[0].pon}`), el("span", "r", `${l.length} of ${g?.all.length ?? "?"}`), el("span", "s", `worst ${dbm(l[0].rx)} · average ${dbm(avg)}`));
          b.onclick = () => { view.from = "signal"; view.mode = "pon"; view.pon = k; drawBody(); }; out.push(b); }); }
      const e2 = el("div", "eyebrow"); e2.append(`Weakest`, el("b", null, `${weak.length}`)); out.push(e2);
      weak.slice(0, 60).forEach((o, i) => out.push(ontItem(o, i)));
      if (weak.length > 60) out.push(el("p", "note", `and ${weak.length - 60} more`));
      return out;
    }
    function ponBoard() {
      if (view.pon) return ponDetail(view.pon);
      const out = []; boardHead("PON board", out); if (!needOnts(out)) return out;
      const sort = view.ponSort || "off", seg = el("div", "seg"); seg.style.margin = "4px 6px";
      for (const [k, l] of [["off", "Most offline"], ["weak", "Most weak signal"]]) { const b = el("button", null, l); b.type = "button"; b.setAttribute("aria-pressed", String(sort === k)); b.onclick = () => { view.ponSort = k; drawBody(); }; seg.append(b); }
      out.push(seg);
      // 0/0/0 is how some OLTs list modems without a real port (unregistered or removed): not a line, so not ranked
      const all = ponGroups(), noPort = all.filter((g) => /^(0\/)*0$/.test(g.pon)).reduce((a, g) => a + g.all.length, 0);
      const groups = all.filter((g) => g.all.length >= 3 && !/^(0\/)*0$/.test(g.pon)), isBad = (g) => g.off >= 3 && g.off / g.all.length >= 0.25, bad = groups.filter(isBad);
      out.push(el("p", "note", `${groups.length} PON ports on ${new Set(groups.map((g) => g.pid)).size} OLTs; ${bad.length} with a quarter or more offline (3 at least).${noPort ? ` ${noPort} modems listed without a port (0/0/0) aren't ranked.` : ""} Offline counts are from each OLT's last poll: check the reading age.`));
      const list = [...groups].sort(sort === "weak" ? (a, b) => b.crit - a.crit || b.warn - a.warn : (a, b) => isBad(b) - isBad(a) || b.off - a.off || b.off / b.all.length - a.off / a.all.length);
      list.slice(0, 80).forEach((g, i) => out.push(ponItem(g, i, sort)));
      return out;
    }
    function ponDetail(key) {
      const out = []; boardHead("PON port", out); if (!needOnts(out)) return out;
      const g = ponGroups().find((x) => x.key === key); if (!g) { out.push(el("p", "note", "This port isn't in the OLT lists any more.")); return out; }
      const wrap = el("div", "card"), who = el("div", "who"); who.append(el("h3", null, `${g.olt} · PON ${g.pon}`)); wrap.append(who);
      const stats = el("div", "stats"); stats.style.cssText = "margin-top:12px;padding:0";
      for (const [v, l, c] of [[g.all.length, "modems", ""], [g.off, "offline", g.off ? "off" : ""], [g.crit, "critical signal", g.crit ? "bad" : ""]]) { const d = el("div", `stat ${c}`); d.append(el("b", null, String(v)), el("span", null, l)); stats.append(d); }
      wrap.append(stats);
      const share = g.off / g.all.length;
      wrap.append(el("p", `note ${g.off >= 3 && share >= 0.25 ? "late" : g.crit >= 3 ? "warn" : "good"}`, g.off >= 3 && share >= 0.25 ? `${g.off} of ${g.all.length} down together: most likely the line (PON, splitter or ODP).`
        : g.crit >= 3 ? `${g.crit} modems with critical signal on this port: check the connectors and splitter on this line.` : "This port looks normal."));
      // where they are
      const pts = g.all.map((o) => { const c = customerOf(o.sn, o, null); return c && where(c) ? { c, p: where(c), on: o.st === "online" } : null; }).filter(Boolean);
      if (pts.length) { wrap.append(areaMap(pts, `Map of ${pts.length} customers on this port`, { what: `${g.olt} · PON ${g.pon}` }));
        wrap.append(el("p", "note", `On the map: ${pts.length} of ${g.all.length} modems, the ones linked to a customer with a saved location. The rest have no customer match or no location.`)); }
      else wrap.append(el("p", "note", `None of the ${g.all.length} modems on this port is linked to a customer with a saved location, so there's nothing to map.`));
      out.push(wrap);
      if (g.off) out.push(reportBox({ title: `${g.olt} · PON ${g.pon}`, down: g.off, total: g.all.length, age: g.fresh ? `OLT ${lalu(g.fresh)}` : "",
        custs: g.all.filter((o) => o.st !== "online").map((o) => customerOf(o.sn, o, null)).filter(Boolean) }));
      const order = [...g.all].sort((a, b) => (a.st === "online") - (b.st === "online") || (usable(a) ? a.rx : 0) - (usable(b) ? b.rx : 0));
      const e = el("div", "eyebrow"); e.append("Modems, offline and weakest first"); out.push(e);
      order.forEach((o, i) => out.push(ontItem(o, i)));
      return out;
    }
    // ---- Technicians by village: the ERP's own map (HRD → Pemetaan Wilayah Teknisi), kept 6 hours ----
    // A village usually has a field team, an area head (KA …) and a backbone team; the field team comes first.
    // Villages come two ways: a team's own list, and each technician's individual placement ("data individu", e.g.
    // TIM DONOROJO 1 has no team list; its two technicians cover Nglampeng and four more by placement). Both count.
    let techMap = null, techLoading = null;
    function techIndex() {
      if (techMap && Date.now() - techMap.at < 6 * 3600000) return Promise.resolve(techMap);
      return (techLoading ||= (async () => {
        let kept = await idbGet("tech2");
        if (!kept || Date.now() - kept.at > 6 * 3600000) {
          const j = await api("/api/hrd/technician-area-map");
          kept = { at: Date.now(), teams: (j.teams || []).filter((t) => t.jumlahAnggota > 0).map((t) => ({ name: t.namaTim, desa: t.assignedDesa || [],
            members: (t.anggota || []).map((a) => ({ n: a.nama, lead: !!a.isKetua || a.id === t.kepalaTeknisId })) })),
            techs: (j.teknisi || []).map((t) => ({ n: t.nama, team: t.timLabel || t.teams?.[0]?.namaTim || "Tanpa tim", lead: (t.teams || []).some((x) => /ketua|kepala/i.test(x.peran || "")),
              desa: (t.desaList || []).map((x) => x.label || x.desa) })) };
          idbPut("tech2", kept);
        }
        // village → its teams, each with the members who cover it
        const by = new Map(), add = (desa, team, member) => { const k = vkey(desa); let m = by.get(k); if (!m) by.set(k, (m = new Map()));
          let t = m.get(team); if (!t) m.set(team, (t = { name: team, members: [] })); if (member && !t.members.some((x) => x.n === member.n)) t.members.push(member); };
        for (const t of kept.teams) for (const d of t.desa) { add(d, t.name); for (const mb of t.members) add(d, t.name, mb); }
        for (const tc of kept.techs || []) for (const d of tc.desa) add(d, tc.team, { n: tc.n, lead: tc.lead });
        for (const [k, m] of by) by.set(k, [...m.values()]);
        const teams = new Map(); for (const l of by.values()) for (const t of l) teams.set(t.name, t);
        return (techMap = { at: kept.at, by, teams: [...teams.values()] });
      })().finally(() => { techLoading = null; }));
    }
    const teamKind = (n) => (/^KA\b/i.test(n) ? "area" : /BACKBONE/i.test(n) ? "backbone" : /\b(NOC|ADMIN|KANTOR|CS|GUDANG)\b/i.test(n) ? "office" : "field");
    const vkey = (d) => fold(d).replace(/ /g, ""); // "Jetiskidul" and "Jetis Kidul" are one village
    const byKind = (l) => { const order = { field: 0, area: 1, backbone: 2, office: 3 }; return [...l].sort((a, b) => order[teamKind(a.name)] - order[teamKind(b.name)]); };
    const teamsFor = (desa) => byKind(techMap?.by.get(vkey(desa)) || []);
    // Areas split by hand, in the Dock only (the ERP's map stays as it is): Kec. Nawangan's field work goes to two pairs,
    // north and south. Who they are is kept as a hash of each name (the script is public), matched to the ERP's own
    // technician list by a whole name or any run of words in it ("umam" finds "M Khoirul Umam"). The area head and the
    // backbone team still come from the ERP.
    const nameHash = (s) => { let h = 0x811c9dc5; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
    const SPLITS = [
      { kec: "nawangan", team: "Tim Nawangan Utara", desa: ["pakisbaru", "penggung", "ngromo", "jetislor", "tokawi"], who: ["f3adbeb9", "86dd3a2d"] },
      { kec: "nawangan", team: "Tim Nawangan Selatan", desa: ["nawangan", "gondang", "mujing", "sempu"], who: ["f05d0c35", "c2116853"] },
    ];
    const nameRuns = (n) => { const w = fold(n).split(" ").filter(Boolean), out = []; for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) out.push(nameHash(w.slice(i, j).join(" "))); return out; };
    function splitTeams(r) {
      const k = vkey(r.desa || ""), kec = fold(r.kecamatanErp || r.district || "");
      const sp = SPLITS.find((x) => x.desa.includes(k) && (!kec || kec.includes(x.kec))); if (!sp || !techMap) return null;
      const people = new Map(); for (const t of techMap.teams) for (const m of t.members) if (!people.has(m.n)) people.set(m.n, m);
      const members = []; // in the order given; the first matching name wins for each
      for (const h of sp.who) { const m = [...people.values()].find((p) => !members.includes(p) && nameRuns(p.n).includes(h)); if (m) members.push({ n: m.n, lead: false }); }
      const rest = teamsFor(r.desa).filter((t) => teamKind(t.name) !== "field");
      return [{ name: sp.team, members, split: true }, ...rest];
    }
    // the village on file, else the village most of the nearest customers are in, else the area head for the district
    function guessTeams(r) {
      const split = r.desa ? splitTeams(r) : null; if (split) return { teams: split, how: "" };
      if (r.desa && teamsFor(r.desa).length) return { teams: teamsFor(r.desa), how: "" };
      const lead = r.desa ? `No team covers ${titleCase(r.desa)}` : "No village on file";
      const near = where(r) && customers ? (nearby(r, 1500)?.list || []).slice(0, 25) : [];
      const votes = new Map(); for (const x of near) if (x.r.desa && teamsFor(x.r.desa).length) { const d = titleCase(x.r.desa.trim()); votes.set(d, (votes.get(d) || 0) + 1); }
      const best = [...votes].sort((a, b) => b[1] - a[1])[0];
      if (best) return { teams: teamsFor(best[0]), how: `${lead}: going by the nearest customers, ${best[1]} of ${near.length} of them in ${best[0]}.`, desa: best[0] };
      const dist = r.kecamatanErp || r.district || "", w = fold(dist).split(" ")[0];
      const ka = w ? (techMap?.teams || []).filter((t) => teamKind(t.name) === "area" && fold(t.name).split(" ").includes(w)) : [];
      if (ka.length) return { teams: ka, how: `${lead} and no location: the area head for ${titleCase(dist)}.`, desa: "" };
      // last: the customers on the same router, when most of them are in one village
      if (r.router && customers) {
        const same = customers.filter((c) => c.router === r.router && c.desa && teamsFor(c.desa).length), v = new Map();
        for (const c of same) { const d = titleCase(c.desa.trim()); v.set(d, (v.get(d) || 0) + 1); }
        const top = [...v].sort((a, b) => b[1] - a[1])[0];
        if (top && top[1] >= 10 && top[1] / same.length >= 0.4) return { teams: teamsFor(top[0]), how: `${lead}, no location or district: going by ${r.router}, where ${Math.round((top[1] / same.length) * 100)}% of customers are in ${top[0]}. A guess: check the address.`, desa: top[0] };
      }
      return { teams: [], how: "" };
    }
    // a router's crew: the field teams and the KA covering most of its customers' villages (each at least a quarter of them)
    const crews = new Map();
    function crewOf(router) {
      if (!techMap || !customers || !router) return null;
      const memo = crews.get(router); if (memo && memo.at === techMap.at && memo.rows === customers) return memo.crew;
      const n = new Map(); let total = 0;
      for (const c of customers) { if (c.router !== router || c.isInactive || !c.desa) continue;
        const l = teamsFor(c.desa); if (l.length) total++;
        for (const t of l) { if (t.name === "Tanpa tim") continue; // individually placed: no team to name
          const e = n.get(t.name) || { t: { name: t.name, members: [] }, k: 0 }; e.k++; n.set(t.name, e);
          for (const m of t.members) if (!e.t.members.some((x) => x.n === m.n)) e.t.members.push(m); } }
      const top = (kind) => [...n.values()].filter((e) => teamKind(e.t.name) === kind && e.k >= total / 4).sort((a, b) => b.k - a.k).map((e) => e.t);
      const crew = total ? { field: top("field"), ka: top("area") } : null;
      crews.set(router, { at: techMap.at, rows: customers, crew }); return crew;
    }
    // "Tim Bandar 1 (Hendri), Tim Bandar 2 (Suparlin) · KA Nur Suhudi"
    function crewLine(crew) {
      if (!crew) return "";
      const f = crew.field.slice(0, 2).map((t) => titleCase(t.name)).join(", ") + (crew.field.length > 2 ? ` +${crew.field.length - 2}` : "");
      const ka = [...new Set(crew.ka.map((t) => `KA ${t.members.map((m) => titleCase(m.n)).join(" / ") || titleCase(t.name.replace(/^KA\s+/i, ""))}`))].slice(0, 2).join(", ");
      return [f, ka].filter(Boolean).join(" · ");
    }
    const titleCase = (x) => String(x).toLowerCase().replace(/(^|[\s(])[^\s(]/g, (c) => c.toUpperCase()); // "Tim Bandar 1 (Hendri)"
    function techBox(r) {
      const box = el("div", "techs rise"); box.style.setProperty("--i", "2");
      const near = el("div", "nearest"); nearestTech(r, near);
      const fill = () => {
        const head = el("div", "eyebrow"); head.style.margin = "0 0 6px"; head.append("Technicians", el("b", null, r.desa ? ` · ${titleCase(r.desa)}` : ""));
        const { teams, how } = guessTeams(r);
        if (!teams.length) return box.replaceChildren(head, el("p", "note warn", r.desa ? `No team covers ${titleCase(r.desa)} yet, and nothing nearby to go by (HRD → Pemetaan Wilayah Teknisi).` : "No village or location on file, so no team can be matched."));
        const rows = teams.map((t) => { const row = el("div", "team"), kind = teamKind(t.name);
          const names = t.members.map((m) => (m.lead ? `${titleCase(m.n)} (lead)` : titleCase(m.n))).join(", ");
          row.append(el("span", `tag k-${kind}`, /* not "field": that is the input style */ { field: "Field", area: "Area head", backbone: "Backbone", office: "Office" }[kind]), el("b", null, t.name === "Tanpa tim" ? "Placed individually (no team)" : t.name), el("span", "sub", names || "no members"));
          return row; });
        box.replaceChildren(head, ...(how ? [el("p", "note warn", how)] : []), ...rows, near);
      };
      if (techMap) fill(); else { box.append(el("p", "note ld", "Finding this area's technicians…")); techIndex().then(fill).catch((e) => box.replaceChildren(el("p", "note late", `Technician map not read: ${e.message}`))); }
      return box;
    }

    // ---- Outage report: the text for the technicians' group, and a notice and phone list for the customers ----
    const wib = (t = Date.now()) => new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const lalu = (t) => { const m = Math.floor((Date.now() - new Date(t)) / 60000); return m < 1 ? "baru saja" : m < 120 ? `${m} menit lalu` : m < 2880 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };
    const phone62 = (p) => { let d = String(p ?? "").replace(/\D/g, ""); if (d.startsWith("0")) d = "62" + d.slice(1); return d.length >= 10 ? d : ""; };
    // ---- Outage → cause → dispatch ----
    // The customers down on a router, grouped by the PON port their modem is on, each port with what the OLT says (LOS =
    // a cut or bent fibre, dying gasp = no power), how much of the port is down, the FAT/ODP most likely at fault (from
    // Planning's asset list) and a verdict; then an SPK for the area's team in two presses (the same record as
    // Planning's manual form, Bukan proyek, saved with your own sign-in) and a ready message for the team.
    const DISPATCH_TYPES = ["Maintenance Jaringan Umum", "Perbaikan Kabel Backbone", "Survey Lokasi", "Lain-lain"];
    let fsTeams = null;
    function causeOf(g, portSize) {
      const n = g.custs.length, { los = 0, pwr = 0 } = g.n, share = portSize ? n / portSize : 0;
      if (!g.o) return { v: "Modem not found on any OLT", hint: "These customers' modems aren't in the OLT lists (Data health shows how old they are).", dispatch: false };
      if (pwr >= 2 && pwr >= n * 0.6) return { v: "Power cut", hint: `${pwr} modems sent a dying gasp: the electricity is off there. It usually comes back by itself.`, dispatch: false };
      if (los >= 3 && share >= 0.5) return { v: "Fibre cut on this port's line", hint: `${los} LOS, ${Math.round(share * 100)}% of the port down together: the cable before the FAT (feeder or distribution).`, dispatch: true, short: "putus jalur" };
      if (los >= 2) return { v: "Fibre problem near one FAT", hint: `${los} LOS on part of the port: a FAT, a splitter or the cable just before it.`, dispatch: true, short: "LOS di FAT" };
      if (los === 1 && n <= 2) return { v: "One drop cable", hint: "A single LOS: that customer's own cable or connector.", dispatch: false, short: "drop cable" };
      if (n >= 5 && share >= 0.3) return { v: "Many down, cause unknown", hint: `${Math.round(share * 100)}% of the port down without LOS or dying gasp: check the port, the ODC or the router.`, dispatch: true, short: "banyak offline" };
      return { v: "Scattered", hint: `${n} of ${portSize || "?"} on the port: most likely their own modems switched off, not the network.`, dispatch: false, short: "offline" };
    }
    function causeBox(off, ro) {
      const box = el("div", "near cause"), st = { open: null, team: "", type: DISPATCH_TYPES[0], title: "", armed: false, busy: false, done: {}, msg: "" };
      if (!onts) ontIndex().then(() => draw()).catch(() => {});
      if (!techMap) techIndex().then(() => draw()).catch(() => {});
      let groups = [];
      const group = () => { // again once the OLT lists are in
        const m = new Map();
        for (const c of off) { const o = modemOf(c).ont, key = o ? `${o.olt} · PON ${o.pon}` : "", g = m.get(key) || { key, o, custs: [], n: {} };
          const k = health(c, false); g.n[k] = (g.n[k] || 0) + 1; g.custs.push(c); m.set(key, g); }
        groups = [...m.values()].sort((a, b) => !a.key - !b.key || (b.n.los || 0) - (a.n.los || 0) || b.custs.length - a.custs.length);
      };
      const titleOf = (g, c) => `GANGGUAN ${ro} · ${g.key || "tanpa data OLT"} · ${c.short || "cek"}${g.fault ? ` · cek ${g.fault.code}` : ""}`.toUpperCase();
      const msgOf = (g, c, team) => {
        const vil = [...new Set(g.custs.map((x) => x.desa && titleCase(x.desa.trim())).filter(Boolean))].slice(0, 5);
        const at = g.fault?.p || g.mid;
        return [`*SPK GANGGUAN* · ${ro}`, `${g.custs.length} pelanggan mati di ${g.key || "router ini"}${g.n.los ? ` (${g.n.los} LOS` : ""}${g.n.pwr ? `${g.n.los ? ", " : " ("}${g.n.pwr} mati listrik` : ""}${g.n.los || g.n.pwr ? ")" : ""}`,
          `Dugaan: ${c.v.toLowerCase()}`, g.fault ? `Cek: ${g.fault.code} (rata-rata ${g.fault.avg} m dari yang mati)` : "", vil.length ? `Desa: ${vil.join(", ")}` : "",
          at ? `Lokasi: https://www.google.com/maps?q=${at.lat.toFixed(6)},${at.lng.toFixed(6)}` : "", team ? `Tim: ${team}` : "", `Dikirim ${wib()} WIB`].filter(Boolean).join("\n");
      };
      async function teamList() {
        if (fsTeams) return fsTeams;
        const db = fsDb(); if (!db) throw new Error("open Planning or Approvals once, so the Dock can reach the ERP's database");
        return (fsTeams = (await fsList(db, "technicianTeams")).sort((a, b) => String(a.namaTim || "").localeCompare(String(b.namaTim || ""), "id")));
      }
      async function create(g, c) {
        const db = fsDb(), t = fsTeams?.find((x) => x.id === st.team); if (!db || !t) return;
        st.busy = true; st.msg = ""; draw();
        const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[n % 62]).join("");
        try {
          await fsCall(`${db}/documents:commit`, { writes: [{ update: { name: `${db}/documents/workOrders/${id}`, fields: {
            name: S(st.title.trim()), status: S("Baru"), workOrderType: S(st.type), scheduledDate: { timestampValue: new Date().toISOString() },
            assignedTeamId: S(t.id), assignmentType: S("team"), assignedEmployeeIds: { arrayValue: {} }, assignedEmployeeNames: { arrayValue: {} },
            tasks: { arrayValue: {} }, installationTasks: { arrayValue: {} }, progress: { mapValue: { fields: { total: I(1), completed: I(0) } } },
            target: { mapValue: { fields: { type: S("manual") } } }, projectId: { nullValue: null }, bukanProyek: B(true),
            ...((t.anggotaIds || []).length ? {} : { teamEmptyAtCreate: B(true) }) } },
            updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }, { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }], currentDocument: { exists: false } }] });
          st.done[g.key] = { id, team: t.namaTim };
          shiftNote("koordinasi", `SPK "${st.title.trim()}" untuk ${t.namaTim}`, g.key); incidentNote(`SPK made for ${t.namaTim}: ${st.title.trim()}`);
          realFetch("/api/spk/mirror", { method: "POST", headers: { authorization: await fsToken() } }).catch(() => {}); // into Daftar SPK straight away
        } catch (err) { st.msg = `Not made: ${err.message}`; }
        st.busy = false; st.armed = false; draw();
      }
      function draw() {
        if (!groups.length || groups.n !== !!onts) { const keep = new Map(groups.map((g) => [g.key, g.fault])); group(); groups.n = !!onts; groups.forEach((g) => { if (keep.has(g.key)) g.fault = keep.get(g.key); }); }
        const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Cause & dispatch", el("b", null, `${off.length} down`)); const out = [e];
        if (!onts) out.push(el("p", "note ld", "Reading the OLTs' modem lists to see why they're down…"));
        for (const g of groups.slice(0, 6)) {
          const port = g.o ? onts.rows.filter((x) => x.pid === g.o.pid && x.pon === g.o.pon) : [];
          const pts = g.custs.map((c) => ({ p: where(c) })).filter((z) => z.p);
          g.fault = g.fault === undefined ? suspect(pts) : g.fault;
          g.mid = pts.length ? { lat: pts.reduce((a, z) => a + z.p.lat, 0) / pts.length, lng: pts.reduce((a, z) => a + z.p.lng, 0) / pts.length } : null;
          const c = causeOf(g, port.length), row = el("div", "cz");
          const counts = ["los", "pwr", "off"].filter((k) => g.n[k]).map((k) => `${g.n[k]} ${KIND[k][0].toLowerCase()}`).join(" · ");
          row.append(el("div", "cv", c.v), el("div", "cs", [g.key || "No OLT data", `${g.custs.length}${port.length ? ` of ${port.length} on the port` : ""} down`, counts].filter(Boolean).join(" · ")), el("p", "note", c.hint));
          if (g.fault) { const f = el("p", "cf"); f.append(`Cek ${g.fault.code}`, el("span", null, ` · ${g.fault.avg} m on average from the dead ones · `));
            const a = el("a", null, "map ↗"); a.href = `https://www.google.com/maps?q=${g.fault.p.lat},${g.fault.p.lng}`; a.target = "_blank"; a.rel = "noreferrer"; f.append(a); row.append(f); }
          const done = st.done[g.key], acts = el("div", "actions");
          const btn = (label, fn, cls = "btn") => { const b = el("button", cls, label); b.type = "button"; b.onclick = () => fn(b); acts.append(b); return b; };
          if (done) {
            row.append(el("p", "note good", `SPK made for ${done.team}. It's in Daftar SPK; the team hears about it from you:`));
            const m = msgOf(g, c, done.team), pre = el("div", "pw msg"); pre.textContent = m; row.append(pre);
            const wa = el("a", "btn primary", "WhatsApp ↗"); wa.href = `https://wa.me/?text=${encodeURIComponent(m)}`; wa.target = "_blank"; wa.rel = "noreferrer noopener"; acts.append(wa);
            btn("Copy message", (b) => copy(m, b)); const o = el("a", "btn", "Daftar SPK"); o.href = "/work-orders"; acts.append(o);
          } else if (st.open === g.key) {
            const form = el("div", "dform");
            const sel = el("select"); sel.setAttribute("aria-label", "Team");
            const sug = [...new Set(g.custs.flatMap((x) => (x.desa ? teamsFor(x.desa) : [])).filter((t) => teamKind(t.name) === "field").map((t) => t.name))];
            const fill = () => { sel.replaceChildren(new Option(fsTeams ? "Choose a team…" : "Loading teams…", ""));
              const og = (label, list) => { if (!list.length) return; const o = document.createElement("optgroup"); o.label = label; list.forEach((t) => o.append(new Option(t.namaTim || t.id, t.id, false, t.id === st.team))); sel.append(o); };
              const near = (fsTeams || []).filter((t) => sug.some((n) => fold(n) === fold(t.namaTim))); og("Covers these villages", near); og("All teams", (fsTeams || []).filter((t) => !near.includes(t)));
              if (!st.team && near.length) st.team = near[0].id; sel.value = st.team; };
            fill(); if (!fsTeams) teamList().then(() => draw()).catch((err) => { st.msg = `Teams didn't load: ${err.message}`; draw(); });
            sel.onchange = () => { st.team = sel.value; st.armed = false; draw(); };
            const ty = el("select"); ty.setAttribute("aria-label", "Job type"); DISPATCH_TYPES.forEach((t) => ty.append(new Option(t, t, false, t === st.type))); ty.onchange = () => { st.type = ty.value; st.armed = false; };
            const ti = el("input"); ti.value = st.title || titleOf(g, c); st.title = ti.value; ti.setAttribute("aria-label", "SPK title"); ti.oninput = () => { st.title = ti.value; st.armed = false; };
            form.append(el("label", null, "Team"), sel, el("label", null, "Type"), ty, el("label", null, "Title"), ti); row.append(form);
            const team = fsTeams?.find((x) => x.id === st.team);
            if (team && !(team.anggotaIds || []).length) row.append(el("p", "note warn", `${team.namaTim} has no members on file: the SPK won't reach anyone's dashboard.`));
            const ok = !!(team && st.title.trim()) && !st.busy;
            const go = btn(st.busy ? "Making the SPK…" : !team ? "Choose a team" : st.armed ? `Press again: SPK for ${team.namaTim}, today, Bukan proyek` : "Make SPK", () => {
              if (!st.armed) { st.armed = true; draw(); setTimeout(() => { if (st.armed) { st.armed = false; draw(); } }, 6000); return; }
              create(g, c); }, `btn primary${st.armed ? " arm" : ""}`);
            go.disabled = !ok; btn("Cancel", () => { st.open = null; st.armed = false; draw(); });
            if (st.msg) row.append(el("p", "note warn", st.msg));
          } else {
            btn("Make SPK", () => { st.open = g.key; st.title = ""; st.team = ""; st.armed = false; st.msg = ""; draw(); }, c.dispatch ? "btn primary" : "btn"); // highlighted for a real cluster
            btn("Copy for the team", (b) => copy(msgOf(g, c, ""), b));
          }
          row.append(acts); out.push(row);
        }
        const rest = groups.slice(6), none = rest.find((g) => !g.key);
        if (rest.length) out.push(el("p", "note", [rest.filter((g) => g.key).length ? `${rest.filter((g) => g.key).length} more ports with a few down each` : "", none ? `${none.custs.length} whose modem isn't in the OLT lists` : ""].filter(Boolean).join(" · ")));
        box.replaceChildren(...out);
      }
      draw(); return box;
    }

    // ---- Down? The evidence for one customer ----
    // When the line went down (the Dock's drop log and the modem's last TR-069 report), who else is down with them (the
    // modems on the same PON port, the neighbours within 300 m, the router), the modem's signal and the session's IP/MAC,
    // open complaints and arrears in one line; then a verdict, and a summary to paste into a ticket or a chat.
    const hist = new Map();
    function forensicBox(r) {
      const box = el("div", "near hist rise"); box.style.setProperty("--i", "2");
      if (!onts) ontIndex().then(() => box.isConnected && draw(box.d)).catch(() => {});
      if (!acs) acsIndex().then(() => box.isConnected && draw(box.d)).catch(() => {});
      function draw(d) {
        box.d = d;
        const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Down?"); const out = [e];
        const { facts, v, text } = forensicRead(r, d);
        out.push(el("p", `verdict ${v[0]}`, v[1]));
        const dl = el("dl", "facts"); for (const [k, x] of facts) dl.append(el("dt", null, k), el("dd", null, x)); out.push(dl);
        if (!d) out.push(el("p", "note ld", "Reading the drop log, complaints and bill…"));
        else {
          const acts = el("div", "actions"), c = el("button", "btn", "Copy summary"); c.type = "button"; c.onclick = () => copy(text, c); acts.append(c);
          const now = el("button", "btn", "Check now"); now.type = "button"; now.onclick = async () => { now.disabled = true; now.textContent = "Reading the sessions…"; live = null; await liveSessions().catch(() => {}); hist.delete(r.username); start(); }; acts.append(now);
          const tk = el("button", "btn", "Open ticket"); tk.type = "button"; tk.title = "The ERP's Buat Tiket form, with this summary as the description"; tk.onclick = () => openTicket(r, text); acts.append(tk);
          out.push(acts);
          if (!d.dl) out.push(el("p", "note", "The drop log starts with the next reading (every 15 minutes while an ERP tab is open), so times show from then on."));
        }
        box.replaceChildren(...out);
      }
      function start() {
        const kept = hist.get(r.username);
        if (kept && Date.now() - kept.at < 2 * 60000) return draw(kept.d);
        draw(null); forensicLoad(r).then((d) => { hist.set(r.username, { at: Date.now(), d }); if (box.isConnected) draw(d); }).catch(() => box.replaceChildren(el("p", "note", "The ERP didn't answer.")));
      }
      start(); return box;
    }

    async function forensicLoad(r) {
      const [tix, due, dl, tl, path] = await Promise.all([
        r.customerDocId ? api(`/api/pg-read/tickets?where=customerId%3A${encodeURIComponent(r.customerDocId)}&limit=10&orderBy=createdAt%3Adesc&fields=issue,status,ticketId,createdAt`).catch(() => null) : null,
        api(`/api/customers/status-tagihan?username=${encodeURIComponent(r.username)}`).catch(() => null), dropsOf(),
        r.isolir ? api(`/api/admin/billing/customer-timeline?${r.customerDocId ? `customerId=${encodeURIComponent(r.customerDocId)}` : `username=${encodeURIComponent(r.username)}`}`).catch(() => null) : null,
        pathFor(r).catch(() => null)]);
      return { path, tix: (tix?.data || []).filter((t) => t.status !== "Terselesaikan"), due, dl, isoAt: (tl?.events || []).filter((e) => /isolir/i.test(e.type)).map((e) => Date.parse(e.at)).sort((x, y) => y - x)[0] || null };
    }
    // what the evidence says: the facts, the verdict and a summary to paste (the card's "Down?" box, and WhatsApp's Check)
    function forensicRead(r, d) {
      const fmt = (t) => new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      const dur = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.round(m / 1440)} days`; };
      const u = lower(r.username);
      const { ont: o, dev } = modemOf(r), rec = d?.dl?.u[u], gone = d?.dl?.off[u], sess = live && Date.now() - live.at < 5 * 60000 ? live.by.get(u) : null;
      const online = sess ? true : rec && d.dl.at && !gone && rec.last === d.dl.at ? true : !!r.online;
      // who else: the PON port, the neighbours, the router
      const port = o && onts ? onts.rows.filter((x) => x.pid === o.pid && x.pon === o.pon) : [];
      const portOff = port.filter((x) => !/online|working/i.test(x.st || "")).length;
      const nb = (nearby(r, 300)?.list || []).filter((x) => !x.r.isolir), nbOff = nb.filter((x) => !(live?.by.has(lower(x.r.username)) ?? x.r.online)).length;
      const rad = radar?.list.find((x) => fold(x.name) === fold(r.router || "")), radBad = rad && (rad.level === "down" || rad.level === "drop");
      const day = Date.now() - 86400000, recon = (rec?.s || []).filter((t) => t > day).length, recon7 = (rec?.s || []).length;
      const rx = o?.rx, rxBad = rx != null && rx < -28, rxWeak = rx != null && rx < -26;
      // when
      const facts = [];
      if (r.isolir) facts.push(["State", `Isolir${d?.isoAt ? ` since ${fmt(d.isoAt)}` : ""}`]);
      else if (online) { const st = sess?.start || rec?.s.at(-1); facts.push(["State", st ? `Online since ${fmt(st)} (${dur(Date.now() - st)})` : "Online"]); }
      else {
        const tr = dev?.inform ? Date.parse(dev.inform) : 0;
        const when = gone ? (tr && tr >= gone.from - 60000 && tr <= gone.seen ? `Down since about ${fmt(tr)} (the modem's last report)` : `Down between ${fmt(gone.from)} and ${fmt(gone.seen)}`)
          : tr ? `Down since about ${fmt(tr)} (the modem's last report)` : d?.dl?.first ? `Down since before ${fmt(d.dl.first)}, when the Dock started its drop log` : "Down (the drop log starts with the next reading)";
        facts.push(["State", when]);
      }
      if (recon7 > 1) facts.push(["Reconnects", `${recon} in 24 h, ${recon7 - 1} in 7 days${recon >= 4 ? " · unstable" : ""} · ${(rec.s.slice(-6).reverse().map((t) => fmt(t))).join(", ")}`]);
      if (o) facts.push(["Modem", `${o.olt} · PON ${o.pon} · ${o.st || "?"}${rx != null ? ` · ${rx} dBm${rxBad ? " (critical)" : rxWeak ? " (weak)" : ""}` : ""}${o.seen ? ` · read ${fmt(Date.parse(o.seen))}` : ""}`]);
      if (dev) facts.push(["TR-069", `last report ${fmt(Date.parse(dev.inform))}`]);
      if (port.length) facts.push(["Same port", `${portOff} of ${port.length} modems offline`]);
      if (nb.length) facts.push(["Within 300 m", `${nbOff} of ${nb.length} customers offline`]);
      if (rad) facts.push(["Router", `${rad.name}: ${radBad ? `${rad.level === "down" ? "down" : "dropping"} since ${hhmm(rad.since)}` : "at its usual level"}`]);
      const ss = sess || rec; if (ss && (ss.addr || ss.ip)) facts.push(["Session", [ss.addr || ss.ip, ss.mac, ss.nas || sess?.ip].filter(Boolean).join(" · ")]);
      const pk = d?.path?.peaks?.[0];
      if (d?.path?.hops.length) facts.push(["Way up", `${d.path.v[1].split(": ")[0]}${pk ? `; ${pk.say}` : ""}`]);
      if (d?.tix.length) facts.push(["Complaints", `${d.tix.length} open · ${d.tix[0].ticketId || ""} ${d.tix[0].issue || ""}`.trim()]);
      if (d?.due?.ok && d.due.jumlahTagihan) facts.push(["Arrears", `${d.due.jumlahTagihan} overdue · Rp ${Number(d.due.totalTunggakan || 0).toLocaleString("id-ID")}`]);
      // the verdict
      const v = r.isolir ? ["iso", "Isolir: cut off for the bill, not a network fault."]
        : !online && d?.path?.v[0] === "net" ? ["net", d.path.v[1]]
        : radBad ? ["net", `Router ${rad.name} is ${rad.level === "down" ? "down" : "dropping"}: area-wide, not just this customer.`]
        : !online && port.length >= 4 && portOff >= 3 && portOff / port.length >= 0.5 ? ["net", "The whole PON port is down: a line fault before the FAT (see Outage radar → Cause & dispatch)."]
        : !online && nb.length >= 3 && nbOff / nb.length >= 0.5 ? ["net", "Neighbours are down too: the FAT or the line in this area."]
        : !online && rxBad ? ["cut", "Only this customer, and the signal was critical: their drop cable or connector."]
        : !online ? ["off", `Only this customer${rx != null ? `, signal was fine (${rx} dBm)` : ""}: the modem's power or the modem itself. Ask if it's on.`]
        : recon >= 4 ? ["warn", `Online but unstable: ${recon} reconnects in 24 h. ${rxWeak ? "Weak signal: clean or redo the connector." : "Power or the modem."}`]
        : ["ok", `Online and steady${rxWeak ? `, but the signal is weak (${rx} dBm)` : ""}: if they complain, it's inside the house (WiFi, devices) or the plan's speed.`];
      const text = [`*CEK PELANGGAN* · ${r.nama || r.username} (${r.username})`, ...facts.map(([k, x]) => `${k}: ${x}`), `Dugaan: ${v[1]}`, `Dicek ${wib()} WIB`].join("\n");
      return { facts, v, text, online };
    }

    // the outage report for the technicians, the notice for customers and their numbers (the radar's report box, and
    // WhatsApp's outage list)
    // ---- Traffic: how much a customer uses, now and over time ----
    // RADIUS counts each session's bytes and reports them every 5 minutes. Now: the bytes between two reports (the ERP's
    // usage total checked every 30 s while the card is open: a change is one 5-minute report; or two session readings
    // this tab took), against the plan's speed. A line used near its plan's speed is slow because it's full, not broken.
    const usageSeen = new Map(); // username → { tot: [in, out], rate, at }
    const planMbps = (p) => { const m = /(\d+(?:[.,]\d+)?)\s*_?\s*MBPS/i.exec(String(p || "")); return m ? Number(m[1].replace(",", ".")) : 0; };
    const bytes = (n) => { n = Number(n) || 0; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`.replace(".", ","); };
    const bits = (bps) => (bps >= 1e6 ? `${(bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1).replace(".", ",")} Mbit/s` : `${Math.round(bps / 1000)} kbit/s`);
    async function trafficRead(r, refresh) {
      const u = lower(r.username), now = Date.now();
      if (refresh || !live || now - live.at > 5 * 60000) { live = null; await liveSessions().catch(() => {}); }
      const j = await api(`/api/admin/ldn-radius/panel?view=usage&username=${encodeURIComponent(r.username)}`).catch(() => null), use = j?.usage?.ok ? j.usage : null;
      const seen = usageSeen.get(u);
      if (use) {
        const tot = [Number(use.in) || 0, Number(use.out) || 0];
        if (seen && (tot[0] !== seen.tot[0] || tot[1] !== seen.tot[1]) && tot[1] >= seen.tot[1]) // one 5-minute report came in since the last look
          usageSeen.set(u, { tot, at: now, rate: { down: ((tot[1] - seen.tot[1]) * 8) / 300, up: ((tot[0] - seen.tot[0]) * 8) / 300, to: now, how: "report" }, since: seen.since });
        else if (!seen) usageSeen.set(u, { tot, at: now, since: now });
      }
      const s = live?.by.get(u), lr = liveRates.get(u), us = usageSeen.get(u)?.rate;
      const rate = us && now - us.to < 10 * 60000 ? us : lr && now - lr.to < 20 * 60000 ? { ...lr, how: "sessions" } : null;
      return { use, sess: s ? { dl: s.dl, ul: s.ul, start: s.start, upd: s.upd, up: s.up } : null, rate, plan: planMbps(r.paket), watching: usageSeen.get(u)?.since || now };
    }
    function trafficSay(t, r) {
      const lines = [], plan = t.plan, pct = t.rate && plan ? t.rate.down / (plan * 1e6) : null;
      const verdict = !t.sess ? (r.isolir ? "Isolir: no session, so no traffic." : "Not online: no session to measure.")
        : !t.rate ? null
        : pct != null && pct >= 0.85 ? `Using ${Math.round(pct * 100)}% of the ${plan} Mbps plan: slow because the line is full (streaming, downloads, many devices), not a fault.`
        : pct != null && pct >= 0.5 ? `Busy: ${Math.round(pct * 100)}% of the ${plan} Mbps plan in use.`
        : t.rate.down < 50000 ? "Online but hardly any traffic: if they say it's down, their WiFi or devices may not be reaching the modem."
        : `Light use${plan ? `: ${Math.round(pct * 100)}% of the ${plan} Mbps plan` : ""}.`;
      if (t.rate) lines.push(["Now", `↓ ${bits(t.rate.down)} · ↑ ${bits(t.rate.up)}${t.rate.how === "report" ? ` · the 5 minutes to ${hhmm(t.rate.to)}` : ` · ${hhmm(t.rate.from)}–${hhmm(t.rate.to)}`}`]);
      if (t.sess) lines.push(["This session", `↓ ${bytes(t.sess.dl)} · ↑ ${bytes(t.sess.ul)} · online ${t.sess.up >= 86400 ? `${Math.floor(t.sess.up / 86400)} d ${Math.floor((t.sess.up % 86400) / 3600)} h` : t.sess.up >= 3600 ? `${Math.floor(t.sess.up / 3600)} h ${Math.floor((t.sess.up % 3600) / 60)} min` : `${Math.floor(t.sess.up / 60)} min`}${t.sess.up > 600 ? ` · average ↓ ${bits((t.sess.dl * 8) / t.sess.up)}` : ""}`]);
      if (t.use) lines.push([`Since ${t.use.firstSeen && !isNaN(Date.parse(t.use.firstSeen)) ? new Date(t.use.firstSeen).toLocaleDateString("id-ID", { month: "short", year: "numeric" }) : "the start"}`, `↓ ${bytes(t.use.out)} · ↑ ${bytes(t.use.in)} · ${t.use.sessions} session${t.use.sessions === 1 ? "" : "s"}`]);
      return { verdict, lines, pct, waiting: !!t.sess && !t.rate };
    }
    function trafficBox(r) {
      const box = el("div", "near hist traffic rise"); box.style.setProperty("--i", "2");
      const head = () => { const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Traffic"); return e; };
      let timer = null, polls = 0;
      const show = (t) => {
        const say = trafficSay(t, r), parts = [head()];
        if (say.verdict) parts.push(el("p", `verdict ${say.pct >= 0.85 ? "warn" : !t.sess ? "off" : "ok"}`, say.verdict));
        if (t.rate && t.plan) { const bar = el("div", "tbar"), fill = el("span"); fill.style.width = `${Math.min(100, Math.round((t.rate.down / (t.plan * 1e6)) * 100))}%`; if (say.pct >= 0.85) bar.classList.add("full");
          bar.title = `${bits(t.rate.down)} of ${t.plan} Mbps`; bar.append(fill); parts.push(bar); }
        const dl = el("dl", "facts"); for (const [k, v] of say.lines) dl.append(el("dt", null, k), el("dd", null, v)); parts.push(dl);
        if (say.waiting) parts.push(el("p", "note ld", `Watching for the next 5-minute report (since ${hhmm(t.watching)}): the rate shows when it comes in.`));
        box.replaceChildren(...parts);
      };
      const poll = async (refresh) => {
        if (!box.isConnected && polls) return clearInterval(timer);
        polls++; try { show(await trafficRead(r, refresh)); } catch (e) { box.replaceChildren(head(), el("p", "note late", e.message)); }
        if (polls > 24) clearInterval(timer); // 12 minutes, then it rests
      };
      box.append(head(), el("p", "note ld", "Reading the session and its traffic…"));
      setTimeout(() => { poll(false); timer = setInterval(() => poll(false), 30000); }, 0);
      return box;
    }

    function reportText({ title, down, total, since, custs, age }) {
      const title1 = (d) => String(d).toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()); // KASIHAN and Kasihan are one village
      const vil = new Map(); for (const c of custs) { const d = c.desa ? title1(c.desa.trim()) : "?"; vil.set(d, (vil.get(d) || 0) + 1); }
      const villages = [...vil].sort((a, b) => b[1] - a[1]), pts = custs.map(where).filter(Boolean);
      const mid = pts.length ? { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length } : null;
      const text = [`*GANGGUAN* · ${title}`, `${down} dari ${total} offline${since ? ` sejak ${hhmm(since)}` : ""}${age ? ` (data ${age})` : ""}`,
        villages.length ? `Desa: ${villages.slice(0, 8).map(([d, n]) => `${d} (${n})`).join(", ")}${villages.length > 8 ? ", …" : ""}` : "",
        custs.length === down ? `Pelanggan terdampak: ${custs.length}` : `Pelanggan terdampak yang terdata: ${custs.length} dari ${down} modem offline`,
        (() => { const t = [...new Set(villages.slice(0, 3).flatMap(([d]) => teamsFor(d).filter((x) => teamKind(x.name) === "field").map((x) => x.name)))]; return t.length ? `Tim: ${t.join(", ")}` : ""; })(), mid ? `Lokasi: https://www.google.com/maps?q=${mid.lat.toFixed(6)},${mid.lng.toFixed(6)}` : "", `Dilaporkan ${wib()} WIB`].filter(Boolean).join("\n");
      const notice = `Pelanggan Yth, saat ini sedang ada gangguan jaringan di area ${villages.slice(0, 3).map(([d]) => d).filter((d) => d !== "?").join(", ") || "Anda"}. Tim teknisi kami sedang menanganinya. Mohon maaf atas ketidaknyamanannya. Terima kasih.`;
      const phones = [...new Set(custs.map((c) => phone62(c.phone)).filter(Boolean))];
      return { text, notice, phones };
    }
    function reportBox({ title, down, total, since, custs, age }) {
      if (!techMap) techIndex().then(() => {}).catch(() => {}); // the team line appears once the map is in
      const box = el("div", "near report"), e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Outage report"); box.append(e);
      const { text, notice, phones } = reportText({ title, down, total, since, custs, age });
      const pre = el("div", "pw msg"); pre.textContent = text; box.append(pre);
      const acts = el("div", "actions"), btn = (label, fn) => { const b = el("button", "btn", label); b.type = "button"; b.onclick = () => fn(b); acts.append(b); return b; };
      btn("Copy report", (b) => { copy(text, b); incidentNote("Outage report copied for the technicians"); });
      const wa = el("a", "btn primary", "WhatsApp ↗"); wa.href = `https://wa.me/?text=${encodeURIComponent(text)}`; wa.target = "_blank"; wa.rel = "noreferrer noopener"; wa.onclick = () => incidentNote("Outage report sent on WhatsApp"); acts.prepend(wa);
      if (phones.length) btn(`Copy ${phones.length} phone numbers`, (b) => copy(phones.join("\n"), b));
      if (custs.length) btn("Copy customer notice", (b) => copy(notice, b));
      box.append(acts); return box;
    }

    // ---- Open ticket: the ERP's own "Buat Tiket" form, already filled for this customer ----
    // From 1 Dec 2026 every customer disturbance needs a ticket (NOC & CS KPI). The ERP's form does the real work (the
    // ticket and its SPK together, team routing, the duplicate-SPK check), so the Dock doesn't write tickets itself: it opens
    // Tiket → "Buat Tiket Baru", writes the description, and picks the customer as soon as you choose a customer-type
    // "Jenis Kendala". You check it, choose the priority/team if needed, and press "Kirim Tiket" yourself.
    const TICKET_GO = "erpDock.ticket", TICKET_PATH = "/tickets", TICKET_BACK = "erpDock.ticketBack";
    function openTicket(r, issue, from) {
      const text = issue || (r ? `Gangguan pelanggan ${r.nama || r.username} (${r.username}): ` : ""); r ||= {}; // no customer: just the empty form
      sessionStorage.setItem(TICKET_GO, JSON.stringify({ name: r.nama || "", user: r.username || "", docId: r.customerDocId || "", issue: text, at: Date.now() }));
      if (from) sessionStorage.setItem(TICKET_BACK, JSON.stringify({ to: from, at: Date.now(), seen: false })); else sessionStorage.removeItem(TICKET_BACK);
      close();
      if (location.pathname === TICKET_PATH) return void ticketFill();
      if (window.next?.router?.push) window.next.router.push(TICKET_PATH); else location.assign(TICKET_PATH);
    }
    const typeInto = (node, v) => { const proto = node.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(node, v); node.dispatchEvent(new Event("input", { bubbles: true })); };
    // the customer's id in the form's list ("Name (id)"): the ERP's own search, matched by the customer's document id
    async function ticketCustomerId(t) {
      if (t.id !== undefined) return t.id;
      const q = t.name || t.user; if (!q) return (t.id = null);
      const j = await api(`/api/customers/cari?q=${encodeURIComponent(q)}&limit=30`).catch(() => null), rows = j?.data || [];
      const hit = rows.find((x) => t.docId && x.firebaseId === t.docId) || (rows.length === 1 ? rows[0] : null);
      return (t.id = hit ? String(hit.id) : null);
    }
    let ticketBusy = false;
    async function ticketFill() {
      let t; try { t = JSON.parse(sessionStorage.getItem(TICKET_GO)); } catch { return; }
      if (!t || location.pathname !== TICKET_PATH || ticketBusy) return;
      if (Date.now() - t.at > 5 * 60000) return void sessionStorage.removeItem(TICKET_GO); // a form left open this long is yours now
      ticketBusy = true;
      try {
        const dlg = [...document.querySelectorAll('[role="dialog"]')].find((d) => /Buat Tiket Kendala Baru/.test(d.textContent));
        if (!dlg) { // the form isn't open yet: press "Buat Tiket Baru" once the page has drawn it
          const b = document.querySelector('[data-panduan="tiket-tombol-buat"]') || [...document.querySelectorAll("button")].find((x) => /Buat Tiket Baru/.test(x.textContent));
          if (b && !t.opened) { t.opened = true; sessionStorage.setItem(TICKET_GO, JSON.stringify(t)); press(b); }
          else if (!b && Date.now() - t.at > 20000) sessionStorage.removeItem(TICKET_GO); // no button for this account: nothing to fill
          return;
        }
        const issue = dlg.querySelector("#issue");
        if (issue && !t.wrote && t.issue) { // the form keeps its last text: replace it when it's empty or the Dock's own, never your typing
          const v = issue.value.trim(); if (!v || v === sessionStorage.getItem(TICKET_GO + ".last")) { typeInto(issue, t.issue); sessionStorage.setItem(TICKET_GO + ".last", t.issue.trim()); }
          t.wrote = true; sessionStorage.setItem(TICKET_GO, JSON.stringify(t)); }
        const pick = dlg.querySelector("#customerId");
        if (!t.name && !t.user) { if (!t.wrote && t.issue) return; return void sessionStorage.removeItem(TICKET_GO); } // a blank ticket: the form is open, the rest is yours
        if (!pick) { // the customer field shows only for a customer-type "Jenis Kendala": open that list for you, once
          const type = dlg.querySelector("#ticketType");
          if (type && !t.typeShown && /Pilih jenis/i.test(type.textContent)) { t.typeShown = true; sessionStorage.setItem(TICKET_GO, JSON.stringify(t)); press(type); }
          return;
        }
        if (!/Ketik untuk mencari|Memuat/i.test(pick.textContent)) return void sessionStorage.removeItem(TICKET_GO); // a customer is chosen: done
        const id = await ticketCustomerId(t);
        if (pick.getAttribute("aria-expanded") !== "true") press(pick);
        await new Promise((ok) => setTimeout(ok, 150));
        const search = [...document.querySelectorAll("[cmdk-input]")].find((i) => /Cari nama \/ ID pelanggan/i.test(i.placeholder || ""));
        if (!search) return;
        if (search.value !== (t.name || t.user)) typeInto(search, t.name || t.user);
        const items = [...document.querySelectorAll("[cmdk-item]")].filter((x) => search.closest("[cmdk-root]")?.contains(x));
        const item = id ? items.find((x) => x.textContent.includes(`(${id})`)) : items.length === 1 ? items[0] : null;
        if (item) { press(item); sessionStorage.removeItem(TICKET_GO); }
        else if (id === null && items.length > 1) sessionStorage.removeItem(TICKET_GO); // several with this name: the list is open for you to choose
      } finally { ticketBusy = false; }
    }
    // Back where you came from: a ticket started from Jam jaga brings Jam jaga back once its form closes (sent or
    // cancelled), re-checked, so the customer you just ticketed drops off the list.
    function ticketBack() {
      let b; try { b = JSON.parse(sessionStorage.getItem(TICKET_BACK)); } catch { b = null; }
      if (!b || Date.now() - b.at > 30 * 60000 || location.pathname !== TICKET_PATH) { if (b && Date.now() - b.at > 30 * 60000) sessionStorage.removeItem(TICKET_BACK); return; }
      const up = [...document.querySelectorAll('[role="dialog"]')].some((d) => /Buat Tiket Kendala Baru/.test(d.textContent));
      if (up && !b.seen) { b.seen = true; sessionStorage.setItem(TICKET_BACK, JSON.stringify(b)); return; }
      if (up || !b.seen) return;
      sessionStorage.removeItem(TICKET_BACK);
      setTimeout(() => { if (panel) return; open(); view.mode = b.to; view.card = null; drawBody(); if (b.to === "jaga" && typeof jgCandidates === "function") jgCandidates(); }, 600); // after the ERP's own toast
    }
    setInterval(() => { if (location.pathname === TICKET_PATH && sessionStorage.getItem(TICKET_GO)) ticketFill(); if (sessionStorage.getItem(TICKET_BACK)) ticketBack(); }, 500);
    // ---- Tiket NOC: the tickets assigned to Tim NOC, in the Dock ----
    // The ERP's Tiket page loads the 500 newest tickets of every team, so older NOC tickets that are still open fall off it.
    // Here: every ticket assigned to "Tim NOC" (the newest 500 of them), the open ones first, with the page's own SLA rule
    // (Terbuka over 24 h or Sedang Diproses over 48 h without an update), search, and each ticket's detail. The actions are
    // the ERP's own: "Sudah Normal (Tutup)", "Eskalasi ke Teknisi" and the auto-close hold are pressed in that ticket's
    // detail window on the Tiket page (opened with its own link, ?cari=…&rekam=…), so the SPK, the team routing and the
    // team leader's notice happen exactly as they do there. Each asks for a second click first.
    const NT_GO = "erpDock.ntGo", NT_ACTIVE = /^(Terbuka|Sedang Diproses)$/;
    const NT_KPI = new Date(2026, 11, 1).getTime(); // tickets in from 1 Dec 2026 are the ones the KPI scores (Skor NOC / Kinerja Tiket)
    let ntData = null, ntLoading = null; // { at, list, err }
    const ntState = { tab: "aktif", q: "", open: null, arms: {}, msg: null, run: null, sum: {}, done: {} };
    const tsMs = (v) => (v?.seconds ? v.seconds * 1000 : typeof v === "string" ? Date.parse(v) || 0 : typeof v === "number" ? v : 0);
    // the page's rule: hours past SLA since the last update, or null when within it (or closed)
    const ntSla = (t) => { const h = (Date.now() - (t.up || t.cr)) / 3600000;
      return t.status === "Terbuka" && h > 24 ? Math.floor(h) : t.status === "Sedang Diproses" && h > 48 ? Math.floor(h) : null; };
    // hours left before an open ticket goes past the SLA (negative: how long past it); null for a closed one
    const ntDue = (t) => !NT_ACTIVE.test(t.status) ? null : (t.status === "Terbuka" ? 24 : 48) - (Date.now() - (t.up || t.cr)) / 3600000;
    const ntDueText = (d) => `${durText(Math.max(60000, Math.abs(d) * 3600000))} ${d < 0 ? "over" : "left"}`;
    function ntLoad(force) {
      if (!force && ntData && Date.now() - ntData.at < 55000) return Promise.resolve(ntData);
      // the newest 500 (for Terselesaikan / Semua) and every open one however old (where= twice is an AND)
      const q = (extra, n) => api(`/api/pg-read/tickets?where=${encodeURIComponent("assignedTo:Tim NOC")}${extra}&limit=${n}&orderBy=${encodeURIComponent("createdAt:desc")}`).then((j) => j.data || []);
      return (ntLoading ||= Promise.all([q("", 500), q(`&where=${encodeURIComponent("status:Terbuka")}`, 2000), q(`&where=${encodeURIComponent("status:Sedang Diproses")}`, 2000)])
        .then((parts) => { const seen = new Map(); for (const t of parts.flat()) seen.set(t.id, { ...t, cr: tsMs(t.createdAt), up: tsMs(t.updatedAt) });
          for (const [id, m] of ntMarks) { if (Date.now() - m.at > 10 * 60000) { ntMarks.delete(id); continue; } const t = seen.get(id); if (t) Object.assign(t, m.patch); }
          return (ntData = { at: Date.now(), list: [...seen.values()].sort((a, b) => b.cr - a.cr) }); })
        .catch((err) => (ntData = { at: Date.now(), list: ntData?.list || [], err: err.message }))
        .finally(() => { ntLoading = null; }));
    }
    const ntAge = (t) => durText(Date.now() - t);
    const ntWhen = (t) => (t ? new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
    // Auto-close lives at the foot of the list, folded: it closes real tickets from this browser, so it shows whether it's on,
    // what it would close and what it closed, and switching it on takes a second click
    function ntAutoBox() {
      const on = ntAutoOn(), ap = ntState.autoPicks, done = ls.get(NT_AUTO_LOG, []).filter((x) => Date.now() - x.at < 24 * 3600000);
      if (!ap || Date.now() - ap.at > 5 * 60000) { if (!ntAutoBusy) ntAutoRound(); }
      const box = el("details", "note nt-auto"); box.open = !!ntState.autoOpen; box.ontoggle = () => { ntState.autoOpen = box.open; };
      const n = ap?.list.length || 0;
      box.append(el("summary", null, `Auto-close: ${on ? "on" : "off"}${n ? ` · ${on ? "closing next round" : "would close if on"}: ${n}` : ""}${done.length ? ` · last 24 h: ${done.length}` : ""}`));
      box.append(el("p", null, "Every 5 minutes, an open \"internet mati / offline\" ticket is closed once its customer has been back online for 15 minutes (logged in after the report, still on now). Slow-internet and other tickets stay open; a ticket on hold (Tahan Auto-Close) is left alone. It runs from this browser, as you."));
      if (on) { const b = el("button", "btn", "Turn Auto-close off"); b.type = "button"; b.onclick = () => { ls.set(NT_AUTO, false); drawBody(); }; box.append(b); }
      else { ntState.autoArm ||= { armed: 0 };
        const b = armButton(ntState.autoArm, "Turn Auto-close on", "Click again: tickets get closed automatically from this browser", () => { ntState.autoArm.armed = 0; ls.set(NT_AUTO, true); drawBody(); }, () => drawBody(), "ntauto", true);
        b.classList.remove("wide"); box.append(b); }
      if (n) { box.append(el("div", "eyebrow", on ? "Closing next round" : "Would close if on")); for (const x of ap.list) box.append(el("div", null, `${x.tid} · ${x.name} · ${x.why}`)); }
      if (done.length) { box.append(el("div", "eyebrow", "Auto-closed, last 24 hours")); for (const x of done.slice(0, 30)) box.append(el("div", null, `${hhmm(x.at)} · ${x.tid} · ${x.name} · ${x.why}`)); }
      return box;
    }
    function ntView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Tiket NOC");
      const calm = ntState.calm; ntState.calm = false; ntState.sig = ntSig();
      const tools = el("div", "tools"), erp = el("a", "btn", "Tiket ↗"); erp.href = "/tickets";
      const again = el("button", "btn", ntLoading ? "Reading…" : "Refresh"); again.type = "button"; again.onclick = () => { ntLoad(true).then(() => view.mode === "tickets" && drawBody()); drawBody(); };
      const nu = el("button", "btn", "New ticket"); nu.type = "button"; nu.title = "The ERP's Buat Tiket form"; nu.onclick = () => openTicket(null);
      tools.append(nu, again, erp); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (ntState.msg) { out.push(el("p", `note ${ntState.msg.bad ? "late" : ""}`, ntState.msg.text)); }
      if (!ntLive() && !ntLiveAsked) { ntLiveAsked = true; Promise.all([liveSessions(), data()]).then(ntRedraw).catch(() => {}).finally(() => { ntLiveAsked = false; }); }
      if (!ntData) { out.push(el("p", "note ld", "Reading Tim NOC's tickets…")); ntLoad().then(ntRedraw); return out; }
      if (ntData.err) out.push(el("p", "note late", `The ERP didn't answer: ${ntData.err}`));
      const all = ntData.list, active = all.filter((t) => NT_ACTIVE.test(t.status)), late = active.filter((t) => ntSla(t) !== null);
      const tabs = el("div", "seg rise"); tabs.style.margin = "4px 6px 8px";
      for (const [k, label, n] of [["aktif", "Active", active.length], ["lewat", "Past SLA", late.length], ["selesai", "Resolved", all.filter((t) => t.status === "Terselesaikan").length], ["semua", "All", all.length]]) {
        const b = el("button", null, `${label} ${n}`); b.type = "button"; b.setAttribute("aria-pressed", String(ntState.tab === k));
        b.onclick = () => { ntState.tab = k; drawBody(); }; tabs.append(b); }
      out.push(tabs);
      const needle = fold(ntState.q.trim());
      let list = ntState.tab === "aktif" ? active : ntState.tab === "lewat" ? late : ntState.tab === "selesai" ? all.filter((t) => t.status === "Terselesaikan") : all;
      if (needle) list = list.filter((t) => fold(`${t.ticketId} ${t.customerName} ${t.issue} ${t.category}`).includes(needle));
      // open tickets by the SLA: the ones the KPI counts (in from 1 Dec 2026) first, the furthest past the SLA first, then the
      // closest to it; the older backlog below them in the same order; closed ones newest first
      const bySla = ntState.tab === "aktif" || ntState.tab === "lewat", old = (t) => (t.cr < NT_KPI ? 1 : 0);
      list = bySla ? [...list].sort((a, b) => old(a) - old(b) || (ntDue(a) ?? 1e9) - (ntDue(b) ?? 1e9)) : [...list].sort((a, b) => b.cr - a.cr);
      if (!list.length) out.push(el("p", "note", needle ? "No ticket matches." : ntState.tab === "aktif" ? "Tim NOC has no open tickets." : "Nothing here."));
      out.push(el("p", "note", `Every open ticket of Tim NOC, and the newest 500 of the rest · read ${ago(ntData.at)}`));
      list.slice(0, 80).forEach((t, i, a) => {
        if (bySla && old(t) && (i === 0 || !old(a[i - 1]))) out.push(el("p", "note nt-split", `Before 1 Dec, not scored by the KPI · ${list.filter(old).length}`));
        const w = ntItem(t, i); if (calm) w.classList.remove("rise"); out.push(w); });
      if (list.length > 80) out.push(el("p", "note", `${list.length - 80} more: narrow it with the search above.`));
      out.push(ntAutoBox());
      return out;
    }
    // the customer has been online since after the ticket was made (a session that started later and is still updated):
    // the problem looks solved, so the ticket's dot turns green
    let ntLiveAsked = false, ntCustAsked = false, ntLiveKept = null;
    // the sessions: other parts of the Dock clear them every minute to read them again, so the last ones read are kept
    // here (up to 5 minutes) instead of the list asking for them and redrawing each time
    const ntLive = () => { if (live) ntLiveKept = live; return ntLiveKept && Date.now() - ntLiveKept.at < 5 * 60000 ? ntLiveKept : null; };
    // what the list shows; a background reading redraws only when this changed, and the rows don't fade in again
    const ntSig = () => { const l = ntData?.list || [];
      return [l.length, ntData?.err, ntState.msg?.text, ntState.run?.text, ntState.autoPicks?.list.map((x) => x.tid).join(), ls.get(NT_AUTO_LOG, []).length,
        ...l.filter((t) => NT_ACTIVE.test(t.status)).map((t) => `${t.id}${t.status}${t.up}${ntBack(t) ? 1 : 0}${ntSla(t) ?? ""}`)].join("|"); };
    function ntRedraw() { if (view.mode !== "tickets" || ntSig() === ntState.sig || false) return; ntState.calm = true; drawBody(); }
    function ntBack(t) {
      const lv = ntLive(); if (!lv || !customers) return null;
      const r = customers.find((c) => c.customerDocId && c.customerDocId === t.customerId); if (!r?.username) return null;
      const s = lv.by.get(String(r.username).toLowerCase());
      return s && s.start > t.cr && Date.now() - (s.upd || s.start) < 15 * 60000 ? s : null;
    }
    // what the Dock just did to a ticket, laid over the list's copy (which can lag a minute or two) for 10 minutes
    const ntMarks = new Map();
    function ntMark(id, patch) { ntMarks.set(id, { patch, at: Date.now() }); for (const t of ntData?.list || []) if (t.id === id) Object.assign(t, patch); }
    function ntItem(t, i) {
      const wrap = el("div", "near rise"); wrap.style.setProperty("--i", String(Math.min(i, 8))); wrap.style.padding = "0";
      const sla = ntSla(t), open = ntState.open === t.id, back = NT_ACTIVE.test(t.status) ? ntBack(t) : null;
      const b = el("button", "item"); b.type = "button"; b.setAttribute("aria-expanded", String(open));
      const due = ntDue(t), problem = String(t.issue || "").split("\n")[0].trim().slice(0, 120) || t.category || "—";
      const name = el("span", "t", t.customerName || t.ticketId); name.title = t.customerName || t.ticketId;
      const right = el("span", `r${due !== null && due < 0 ? " late" : ""}`, due !== null ? ntDueText(due) : `${t.status === "Terselesaikan" ? "resolved" : t.status} · ${ntAge(t.cr)}`);
      right.title = due !== null ? `${t.status}, last update ${ntAge(t.up || t.cr)} ago (limit ${t.status === "Terbuka" ? 24 : 48} h)` : `${t.ticketId}, made ${ntAge(t.cr)} ago`;
      const sub = el("span", "s", `${back ? `Back online since ${ntWhen(back.start)} · ` : ""}${problem} · ${t.status}${t.priority ? ` · ${t.priority}` : ""}`); sub.title = String(t.issue || "");
      b.append(el("span", `dot ${back || !NT_ACTIVE.test(t.status) ? "ok" : sla !== null ? "down" : "drop"}`), name, right, sub);
      b.onclick = () => { ntState.open = open ? null : t.id; drawBody(); }; wrap.append(b);
      if (!open) return wrap;
      const body = el("div"); body.style.padding = "0 12px 12px";
      const pre = el("div", "pw msg"); pre.textContent = t.issue || ""; body.append(pre);
      const dl = el("dl", "facts");
      for (const [k, v] of [["Ticket", t.ticketId], ["Status", t.status], ["Category", t.category], ["Priority", t.priority], ["Made", `${ntWhen(t.cr)} (${ntAge(t.cr)} ago)`], ["Last update", `${ntWhen(t.up)} (${ntAge(t.up)} ago)`], ["Customer", t.customerName], ["SPK", t.workOrderId]])
        if (v) dl.append(el("dt", null, k), el("dd", null, String(v)));
      body.append(dl);
      if (ntState.sum[t.id]) { const sb = el("div", "pw msg"); sb.textContent = ntState.sum[t.id]; const se = el("div", "eyebrow"); se.style.margin = "8px 0 4px"; se.append("AI summary"); body.append(se, sb); }
      if (ntState.run?.id === t.id) body.append(el("p", "note ld", ntState.run.text));
      else if (ntState.run) body.append(el("p", "note", `Wait: ${ntState.run.tid || "another ticket"} is being done first (${ntState.run.auto ? "auto-close" : "your last action"}). The buttons come back when it's finished.`));
      if (ntState.done[t.id]) body.append(el("p", `note ${ntState.done[t.id].bad ? "late" : ""}`, ntState.done[t.id].text));
      const acts = el("div", "actions"), arm = (ntState.arms[t.id] ||= {});
      const more = [];
      const act = (key, label, armed, what, quiet) => { arm[key] ||= { armed: 0 };
        const x = armButton(arm[key], label, armed, () => { arm[key].armed = 0; ntRun(t, what); }, () => drawBody(), `nt${t.id}${key}`, quiet);
        if (ntFrame) x.disabled = true;
        x.classList.remove("wide"); acts.append(x); };
      if (NT_ACTIVE.test(t.status) && t.workOrderId) {
        act("tutup", "Sudah Normal (Tutup)", "Click again: close it as normal again", "tutup");
        act("esk", "Eskalasi ke Teknisi", "Click again: hand it to the field team", "eskalasi", true);
        const h = el("button", "btn", "Tahan / lepas Auto-Close"); h.type = "button"; h.title = "The ERP's Tahan Auto-Close switch for this ticket"; h.onclick = () => ntRun(t, "tahan"); h.disabled = !!ntFrame; more.push(h);
      }
      if (NT_ACTIVE.test(t.status) && !t.workOrderId) { // a WA ticket with no SPK: the ERP's "Sudah Normal" does nothing for it
        arm.nospk ||= { armed: 0 };
        const x = armButton(arm.nospk, "Close (no SPK)", "Click again: close it, as the ERP's Sudah Normal does", () => { arm.nospk.armed = 0; ntCloseNoSpk(t); }, () => drawBody(), `nt${t.id}nospk`);
        x.classList.remove("wide"); x.title = "This ticket has no SPK, so the ERP's Sudah Normal (Tutup) button does nothing for it"; x.disabled = !!ntFrame; acts.append(x);
      }
      const ai = el("button", "btn", "AI summary"); ai.type = "button"; ai.title = "The ERP's Buat Ringkasan for this ticket"; ai.disabled = !!ntFrame; ai.onclick = () => ntRun(t, "ringkasan"); more.push(ai);
      const d = el("button", "btn", "Detail in ERP ↗"); d.type = "button"; d.title = "This ticket's window on the Tiket page"; d.onclick = () => ntGo(t, "lihat"); more.push(d);
      const c = customers?.find((r) => r.customerDocId && r.customerDocId === t.customerId);
      if (c) { const cc = el("button", "btn", "Customer card"); cc.type = "button"; cc.onclick = () => { view.mode = null; view.card = c; view.sel = 0; remember(c); draw(); }; acts.append(cc); }
      const waNo = c?.phone || (/^62\d{8,}$/.test(String(t.customerId)) ? t.customerId : (String(t.customerName).match(/\b62\d{8,}\b/) || [])[0]);
      if (waNo) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.title = "The customer's WhatsApp chat, in a panel here"; ch.onclick = () => chatWith(c?.nama || t.customerName, waNo, ch); acts.append(ch); }
      const cp = el("button", "btn", "Copy"); cp.type = "button"; cp.onclick = () => copy(`${t.ticketId} · ${t.customerName}\n${t.issue}`, cp); more.push(cp);
      moreActs(acts, more, `nt${t.id}`);
      body.append(acts); wrap.append(body);
      if (!c && t.customerId && t.customerId !== "SYSTEM" && !customers) !ntCustAsked && (ntCustAsked = true) && data().then(ntRedraw).catch(() => {});
      return wrap;
    }
    // ---- the actions, done here: the Tiket page loads unseen in a frame (with this ticket's own link), its detail window
    // opens, and the ERP's own button is pressed there; the ERP's own message (its toast) is what the Dock reports ----
    let ntFrame = null;
    const NT_DONE = /Tiket Diselesaikan|Tiket Dieskalasi|Auto-close ditahan|Tahanan auto-close dilepas|Gagal [A-Z]/;
    // the page's own click (a made-up click event was ignored by the ticket window's buttons): pointer/mouse down and up
    // first for the controls that listen to those, then the element's real click
    function pressIn(w, node) {
      for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup"]) try { node.dispatchEvent(new (t.startsWith("pointer") ? w.PointerEvent : w.MouseEvent)(t, { bubbles: true, cancelable: true, button: 0 })); } catch { /* fine */ }
      node.click();
    }
    function ntRun(t, what) {
      if (ntFrame) return Promise.resolve({ bad: true, text: "busy" });
      let settle; const result = new Promise((ok) => { settle = ok; });
      const tid = t.ticketId, doing = { tutup: "Closing it as normal again", eskalasi: "Escalating it to the field team", tahan: "Switching the auto-close hold", ringkasan: "Asking the ERP's AI for a summary" }[what];
      ntState.msg = null; ntState.run = { id: t.id, tid, auto: !!ntAutoBusy, text: `${doing}: the ERP's Tiket page is opening in the background…` }; drawBody();
      const f = document.createElement("iframe"); f.name = "erp-dock-bg"; f.tabIndex = -1; f.setAttribute("aria-hidden", "true");
      f.style.cssText = "position:fixed;left:-3000px;top:0;width:1280px;height:800px;border:0;opacity:0;pointer-events:none";
      f.src = `/tickets?cari=${encodeURIComponent(tid)}&rekam=${encodeURIComponent(t.id)}`;
      document.body.append(f); ntFrame = f;
      const t0 = Date.now(); let rowAt = 0, btnAt = 0, dlgAt = 0, presses = 0;
      const step = (text) => { if (ntState.run) { ntState.run.text = text; if (view.mode === "tickets") drawBody(); } };
      const finish = (text, bad, sum) => {
        clearInterval(iv); f.remove(); ntFrame = null; ntState.run = null; ntState.msg = { text, bad }; ntState.done[t.id] = { text, bad }; settle({ bad, text });
        if (!bad && btnAt && (what === "tutup" || what === "eskalasi")) ntMark(t.id, what === "tutup" ? { status: "Terselesaikan" } : { assignedTo: "(dieskalasi)" });
        if (sum) ntState.sum[t.id] = sum;
        if (btnAt && !bad && what !== "ringkasan") {
          shiftNote("tiket", `Tiket ${tid} ${what === "tutup" ? "ditutup (sudah normal, remote)" : what === "eskalasi" ? "dieskalasi ke teknisi" : "tahan auto-close diubah"}`, tid);
          ntLoad(true).then(ntRedraw);
        }
        if (view.mode === "tickets") drawBody();
      };
      const iv = setInterval(() => {
        let d = null, w = null; try { d = f.contentDocument; w = f.contentWindow; } catch { /* not readable yet */ }
        if (Date.now() - t0 > 60000) return finish(btnAt ? `${tid}: pressed, but the ERP showed no message within a minute. Refresh the list to see whether it went through.` : `${tid}: the Tiket page didn't show this ticket within a minute. Nothing was changed.`, true);
        if (!d?.body || !w) return;
        const dlg = [...d.querySelectorAll('[role="dialog"]')].find((x) => x.textContent.includes(`Detail Tiket: ${tid}`));
        const want = { tutup: /^Sudah Normal \(Tutup\)$/, eskalasi: /^Eskalasi ke Teknisi$/, tahan: /Auto-Close$/, ringkasan: /^Buat Ringkasan$/ }[what];
        if (btnAt && dlg && presses < 3 && Date.now() - btnAt > 3500) { // pressed, but the ERP didn't start (the window redrew under the press): again
          const again = [...dlg.querySelectorAll("button")].find((b) => want.test(b.textContent.trim()));
          const working = dlg.querySelector(".animate-spin") || again?.disabled;
          if (again && !working && !(what === "ringkasan" && dlg.querySelector('[class*="bg-blue-50"]'))) { presses++; btnAt = Date.now(); pressIn(w, again); return; }
        }
        if (btnAt) { // pressed: wait for the ERP's own answer
          if (what === "ringkasan") {
            const box = dlg?.querySelector('[class*="bg-blue-50"]'); const txt = box?.innerText.trim();
            if (txt) return finish(/^Gagal/.test(txt) ? `${tid}: ${txt}` : `${tid}: AI summary below.`, /^Gagal/.test(txt), /^Gagal/.test(txt) ? null : txt);
            return;
          }
          const toast = [...d.querySelectorAll("li, [role='status']")].map((x) => x.innerText.trim()).find((x) => NT_DONE.test(x));
          if (toast) finish(`${tid}: ${toast.replace(/\s*\n+\s*/g, " — ")}`, /^Gagal/.test(toast));
          return;
        }
        if (!dlg) {
          if (rowAt && Date.now() - rowAt < 4000) return;
          const row = [...d.querySelectorAll("main tr, main button")].find((r) => r.textContent.includes(tid) && !r.closest('[role="dialog"]'));
          if (row) { rowAt = Date.now(); step(`${doing}: opening ${tid}…`); pressIn(w, row); }
          return;
        }
        dlgAt ||= Date.now(); if (Date.now() - dlgAt < 1500) return; // let the window finish opening and loading first
        const btn = [...dlg.querySelectorAll("button")].find((b) => want.test(b.textContent.trim()));
        if (!btn) return finish(`${tid}: the ERP doesn't offer that for this ticket now (already closed or escalated?). Nothing was changed.`, true);
        if (btn.disabled) return;
        btnAt = Date.now(); presses = 1; step(`${doing}: pressed "${btn.textContent.trim()}", waiting for the ERP…`); pressIn(w, btn);
      }, 400);
      return result;
    }
    // a ticket with no SPK: the same fields the ERP's "Sudah Normal (Tutup)" writes on the ticket (status, resolvedAt,
    // resolvedBy, updatedAt), without the SPK half it has nothing to do with
    async function ntCloseNoSpk(t) {
      ntState.msg = null; ntState.run = { id: t.id, tid: t.ticketId, auto: !!ntAutoBusy, text: "Closing it…" }; drawBody();
      try {
        const db = fsDb() || ls.get("erpDock.fsDb", null); if (!db) throw new Error("Firestore not seen yet: open any ERP page first");
        await fsCall(`${db}/documents:commit`, { writes: [{ update: { name: `${db}/documents/tickets/${t.id}`, fields: { status: { stringValue: "Terselesaikan" }, resolvedBy: { stringValue: "NOC (Remote)" } } },
          updateMask: { fieldPaths: ["status", "resolvedBy"] }, currentDocument: { exists: true },
          updateTransforms: [{ fieldPath: "resolvedAt", setToServerValue: "REQUEST_TIME" }, { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }] }] });
        shiftNote("tiket", `Tiket ${t.ticketId} ditutup (tanpa SPK)`, t.ticketId);
        ntState.msg = ntState.done[t.id] = { text: `${t.ticketId} closed (Terselesaikan, by NOC (Remote)).` }; ntMark(t.id, { status: "Terselesaikan" });
        ntState.open = null; await ntLoad(true);
      } catch (err) { ntState.msg = ntState.done[t.id] = { bad: true, text: `${t.ticketId} not closed: ${err.message}` }; }
      ntState.run = null; if (view.mode === "tickets") drawBody();
      return ntState.msg;
    }
    // to the Tiket page with this ticket's own link, then its detail window, then (when asked) the ERP's button there
    function ntGo(t, what) {
      sessionStorage.setItem(NT_GO, JSON.stringify({ id: t.id, tid: t.ticketId, what, at: Date.now() }));
      ntState.msg = null; close();
      const path = `/tickets?cari=${encodeURIComponent(t.ticketId)}&rekam=${encodeURIComponent(t.id)}`;
      if (window.next?.router?.push) window.next.router.push(path); else location.assign(path);
    }
    const NT_BTN = { tutup: /^Sudah Normal \(Tutup\)$/, eskalasi: /^Eskalasi ke Teknisi$/, tahan: /Auto-Close$/ };
    let ntBusy = false;
    setInterval(() => {
      if (ntBusy || location.pathname !== "/tickets") return;
      let p; try { p = JSON.parse(sessionStorage.getItem(NT_GO)); } catch {} if (!p) return;
      const done = (text, bad) => { sessionStorage.removeItem(NT_GO); ntState.msg = { text, bad }; if (!bad) ntData = null; };
      if (Date.now() - p.at > 40000) return void done(`${p.tid}: the Tiket page didn't show this ticket in time. Open it there and use its buttons.`, true);
      ntBusy = true;
      try {
        const dlg = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent.includes(`Detail Tiket: ${p.tid}`));
        if (!dlg) {
          if (p.pressed && Date.now() - p.pressed < 4000) return; // the window is opening
          const row = [...document.querySelectorAll("main tr, main [role='button'], main button")].find((r) => r.textContent.includes(p.tid) && !r.closest('[role="dialog"]'));
          if (row) { p.pressed = Date.now(); sessionStorage.setItem(NT_GO, JSON.stringify(p)); press(row); }
          return;
        }
        if (p.what === "lihat") return void done(`${p.tid} is open on the Tiket page.`);
        const want = NT_BTN[p.what], btn = [...dlg.querySelectorAll("button")].find((b) => want.test(b.textContent.trim()));
        if (!btn) return void done(`${p.tid}: the ERP doesn't offer "${p.what}" for this ticket now (already closed or escalated?).`, true);
        if (btn.disabled) return; // the page is busy: try again in a moment
        press(btn);
        const said = { tutup: "closed as normal again", eskalasi: "escalated to the field team", tahan: "auto-close hold switched" }[p.what];
        shiftNote("tiket", `Tiket ${p.tid} ${p.what === "tutup" ? "ditutup (sudah normal, remote)" : p.what === "eskalasi" ? "dieskalasi ke teknisi" : "tahan auto-close diubah"}`, p.tid);
        done(`${p.tid} ${said} with the ERP's own button. The ERP's message on the page says whether it went through.`);
      } finally { ntBusy = false; }
    }, 500);
    function ntToolItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      const a = ntData ? ntData.list.filter((t) => NT_ACTIVE.test(t.status)) : null, late = a ? a.filter((t) => ntSla(t) !== null).length : 0;
      b.append(el("span", `dot ${late ? "down" : a?.length ? "drop" : a ? "ok" : ""}`), el("span", "t", "Tiket NOC"), el("span", "r", a ? `${a.length} open${late ? ` · ${late} past SLA` : ""}` : "Tim NOC"),
        el("span", "s", "Tim NOC's tickets: open ones first, past-SLA flagged; close, escalate or hold auto-close"));
      b.onclick = () => { view.mode = "tickets"; view.card = null; drawBody(); };
      if (!ntData && !ntLoading) ntLoad().then(() => { if (b.isConnected && !view.mode && !view.card) b.replaceWith(ntToolItem(i)); }).catch(() => {});
      return b;
    }
    setInterval(() => { if (view.mode === "tickets" && !document.hidden && document.querySelector(".erp-dock")) ntLoad(true).then(ntRedraw); }, 60000);

    // ---- Auto-close: a "down" ticket whose customer is back online ----
    // Every 5 minutes (one ERP tab does it, with a lock), each open Tim NOC ticket that reports the line as down (mati,
    // offline, putus, tidak bisa konek; not slow internet, WiFi or anything else) is closed when its customer is in the Dock's
    // list and has a RADIUS session that started after the ticket was made, has been up 15 minutes and is still being
    // updated. Read again from the ERP just before: still open and not on hold (autoPulih.tahan). With an SPK it's the ERP's
    // own "Sudah Normal (Tutup)" (unseen Tiket page); without one, the same ticket fields. A few per round, one at a time.
    const NT_AUTO = "erpDock.ntAuto", NT_AUTO_LOG = "erpDock.ntAutoLog", NT_AUTO_LOCK = "erpDock.ntAutoLock";
    const ntAutoOn = () => ls.get(NT_AUTO, true);
    const NT_DOWN = /\b(mati|offline|putus|terputus|tidak (bisa|dapat) (konek|terhubung|internet|connect)|gak bisa|ga bisa|tidak ada (internet|sinyal|koneksi)|no internet|los\b|lampu merah)/i;
    const NT_NOT = /lambat|lemot|lelet|buffer|lag\b|ping|wifi|wi-fi|sandi|password|ganti|pindah|pencabutan|isolir|tagihan|bayar|upgrade|paket/i;
    let ntAutoBusy = false;
    async function ntAutoRound() {
      if (ntAutoBusy || ntFrame) return;
      const doClose = ntAutoOn(); // off: only works out which ones it would close (shown in Tiket NOC)
      const lock = ls.get(NT_AUTO_LOCK, null); if (doClose && lock && lock.tab !== ntTabId && Date.now() - lock.at < 6 * 60000) return; // another ERP tab is doing it
      if (doClose) ls.set(NT_AUTO_LOCK, { tab: ntTabId, at: Date.now() });
      ntAutoBusy = true;
      try {
        await Promise.all([ntLoad(Date.now() - (ntData?.at || 0) > 60000), data(), ntLive() ? null : liveSessions()]);
        const lv = ntLive(); if (!ntData?.list || !customers || !lv) return;
        const byDoc = new Map(customers.filter((r) => r.customerDocId).map((r) => [r.customerDocId, r]));
        const picks = [];
        for (const t of ntData.list) {
          if (!NT_ACTIVE.test(t.status) || t.assignedTo !== "Tim NOC") continue;
          const text = `${t.issue || ""} ${t.category || ""}`; if (!NT_DOWN.test(text) || NT_NOT.test(t.issue || "")) continue;
          const r = byDoc.get(t.customerId); if (!r?.username) continue;
          const s = lv.by.get(String(r.username).toLowerCase()); if (!s) continue;
          const upMin = s.up / 60, fresh = Date.now() - (s.upd || s.start) < 15 * 60000;
          if (s.start > t.cr && upMin >= 15 && fresh) picks.push({ t, r, why: `online again since ${ntWhen(s.start)} (${ntAge(s.start)})` });
        }
        ntState.autoPicks = { at: Date.now(), list: picks.map(({ t, r, why }) => ({ tid: t.ticketId, name: r.nama || r.username, why })) };
        ntRedraw();
        if (!doClose) return;
        const log = ls.get(NT_AUTO_LOG, []);
        for (const { t, r, why } of picks.slice(0, 5)) {
          if (!ntAutoOn()) break;
          const db = fsDb() || ls.get("erpDock.fsDb", null); if (!db) break;
          const doc = await fsCall(`${db}/documents/tickets/${t.id}`).catch(() => null); if (!doc?.fields) continue; // read it fresh
          const f = doc.fields, st = fromFs(f.status), hold = f.autoPulih?.mapValue?.fields?.tahan?.booleanValue === true;
          if (!NT_ACTIVE.test(st || "") || hold || fromFs(f.assignedTo) !== "Tim NOC") continue;
          const res = t.workOrderId ? await ntRun(t, "tutup") : await ntCloseNoSpk(t);
          if (!res?.bad) { log.unshift({ at: Date.now(), tid: t.ticketId, name: r.nama || r.username, why }); ls.set(NT_AUTO_LOG, log.filter((x) => Date.now() - x.at < 3 * 24 * 3600000).slice(0, 200)); }
        }
      } catch { /* the next round tries again */ } finally { ntAutoBusy = false; if (doClose) ls.set(NT_AUTO_LOCK, { tab: ntTabId, at: Date.now() }); }
    }
    const ntTabId = Math.random().toString(36).slice(2);
    setTimeout(ntAutoRound, 90000); setInterval(ntAutoRound, 5 * 60000);
    // ---- Path: the way from a customer to the internet ----
    // The ERP's router map (Network → Topology → Router map): every router, switch and OLT, the links between them with
    // which end is upstream, dead ports, and each linked port's traffic now (the map reads it every few seconds). From
    // the customer's OLT (their modem's), else their router, it climbs the links to the top, and says where the way is
    // down, full or busy. A line slow because an uplink is full is slow for everyone behind it, not a fault at the house.
    let pathMap = null, pathMapLoading = null, pathLive = null, pathLiveLoading = null;
    function pathMapLoad() {
      if (pathMap && Date.now() - pathMap.at < 2 * 60000) return Promise.resolve(pathMap);
      return (pathMapLoading ||= Promise.all([api("/api/network/peta-router"), api("/api/network/peta-router/olt"), api("/api/network/peta-router/switch").catch(() => null)])
        .then(([b, o, s]) => (pathMap = { at: Date.now(), peta: b.peta || {}, olts: o.olt || [], sws: s?.switch || [], swLive: s?.portLive || {} }))
        .finally(() => { pathMapLoading = null; }));
    }
    function pathLiveLoad() {
      if (pathLive && Date.now() - pathLive.at < 20000) return Promise.resolve(pathLive);
      // the map's first reading after a quiet spell has every rate at 0 (a rate needs two counter samples): read again
      const allZero = (j) => { const v = Object.values(j.port || {}).flatMap((p) => Object.values(p)); return v.length > 0 && v.every((x) => !Number(x.inBps) && !Number(x.outBps)); };
      return (pathLiveLoading ||= api("/api/network/peta-router/live").then(async (j) => { for (let i = 0; i < 2 && allZero(j); i++) { await new Promise((ok) => setTimeout(ok, 4000)); j = await api("/api/network/peta-router/live"); }
        return (pathLive = { at: Date.now(), port: j.port || {}, router: j.router || {} }); })
        .catch(() => pathLive || { at: 0, port: {}, router: {} }).finally(() => { pathLiveLoading = null; }));
    }
    // the radar's topology from the map: routers and switches, each link pointing away from the core. Which end is
    // up is taken from the distance to the top (routers with nothing above them), so a link the map draws backwards
    // doesn't put a switch above the router feeding it; the map's own direction decides a tie
    function erpTopoText(map) {
      const links = [...(map.peta.link || []), ...(map.peta.sambungan || [])].filter((l) => l.roA && l.roB && !/^olt:/.test(l.roA) && !/^olt:/.test(l.roB));
      const name = (id) => String(map.sws.find((x) => x.id === id)?.nama || id).replace(/[,>]/g, " ").trim().toUpperCase();
      const upOf = (l) => (l.hulu === "a" ? l.roA : l.hulu === "b" ? l.roB : null);
      const routers = (map.peta.node || []).map((n) => n.ro), dist = new Map();
      const q = routers.filter((ro) => links.some((l) => l.roA === ro || l.roB === ro) && !links.some((l) => upOf(l) && upOf(l) !== ro && (l.roA === ro || l.roB === ro)));
      for (const t of q) dist.set(t, 0);
      for (let i = 0; i < q.length; i++) for (const l of links) { const o = l.roA === q[i] ? l.roB : l.roB === q[i] ? l.roA : null; if (o && !dist.has(o)) { dist.set(o, dist.get(q[i]) + 1); q.push(o); } }
      const below = new Map();
      for (const l of links) {
        const da = dist.get(l.roA) ?? 99, db = dist.get(l.roB) ?? 99, up = da < db ? l.roA : db < da ? l.roB : upOf(l); if (!up) continue;
        const dn = up === l.roA ? l.roB : l.roA, list = below.get(up) || below.set(up, []).get(up); if (!list.includes(dn)) list.push(dn);
      }
      return [...below].map(([u, d]) => `${name(u)} > ${d.map(name).join(", ")}`).join("\n");
    }
    function linkText(k) {
      return k.unknown ? "through its router (no measured link)" : k.dead ? `down${k.since ? ` since ${hhmm(Date.parse(k.since))}` : ""}` : k.down == null ? "no fresh reading on the map"
        : `↓ ${rateText(k.down)}${k.cap ? ` of ${capText(k.cap)}` : ""}${k.pct != null ? ` · ${Math.round(k.pct * 100)}%` : ""}${k.stale ? " · old reading" : ""}`;
    }
    const capText = (mbps) => (mbps >= 1000 ? `${String(+(mbps / 1000).toFixed(1)).replace(".", ",")} Gbit/s` : `${mbps} Mbit/s`);
    const rateText = (bps) => (bps >= 1e9 ? `${(bps / 1e9).toFixed(1).replace(".", ",")} Gbit/s` : bits(bps));
    // without their modem (no ONT matched) the climb starts at their router: the OLT, PON port, fibre signal and the
    // neighbours on the port aren't looked at, and "clear" mustn't read as if they were
    const HOUSE_UNCHECKED = "The way from their router to the house isn't checked: their modem wasn't found. Find it by serial in Modem / Search.";
    // the climb, as data: the hops from the customer's end up, each with the link to the next one up, and a verdict
    function pathRead(r, map, lv, ontPid, reach = () => null) {
      const links = [...(map.peta.link || []), ...(map.peta.sambungan || [])].filter((l) => l.hulu === "a" || l.hulu === "b");
      const upOf = (l) => (l.hulu === "a" ? l.roA : l.roB), downOf = (l) => (l.hulu === "a" ? l.roB : l.roA);
      const nodes = map.peta.node || [], olt = new Map(map.olts.map((o) => [o.id, o])), sw = new Map(map.sws.map((s) => [s.id, s]));
      // the customer's router on the map: the same name, else the longest map name it starts with (RO CONTOH NEW is CONTOH), else the only one with its first word
      const routerNode = (name) => { const k = topoKey(name); if (!k) return null;
        const keys = nodes.map((n) => [topoKey(n.ro), n.ro]), same = keys.find(([t]) => t === k);
        if (same) return same[1];
        const pre = keys.filter(([t]) => k.startsWith(`${t} `)).sort((a, b) => b[0].length - a[0].length)[0]; if (pre) return pre[1];
        const w = keys.filter(([t]) => t.split(" ")[0] === k.split(" ")[0]); return w.length === 1 ? w[0][1] : null; };
      const start = ontPid && olt.has(`olt:${ontPid}`) ? `olt:${ontPid}` : routerNode(r.router);
      if (!start) return { hops: [], v: ["off", `${r.router ? `${r.router} isn't` : "This customer's router isn't"} on the ERP's router map, so the way up can't be followed.`], notes: [] };
      const name = (id) => olt.get(id)?.nama || sw.get(id)?.nama || id;
      const measure = (l, upper) => { // traffic toward the customer, now: the port the map reads is at one end of the link
        if (l.pseudo) return { down: null, cap: null, pct: null, dead: false, stale: false, port: "", unknown: true };
        // the port the map reads; for a link whose reading went stale ("basi", no port named), either end's own port when
        // the live feed has it (JATIGUNUNG's port toward a switch still reports while the link's reading is old)
        const src = [[l.sumberRo, l.sumberIf], [l.roA, l.ifA], [l.roB, l.ifB]].find(([ro, f]) => ro && f && lv.port?.[ro]?.[f]) || [l.sumberRo, l.sumberIf];
        const p = lv.port?.[src[0]]?.[src[1]], atUp = src[0] === upper, same = upper === upOf(l);
        // a VLAN reports its trunk's speed, not its own size (a 10G VLAN on 40G reads 118%), so it gets no %: the
        // Bandwidth page's POP sizes fill that in later
        const vlan = !!(l.logis || l.jenis === "vlan" || /^(vid|vlan)/i.test(src[1] || ""));
        const down = p ? Number(atUp ? p.outBps : p.inBps) : l.status === "basi" ? NaN : Number(same ? l.keHilirBps : l.keHuluBps), cap = vlan ? null : Number(p?.kapMbps) || null;
        const pct = cap && Number.isFinite(down) ? down / (cap * 1e6) : !vlan && l.utilPct != null && !p && same && l.status !== "basi" ? l.utilPct / 100 : null;
        const dead = l.status === "port_mati" || /down/i.test(p?.oper || "");
        return { key: `${l.roA}|${l.roB}`, vlan, down: Number.isFinite(down) ? down : null, cap, pct, dead, stale: l.status === "basi" && !p, since: l.portMati?.sejak || null, port: src[0] ? `${name(src[0])} ${src[1] || ""}`.trim() : "" };
      };
      const state = (id) => {
        if (id.startsWith("olt:")) { const o = olt.get(id), old = o?.diperbarui && Date.now() - Date.parse(o.diperbarui) > 86400000;
          return { kind: "OLT", bad: false, note: o?.ontTotal ? `${o.ontOnline} of ${o.ontTotal} modems online${old ? ` (as of ${new Date(o.diperbarui).toLocaleDateString("id-ID", { day: "numeric", month: "short" })})` : ""}` : o?.status === "tanpa_data" ? "no modem data" : "" }; }
        if (id.startsWith("sw:")) { const s = sw.get(id), off = s && !/online/i.test(s.status || "");
          return { kind: "Switch", bad: off, note: off ? "offline" : s ? `${s.portsUp ?? "?"} ports up${s.portsDown ? `, ${s.portsDown} down` : ""}` : "" }; }
        const n = nodes.find((x) => x.ro === id), x = lv.router?.[id], ok = x ? x.ok !== false : n ? n.hidup !== false : true, cpu = x?.cpu ?? n?.cpu;
        return { kind: "Router", bad: !ok, note: !ok ? "unreachable" : cpu != null ? `CPU ${cpu}%` : "", cpu };
      };
      // an OLT the map draws no link for hangs off its router
      for (const o of map.olts) if (o.ro && !links.some((l) => l.roA === o.id || l.roB === o.id)) links.push({ roA: o.ro, roB: o.id, hulu: "a", pseudo: true });
      // the shortest way to the top (routers with nothing above them): each link up as the map marks it costs 1; one
      // the other way costs 3, for a link the map has drawn backwards (a switch marked above the router feeding it)
      const isRouter = (id) => !/^(olt|sw):/.test(id), top = new Set(nodes.map((n) => n.ro).filter((ro) => !links.some((l) => downOf(l) === ro)));
      const dist = new Map([[start, 0]]), prev = new Map(), todo = new Set([start]);
      while (todo.size) {
        const at = [...todo].reduce((m, x) => (dist.get(x) < dist.get(m) ? x : m)); todo.delete(at);
        if (top.has(at) && isRouter(at)) continue;
        for (const l of links) {
          const end = l.roA === at ? l.roB : l.roB === at ? l.roA : null; if (!end) continue;
          const d = dist.get(at) + (upOf(l) === end ? 1 : 3) + (l.status === "port_mati" ? 0.5 : 0);
          if (!dist.has(end) || d < dist.get(end)) { dist.set(end, d); prev.set(end, { from: at, l }); todo.add(end); }
        }
      }
      const goal = [...top].filter((t) => dist.has(t) && t !== start).sort((a, b) => dist.get(a) - dist.get(b))[0];
      const way = [start]; if (goal) { const up = []; for (let x = goal; x !== start; x = prev.get(x).from) up.unshift(x); way.push(...up); }
      const hops = way.map((id) => ({ id, name: name(id), ...state(id) })), backwards = [];
      for (let i = 0; i < hops.length - 1; i++) {
        const { l } = prev.get(way[i + 1]); hops[i].link = measure(l, way[i + 1]);
        if (!l.pseudo && upOf(l) !== way[i + 1]) backwards.push(`${hops[i].name} – ${hops[i + 1].name}`);
        const others = links.filter((k) => k !== l && downOf(k) === way[i] && !way.includes(upOf(k)) && !k.pseudo && isRouter(upOf(k))).map((k) => name(upOf(k)));
        if (others.length) hops[i].also = others;
      }
      // the verdict: the first trouble from the customer up
      const pc = (x) => `${Math.round(x * 100)}%`, ln = (h, i) => `${h.name} → ${hops[i + 1]?.name || "upstream"}`;
      const downHop = hops.find((h) => h.bad), dead = hops.findIndex((h) => h.link?.dead), full = hops.findIndex((h) => h.link?.pct >= 0.9), busy = hops.findIndex((h) => h.link?.pct >= 0.75);
      const hot = hops.find((h) => h.cpu >= 85), worst = hops.reduce((m, h) => (h.link?.pct != null && h.link.pct > (m?.link.pct ?? -1) ? h : m), null);
      const who = (h) => { const t = reachText(reach(h.id, h.name)); return t ? ` ${t[0].toUpperCase()}${t.slice(1)}.` : ""; };
      const house = start.startsWith("olt:"); // their OLT is the start: the PON side is on the way. Else only from the router up
      const v = downHop ? ["net", `${downHop.kind} ${downHop.name} on their way up is ${downHop.note}: everyone behind it is cut off, not just this customer.${who(downHop)}`]
        : dead >= 0 ? ["net", `The link ${ln(hops[dead], dead)} is down${hops[dead].link.since ? ` since ${hhmm(Date.parse(hops[dead].link.since))}` : ""}${hops[dead].link.port ? ` (${hops[dead].link.port})` : ""}: area-wide, not just this customer.${who(hops[dead])}`]
        : full >= 0 ? ["warn", `The link ${ln(hops[full], full)} is full (${pc(hops[full].link.pct)} of ${capText(hops[full].link.cap || 0)}): everyone behind it is slow now, not just this customer.${who(hops[full])}`]
        : busy >= 0 ? ["warn", `The link ${ln(hops[busy], busy)} is busy (${pc(hops[busy].link.pct)}): it may slow down at peak times.`]
        : hot ? ["warn", `Router ${hot.name} is working hard (CPU ${hot.cpu}%).`]
        : house ? ["ok", `The way up is clear${worst ? ` (busiest link ${pc(worst.link.pct)})` : ""}: if they're slow, it's their own line, their plan or their WiFi.`]
        : ["ok", `The way up from their router is clear${worst ? ` (busiest link ${pc(worst.link.pct)})` : ""}, but the part from the router to the house isn't checked.`];
      const notes = [];
      // a link up that carries a fraction of what comes up from below isn't the real way: the map is missing that uplink
      for (let i = 1; i < hops.length; i++) { const a = hops[i - 1].link, b = hops[i].link;
        if (a?.down > 50e6 && b?.down != null && !b.dead && b.down < a.down * 0.2) notes.push(`${hops[i].name}'s link up carries ${rateText(b.down)} while ${rateText(a.down)} comes up from below: its real uplink is probably missing from the ERP's map, so the way above it may not be right`); }
      if (backwards.length) notes.push(`The ERP's map marks ${backwards.join(", ")} the other way round; taken as the way up here`);
      if (!goal) notes.push(`The map has no link up from ${name(start)}`);
      if (!house) notes.push(HOUSE_UNCHECKED);
      const show = hops.map((h) => ({ name: h.name, kind: h.kind, bad: h.bad, note: h.note, also: h.also || null,
        link: h.link ? { pct: h.link.pct, dead: h.link.dead, stale: h.link.stale, unknown: !!h.link.unknown, since: h.link.since || null, vlan: !!h.link.vlan,
          text: linkText(h.link), down: h.link.down, cap: h.link.cap, port: h.link.port, key: h.link.key || null } : null }));
      return { hops: show, v, notes, house };
    }
    async function pathFor(r) {
      await Promise.all([onts ? 0 : ontIndex().catch(() => {})]);
      const [map, lv] = await Promise.all([pathMapLoad(), pathLiveLoad()]);
      // who is behind a point: an OLT's modems, else the routers below it on the radar's map
      const topo = topology(), t = radar && topo.names.size ? { topo, at: topoState(topo, radar.list) } : null;
      const reach = (id, nm) => { if (id.startsWith("olt:")) { const o = map.olts.find((x) => x.id === id); return o?.ontTotal ? { modems: o.ontTotal } : null; }
        const k = topoKey(String(nm).replace(/[,>]/g, " ")); return t && t.topo.names.has(k) ? behindOf(t, k) : null; };
      const p = pathRead(r, map, lv, modemOf(r).ont?.pid, reach);
      // each link's pattern over the last week: one that fills up at the same hours most days is said on its line
      const pk = new Map(linkPeaks(await linkHistLoad()).map((x) => [x.key, x])); p.peaks = [];
      for (const h of p.hops) { const x = h.link?.key && pk.get(h.link.key), t = peakText(x);
        if (t) { h.link.text += ` · ${t}`; if (x.full >= 2 && x.span) { const nm = `${h.name} → ${p.hops[p.hops.indexOf(h) + 1]?.name || "upstream"}`; p.peaks.push({ name: nm, span: x.span, hrs: x.hrs, say: `their uplink ${nm} reaches 90%+ at ${x.span} on ${x.full} of the last ${x.of} days` }); } } }
      await aboveCore(p).catch(() => {}); // the POP's busy hours and the upstream, from the ERP's Bandwidth page
      return p;
    }
    // ---- Peaks: how full each link gets, by hour, over two weeks ----
    // The tab that reads the radar also notes every measured link's load (the busier direction against its size) every
    // 5 minutes, kept per hour: the highest and the average, 14 days. A link that's 90%+ at the same hours on most days
    // needs more capacity, and explains "it's slow every evening" better than the reading at the moment you look.
    const LINK_KEEP = 14 * 86400000, hourOf = (k) => Date.parse(`${k.replace(" ", "T")}:00`);
    let linkHist = null;
    async function linkHistLoad() {
      if (!linkHist || Date.now() - linkHist.read > 10 * 60000) linkHist = { ...((await idbGet("links")) || { l: {} }), read: Date.now() };
      return linkHist;
    }
    async function linkSample() {
      const [map, lv] = await Promise.all([pathMapLoad(), pathLiveLoad()]);
      if (!lv.at || Date.now() - lv.at > 60000) return;
      const h = (await idbGet("links")) || { l: {} }, d = new Date(), z = (n) => String(n).padStart(2, "0");
      const hk = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}`;
      const nm = (id) => map.olts.find((o) => o.id === id)?.nama || map.sws.find((x) => x.id === id)?.nama || id;
      for (const l of [...(map.peta.link || []), ...(map.peta.sambungan || [])]) {
        const at = [[l.sumberRo, l.sumberIf], [l.roA, l.ifA], [l.roB, l.ifB]].find(([ro, f]) => ro && f && lv.port?.[ro]?.[f]); if (!at || /^(vid|vlan)/i.test(at[1]) || l.logis || l.jenis === "vlan") continue; // a VLAN reads its trunk's speed
        const p = lv.port[at[0]][at[1]], cap = Number(p?.kapMbps); if (!cap) continue;
        const pct = Math.round((Math.max(Number(p.inBps) || 0, Number(p.outBps) || 0) / (cap * 1e6)) * 100);
        const x = (h.l[`${l.roA}|${l.roB}`] ||= { b: {} }); x.name = `${nm(l.roA)} – ${nm(l.roB)}`; x.cap = cap;
        const b = (x.b[hk] ||= [0, 0, 0]); b[0] = Math.max(b[0], pct); b[1] += pct; b[2]++;
      }
      const cut = Date.now() - LINK_KEEP;
      for (const x of Object.values(h.l)) for (const k of Object.keys(x.b)) if (hourOf(k) < cut) delete x.b[k];
      h.at = Date.now(); await idbPut("links", h); linkHist = { ...h, read: Date.now() };
    }
    // per link over the last `days`: the highest load per hour of the day, how many days it reached 90% and 75%, and
    // the hours it reaches 90% on at least half the days (and at least two)
    function linkPeaks(h, days = 7, now = Date.now()) {
      const out = [], since = now - days * 86400000;
      for (const [key, x] of Object.entries(h?.l || {})) {
        const hours = Array(24).fill(null), hot = Array(24).fill(0), byDay = new Map();
        for (const [k, [mx]] of Object.entries(x.b || {})) {
          if (hourOf(k) < since) continue;
          const hr = Number(k.slice(11, 13)), day = k.slice(0, 10);
          hours[hr] = Math.max(hours[hr] ?? 0, mx); byDay.set(day, Math.max(byDay.get(day) || 0, mx));
          if (mx >= 90) hot[hr]++;
        }
        if (!byDay.size) continue;
        const of = byDay.size, vals = [...byDay.values()], need = Math.max(2, Math.ceil(of / 2));
        out.push({ key, name: x.name, cap: x.cap, of, full: vals.filter((v) => v >= 90).length, busy: vals.filter((v) => v >= 75).length,
          hours, hrs: hot.map((n, i) => (n >= need ? i : -1)).filter((i) => i >= 0), worst: Math.max(...vals) });
        out.at(-1).span = spanText(out.at(-1).hrs);
      }
      return out.sort((a, b) => b.full - a.full || b.busy - a.busy || b.worst - a.worst);
    }
    // 19, 20, 21 → "19–22"; separate runs with commas
    function spanText(hrs) {
      const runs = []; for (const h of hrs) { const r = runs.at(-1); if (r && h === r[1] + 1) r[1] = h; else runs.push([h, h]); }
      return runs.map(([a, b]) => `${String(a).padStart(2, "0")}–${String(b + 1).padStart(2, "0")}`).join(", ");
    }
    // the highest load at each hour of the day as 24 cells, with the hours marked under them
    function hourStrip(hours) {
      const box = el("div", "hours"), row = el("div", "hrow"), ax = el("div", "hax");
      hours.forEach((v, i) => { const c = el("i", v == null ? "" : v >= 90 ? "full" : v >= 75 ? "busy" : "ok"); if (v != null) { c.style.setProperty("--v", String(0.25 + (v / 75) * 0.6)); c.title = `${String(i).padStart(2, "0")}:00 · up to ${v}%`; } row.append(c); });
      for (const h of ["00", "06", "12", "18", "24"]) ax.append(el("span", null, h));
      box.append(row, ax); return box;
    }
    function peakText(x) {
      return !x ? "" : x.full >= 2 && x.span ? `90%+ at ${x.span} on ${x.full} of the last ${x.of} days` : x.full >= 2 ? `90%+ on ${x.full} of the last ${x.of} days`
        : x.busy >= 2 ? `75%+ on ${x.busy} of the last ${x.of} days` : "";
    }
    function pathBox(r) {
      const box = el("div", "near hist path rise"); box.style.setProperty("--i", "2");
      const head = () => { const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Way up"); return e; };
      let timer = null, polls = 0;
      const show = (p) => {
        const parts = [head(), el("p", `verdict ${p.v[0]}`, p.v[1])];
        if (p.hops.length) { const ch = el("div", "chain");
          for (const h of p.hops) {
            const hop = el("div", "hop"); hop.append(el("span", `dot ${h.bad ? "down" : "ok"}`), el("b", null, h.name), el("span", "n", [h.kind, h.note].filter(Boolean).join(" · "))); ch.append(hop);
            if (h.link) { const lk = el("div", `lnk${h.link.dead ? " dead" : ""}`);
              if (h.link.pct != null) { const bar = el("div", `tbar${h.link.pct >= 0.9 ? " full" : h.link.pct >= 0.75 ? " busy" : ""}`), f = el("span"); f.style.width = `${Math.min(100, Math.round(h.link.pct * 100))}%`; bar.append(f); lk.append(bar); }
              const t = el("span", null, h.link.text); if (h.link.port) t.title = h.link.port; lk.append(t);
              if (h.also) lk.append(el("span", "n", `also up through ${h.also.join(", ")}`));
              ch.append(lk); }
          }
          parts.push(ch); }
        for (const n of p.notes) parts.push(el("p", "note", n));
        box.replaceChildren(...parts);
      };
      const poll = async () => {
        if (!box.isConnected && polls) return clearInterval(timer);
        polls++; try { show(await pathFor(r)); } catch (e) { box.replaceChildren(head(), el("p", "note late", `The router map didn't answer: ${e.message}`)); }
        if (polls > 10) clearInterval(timer); // 5 minutes, then it rests
      };
      box.append(head(), el("p", "note ld", "Following the links up from their OLT…"));
      setTimeout(() => { poll(); timer = setInterval(poll, 30000); }, 0);
      return box;
    }

    // ---- Above the core: the upstream, the POPs' busy hours and the backbone fibre ----
    // The ERP's Bandwidth page (NOC → Bandwidth) measures what the router map doesn't: the metro and IX links above the
    // core, each POP's VLAN in the busy hours over 14 days, and the fibre toward the upstream. Way up ends with the
    // upstream; a POP or upstream link that's full most evenings is a peak the Answer can name; the radar warns when the
    // backbone fibre's light fades, before it breaks. Read only: the page's own switches are never touched.
    let bw = { at: 0, histAt: 0, fibreAt: 0 }, bwLoading = null;
    function bwLoad(fibre) {
      const now = Date.now(), want = [now - bw.at > 2 * 60000, now - bw.histAt > 30 * 60000, !!fibre && now - bw.fibreAt > 5 * 60000];
      if (!want.some(Boolean)) return Promise.resolve(bw);
      return (bwLoading ||= Promise.all([want[0] ? api("/api/noc/bandwidth").catch(() => null) : null, want[1] ? api("/api/noc/bandwidth/history?hari=14").catch(() => null) : null,
        want[2] ? api("/api/noc/bandwidth/demarkasi").catch(() => null) : null]).then(([n, h, f]) => {
        if (n?.data) bw = { ...bw, now: n.data, at: Date.now() }; if (h?.data) bw = { ...bw, hist: h.data, histAt: Date.now() }; if (f?.data) bw = { ...bw, fibre: f.data, fibreAt: Date.now() };
        return bw; }).finally(() => { bwLoading = null; }));
    }
    const busyHours = (b) => (b?.hist?.jam_sibuk || []).map(Number).filter((h) => h >= 0 && h < 24).sort((x, y) => x - y);
    // Way up, from the ERP: the POP link's busy hours on each hop, the upstream at the top, and its peaks
    async function aboveCore(p) {
      const b = await bwLoad(); if (!b.now || !p.hops.length) return;
      const hrs = busyHours(b), span = spanText(hrs);
      // a POP's VLAN: its size from the Bandwidth page, so its % means something; full now is said as the map's full links are
      for (const h of p.hops) {
        const pop = h.link?.vlan !== false && h.link?.down != null ? (b.now.pops || []).find((x) => x.nama && x.cap && (h.link.port || "").includes(x.nama)) : null; if (!pop) continue;
        h.link.cap = pop.cap; h.link.pct = h.link.down / (pop.cap * 1e6); h.link.text = linkText(h.link);
        if (h.link.pct >= 0.9 && (p.v[0] === "ok" || / is busy /.test(p.v[1]))) p.v = ["warn", `The link ${h.name} → ${p.hops[p.hops.indexOf(h) + 1]?.name || "upstream"} is full (${Math.round(h.link.pct * 100)}% of ${capText(pop.cap)}): everyone behind it is slow now, not just this customer.`];
      }
      if (p.v[0] === "ok") { const top = Math.max(-1, ...p.hops.map((h) => (h.link?.pct != null ? h.link.pct : -1))); if (top >= 0) p.v = ["ok", p.v[1].replace(/\(busiest link \d+%\)/, `(busiest link ${Math.round(top * 100)}%)`)]; }
      for (const h of p.hops) {
        const port = h.link?.port || "", st = (b.hist?.pop_sibuk_stat || []).find((x) => x.label && port.includes(x.label)); if (!st || !(st.pakai_p95_pct >= 75)) continue;
        h.link.text += ` · ${Math.round(st.pakai_p95_pct)}% in the busy hours (${span})`;
        if (st.pakai_p95_pct >= 90) p.peaks.push({ name: st.label, span, hrs, say: `their POP link ${st.label} runs at ${Math.round(st.pakai_p95_pct)}% in the busy hours (${span}) most days` });
      }
      const ups = (b.now.links || []).filter((l) => l.grup === "metro" || l.grup === "upstream"); if (!ups.length) return;
      const top = p.hops[p.hops.length - 1], metro = b.now.metro, full = ups.filter((l) => l.util >= 90), busy = (b.hist?.jam_sibuk_stat || []).filter((x) => x.pakai_p95_pct >= 90);
      top.link = { pct: metro?.util != null ? metro.util / 100 : null, dead: false, stale: false, unknown: false, key: null, port: ups.map((l) => `${l.label} ${Math.round(l.util)}%`).join(" · "),
        text: `metro ${Math.round(metro?.util ?? 0)}% now${busy.length ? ` · ${busy.map((x) => `${x.label} ${Math.round(x.pakai_p95_pct)}%`).join(", ")} in the busy hours (${span})` : ""}` };
      p.hops.push({ name: "Upstream (metro + IX)", kind: "Internet", bad: false, note: full.length ? `${full.map((l) => l.label).join(", ")} full now` : `${ups.length} links, the busiest ${Math.round(Math.max(...ups.map((l) => l.util)))}%`, also: null, link: null });
      if (full.length && (p.v[0] === "ok" || / is busy /.test(p.v[1]))) p.v = ["warn", `The upstream is full now (${full.map((l) => `${l.label} ${Math.round(l.util)}%`).join(", ")}): everyone on the network is slow, not just this customer.`];
      for (const x of busy) p.peaks.push({ name: x.label, span, hrs, up: true, say: `the upstream ${x.label} runs at ${Math.round(x.pakai_p95_pct)}% in the busy hours (${span}) most days` });
    }
    // the radar: the upstream links that fill up in the busy hours, and the ERP's capacity verdicts
    function upstreamRows(b) {
      const span = spanText(busyHours(b)), keb = new Map((b.now?.kebutuhan || []).map((k) => [k.label, k])), out = [];
      for (const x of b.hist?.jam_sibuk_stat || []) {
        const k = keb.get(x.label); if (!(x.pakai_p95_pct >= 75) && k?.status !== "crit") continue;
        out.push({ name: x.label, full: x.pakai_p95_pct >= 90, text: `${Math.round(x.pakai_p95_pct)}% in the busy hours (${span}, p95)${k ? ` · peaked ${Math.round(k.pakai_puncak_pct)}% this week · ${k.rekom}` : ""}` });
      }
      for (const x of b.hist?.pop_sibuk_stat || []) if (x.pakai_p95_pct >= 75) out.push({ name: x.label, full: x.pakai_p95_pct >= 90, text: `POP link · ${Math.round(x.pakai_p95_pct)}% in the busy hours (${span}, p95) · ${x.vonis}` });
      return out.sort((a, c) => c.full - a.full);
    }
    // the backbone fibre toward the upstream: a span whose light has faded, or that is down
    function fibreAlerts(b) {
      const f = b.fibre; if (!f) return [];
      const step = (f.rinci?.verdict?.langkah || [])[0] || "";
      return (f.rinci?.ruas || []).filter((x) => x.kode && x.kode !== "ok").map((x) => ({ down: x.status !== "link-ok", head: `Fibre ${x.nama}: ${x.label}`, body: `${x.sebab}${x.link_downs ? ` Dropped ${x.link_downs}× since ${x.sejak}.` : ""}${step ? ` ${step}` : ""}` }));
    }

    // ---- Routers the map can't reach: down now, not after RADIUS notices ----
    // A router that dies can't send "session ended" records, so RADIUS keeps its sessions open and its feed looks
    // healthy until they time out (15-20 minutes). The router map knows at once: the NOC stops reaching it, and the port
    // on the other end of its uplink goes down. Such a router counts as down on the radar straight away.
    const MAP_DOWN = "erpDock.mapDown";
    async function mapDownRead() {
      const [map, lv] = await Promise.all([pathMapLoad(), pathLiveLoad()]);
      if (!lv.at) return null; // no live reading: say nothing rather than guess
      const links = [...(map.peta.link || []), ...(map.peta.sambungan || [])], swName = (id) => map.sws.find((x) => x.id === id)?.nama || id, out = [];
      for (const n of map.peta.node || []) {
        const r = lv.router?.[n.ro]; if (r ? r.ok !== false : n.hidup !== false) continue;
        let up = "";
        for (const l of links) { const other = l.roA === n.ro ? [l.roB, l.ifB] : l.roB === n.ro ? [l.roA, l.ifA] : null; if (!other?.[1]) continue;
          const p = lv.port?.[other[0]]?.[other[1]] || map.swLive?.[other[0]]?.[other[1]];
          if (p && /down/i.test(p.oper || "")) { up = `its link's port on ${swName(other[0])} (${other[1]}) is down`; break; } }
        out.push({ ro: n.ro, since: Date.parse(n.terakhirOk) || null, up });
      }
      return out;
    }
    // the radar's routers the map lists as unreachable become "down", with why, and join the alerts
    function applyMapDown(rd, list) {
      for (const d of list || []) {
        const k = topoKey(d.ro), first = (x) => topoKey(x.name).split(" ")[0];
        const same = rd.list.filter((x) => topoKey(x.name) === k || topoKey(x.name).startsWith(`${k} `)), word = rd.list.filter((x) => first(x) === k.split(" ")[0]);
        const busy = (a) => [...a].sort((p, q) => (q.usual ?? q.open ?? 0) - (p.usual ?? p.open ?? 0))[0]; // of two with one name, the live one (an old one sits at 0)
        const x = same.length ? busy(same) : word.length === 1 ? word[0] : null; if (!x) continue;
        x.mapDown = d; if (x.level === "down") continue;
        x.level = "down"; x.since = d.since || x.since; if (!rd.alerts.includes(x)) rd.alerts.push(x);
      }
    }
    // ---- Answer: one verdict for a complaint, and the reply to send ----
    // The card's three readings joined, in the order a NOC checks them. Offline: the way up (a router, switch or link
    // down is an area outage), then the PON port and the neighbours, then the signal (their cable), then the modem's
    // power. Online: an uplink that's full (the area is busy), then a RADIUS cap under the plan, then their own line full (their use), then reconnects
    // (power or connector), then hardly any traffic (WiFi or devices). Each answer has the next step and a reply in
    // Indonesian to send the customer.
    // the session's speed cap: the RADIUS profile's rate limit as the ERP reads it ("up/down" in Mbps, 10/10; MikroTik's
    // own 10M/10M or 512k/2M too), download second. The profile's real reply, not its name (a "100MBPS" one gives 200)
    function capOf(r) {
      const m = /^\s*([\d.,]+)\s*([kmg])?\s*\/\s*([\d.,]+)\s*([kmg])?/i.exec(String(r.rateLimit || "")); if (!m) return null;
      const mb = (n, u) => Number(n.replace(",", ".")) * ({ k: 1e-3, g: 1e3 }[String(u || "m").toLowerCase()] ?? 1);
      return { up: mb(m[1], m[2]), down: mb(m[3], m[4]) };
    }
    function triageRead(r, f, t, p, due, now = Date.now()) {
      const kak = `Kak ${titleCase(String(r.nama || r.username).split(/\s+/).slice(0, 2).join(" "))}`, area = r.desa ? titleCase(r.desa.trim()) : "Anda";
      const say = (tone, kind, cause, step, reply, waiting = false) => ({ tone, kind, cause, step, reply, waiting });
      const rate = t?.rate || null, plan = t?.plan || 0, pct = rate && plan ? rate.down / (plan * 1e6) : null;
      const pathNet = p?.v[0] === "net", pathFull = p?.v[0] === "warn" && / is full /.test(p.v[1]);
      const AREA = `Mohon maaf ${kak}, saat ini sedang ada gangguan jaringan di area ${area}. Tim teknisi kami sedang menanganinya dan kami kabari kembali setelah normal. Terima kasih atas kesabarannya.`;
      if (r.isolir) {
        const owed = due?.ok && due.jumlahTagihan ? ` (${due.jumlahTagihan} tagihan, Rp ${Number(due.totalTunggakan || 0).toLocaleString("id-ID")})` : "";
        return say("iso", "Isolir", `Cut off for the bill${owed ? `: ${due.jumlahTagihan} overdue` : ""}, not a network fault.`, "Confirm the payment, or mark it paid with Pay.",
          `${kak}, layanan internet sedang terisolir karena ada tagihan yang belum terbayar${owed}. Setelah pembayaran, layanan akan aktif kembali. Terima kasih.`);
      }
      if (!f.online) {
        if (pathNet) return say("net", "Down · area outage", p.v[1], "Send the outage notice to the area (Outage radar → report) and dispatch to that link or router.", AREA);
        if (f.v[0] === "net") return say("net", "Down · area outage", f.v[1], "Send the outage notice to the area and dispatch to the port or FAT.", AREA);
        if (f.v[0] === "cut") return say("cut", "Down · their cable", f.v[1], "Schedule a technician for the drop cable or connector at the house.",
          `Mohon maaf ${kak}, dari pantauan kami ada kendala pada kabel menuju rumah ${kak}. Kami jadwalkan teknisi untuk pengecekan. Terima kasih.`);
        return say("off", "Down · their modem", f.v[1], "Ask whether the modem is on and which lights show (a red LOS is the cable), then a restart.",
          `${kak}, modem ${kak} terpantau offline dari sisi kami, sementara jaringan di area ${area} normal. Mohon cek apakah modem menyala dan lampu apa saja yang menyala (apakah ada lampu LOS merah?). Coba cabut listrik modem 10 detik lalu nyalakan lagi, lalu kabari kami ya.`);
      }
      if (pathFull) return say("warn", "Slow · the area is busy", p.v[1], "Not their line: tell them it's peak time in their area, and log the link for more capacity.",
        `Mohon maaf ${kak}, saat ini jalur jaringan di area ${area} sedang padat sehingga kecepatan bisa menurun di jam sibuk. Tim kami sedang menanganinya. Terima kasih atas pengertiannya.`);
      // RADIUS gives the session less than the plan: the isolir profile while the ERP has them paid, or a cap well under
      // the plan's speed. A wrong profile, not the network; nothing readable, nothing said
      const cap = capOf(r), mbps = (x) => String(+x.toFixed(1)).replace(".", ",");
      const FIX = "Fix the PPPoE profile / rate-limit in RADIUS, then reconnect the session.";
      if (/isolir/i.test(r.groupname || "")) return say("warn", "Slow · on the isolir profile", `Not isolir in the ERP, but RADIUS gives the session the ${r.groupname} profile${cap ? ` (${mbps(cap.down)} Mbps)` : ""}${plan ? ` instead of the ${plan} Mbps plan` : ""}.`, FIX,
        `Mohon maaf ${kak}, dari pengecekan kami pengaturan akun internet ${kak} belum sesuai paket. Kami perbaiki sekarang; setelah itu koneksi akan tersambung ulang sebentar. Terima kasih.`);
      if (cap && plan && cap.down < plan * 0.8) return say("warn", "Slow · speed cap below the plan", `RADIUS caps the session at ${mbps(cap.down)} Mbps down${r.groupname ? ` (profile ${r.groupname})` : ""}, but the plan is ${plan} Mbps.`, FIX,
        `Mohon maaf ${kak}, dari pengecekan kami kecepatan akun ${kak} masih dibatasi ${mbps(cap.down)} Mbps, belum sesuai paket ${plan} Mbps. Kami perbaiki sekarang; setelah itu koneksi akan tersambung ulang sebentar. Terima kasih.`);
      if (pct != null && pct >= 0.85) return say("warn", "Slow · their line is full", `Using ${Math.round(pct * 100)}% of the ${plan} Mbps plan right now: their own use fills it.`, "Fewer downloads or devices at once, or a bigger plan.",
        `${kak}, dari pantauan kami pemakaian internet ${kak} saat ini sedang penuh (sekitar ${bits(rate.down)} dari paket ${plan} Mbps), sehingga terasa lambat. Biasanya karena streaming, download, atau banyak perangkat sekaligus. Jika sering terjadi, ${kak} bisa upgrade paket.`);
      if (f.v[0] === "warn") return say("warn", "Unstable", f.v[1], "Check the modem's power first (loose socket, shared power strip), then the connector.",
        `${kak}, koneksi ${kak} terpantau sering putus-sambung. Mohon pastikan listrik modem stabil (colokan tidak longgar, tidak berbagi terminal dengan alat lain). Jika masih terjadi, kami jadwalkan teknisi untuk pengecekan.`);
      if (rate && rate.down < 50000) return say("off", "Slow · WiFi or devices", `Online and the way up${p?.house === false ? " from their router" : ""} is clear, but almost no traffic reaches the modem.${p?.house === false ? " The way from their router to the house isn't checked: their modem wasn't found." : ""}`, "A modem restart; their device near the modem; 5 GHz WiFi if they have it.",
        `${kak}, koneksi internet sampai ke modem ${kak} normal dari sisi kami. Mohon coba restart modem (cabut listrik 10 detik lalu nyalakan lagi) dan gunakan perangkat di dekat modem. Jika masih lambat, kabari kami ya.`);
      // a peak counts when it's the busy hour now (or the hour around it); otherwise it's a note on a clear line
      const hr = new Date(now).getHours(), inHour = (x) => !x.hrs?.length || x.hrs.some((h) => Math.abs(h - hr) <= 1 || Math.abs(h - hr) === 23);
      const pk = (p?.peaks || []).find(inHour), later = !pk && p?.peaks?.[0];
      if (pk) return say("warn", "Slow at peak hours", `Fine right now, but ${pk.say}: if it's slow mostly then, that's the cause.`,
        pk.up ? "Not their line: the network's upstream fills up at busy hours (the NOC's Bandwidth page has it); tell them it's the busy hours." : "Not their line: log the link for more capacity; tell them it's the busy hours in their area.",
        `${kak}, dari sisi kami koneksi ${kak} normal. Namun jalur jaringan ${pk.up ? "kami" : `di area ${area}`} memang sering padat pada jam ${pk.span} sehingga kecepatan bisa menurun di jam tersebut. Tim kami sedang menanganinya. Terima kasih atas pengertiannya.`);
      const also = later ? ` Later: ${later.say}.` : "";
      const CLEAR = `${kak}, dari sisi kami koneksi ${kak} normal dan jaringan di area ${area} lancar. Boleh dibantu kirim screenshot speedtest di dekat modem, dan perangkat mana yang terasa lambat?`;
      // their modem wasn't found: "fine" only covers the way from their router up, not the OLT, PON port or fibre signal
      const blind = p?.house === false, open = blind ? " The way from their router to the house isn't checked: their modem wasn't found." : "";
      const find = blind ? "Find their modem by serial in Modem / Search to check the fibre signal and PON port; " : "";
      if (!rate) return say("ok", "Online", `Online and steady${p && p.v[0] === "ok" ? `, the way up${blind ? " from their router" : ""} clear` : ""}; the traffic reading comes with the next 5-minute report.${also}${open}`, `${find}${blind ? "a" : "A"}sk for a speed test near the modem meanwhile.`, CLEAR, true);
      return say("ok", "Line is fine", `Online, steady, the way up${blind ? " from their router" : ""} clear${pct != null ? `, using ${Math.round(pct * 100)}% of the plan` : ""}.${also}${open}`, `${find}${blind ? "then" : "Most likely"} WiFi or one device: a speed test near the modem tells which.`, CLEAR);
    }
    async function triageLoad(r, fresh) {
      await Promise.all([onts ? 0 : ontIndex().catch(() => {}), acs ? 0 : acsIndex().catch(() => {})]);
      const kept = hist.get(r.username);
      const d = !fresh && kept && Date.now() - kept.at < 2 * 60000 ? kept.d : await forensicLoad(r).then((x) => { hist.set(r.username, { at: Date.now(), d: x }); return x; });
      const [t, p] = await Promise.all([trafficRead(r, false).catch(() => null), pathFor(r).catch(() => null)]);
      return triageRead(r, forensicRead(r, d), t, p, d.due);
    }
    function answerBox(r) {
      const box = el("div", "near hist answer rise"); box.style.setProperty("--i", "1");
      const head = () => { const e = el("div", "eyebrow"); e.style.margin = "0 0 8px"; e.append("Answer"); return e; };
      let timer = null, polls = 0;
      const show = (a) => {
        const v = el("div", `verdict ${a.tone}`); v.append(el("b", null, a.kind), el("span", null, a.cause));
        const reply = el("blockquote", "reply", a.reply), acts = el("div", "actions"), c = el("button", "btn", "Copy reply"); c.type = "button"; c.onclick = () => copy(a.reply, c); acts.append(c);
        box.replaceChildren(head(), v, el("p", "step", `Next: ${a.step}`), reply, acts, ...(a.waiting ? [el("p", "note ld", "Watching for the traffic reading…")] : []));
      };
      const poll = async () => {
        if (!box.isConnected && polls) return clearInterval(timer);
        polls++; try { show(await triageLoad(r, false)); } catch (e) { box.replaceChildren(head(), el("p", "note late", e.message)); }
        if (polls > 10) clearInterval(timer);
      };
      box.append(head(), el("p", "note ld", "Reading the line, its traffic and the way up…"));
      setTimeout(() => { poll(); timer = setInterval(poll, 30000); }, 0);
      return box;
    }

    // ---- Jam jaga: the two NOC & CS sanctions (from 1 Dec 2026), watched ----
    // 1. A customer's WhatsApp left over 30 minutes without a reply: the chats where the customer wrote last (the Inbox WA's
    //    own "belum dibalas" filter) from the last 12 hours, the longest waiting first, each with the time LEFT before 30
    //    minutes: neutral, amber from 15 minutes, red from 25. A pill beside the Dock's button shows how many wait and the
    //    time left on the oldest (a click opens that chat); from 25 minutes it pulses and the tab's title and icon carry it
    //    too, so it shows from other tabs. One chime per chat at 20 minutes (one tab chimes). Only the chat list is read.
    // 2. A disturbance handled without a ticket: today's customers who wrote on WhatsApp, and those the Dock did something
    //    for (Putus sesi, reboot, WiFi…), with no ticket from the last 24 hours and none open. Those with a sign of trouble
    //    (a Dock action, or offline now) come first with "Open ticket"; chat-only ones are folded. A lookup that failed is
    //    listed as not checked (never dropped), "Not a disturbance" can be undone, and the hidden ones are listed.
    const JG_SKIP = "erpDock.jgSkip", JG_CHIMED = "erpDock.jgChimed", JG_LIMIT = 30, JG_CHECK = 120;
    const jg = { wa: null, waAt: 0, waErr: "", all: null, tix: new Map(), tixAt: 0, fail: new Set(), cand: null, total: 0, checkedAt: 0, loading: false, undo: null };
    const jgName = (c) => c.nama_terdaftar || c.nama_kontak || c.wa_id || "?";
    const jgMin = (t) => Math.max(0, Math.floor((Date.now() - t) / 60000));
    const jgDur = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`); // to the minute: the 30-minute rule needs it
    const jgLeft = (m) => (m < JG_LIMIT ? `${JG_LIMIT - m} min left` : `${jgDur(m - JG_LIMIT)} over`);
    const jgLevel = (m) => (m >= 25 ? "late" : m >= 15 ? "warn" : "wait");
    const jgToday = () => new Date().toDateString();
    async function jgWa() {
      try {
        const [a, b] = await Promise.all([api("/api/wa/inbox?saring=belum_dibalas&limit=100"), api("/api/wa/inbox?limit=100")]);
        const since = Date.now() - 12 * 3600000;
        // a chat marked Selesai whose last message (an "ok", a thank-you) staff has already read counts as handled; a new
        // message on a closed chat that nobody has read yet still shows, and Baru / Ditangani show until they get a reply
        jg.wa = (a.percakapan || []).map((c) => ({ id: c.id, name: jgName(c), wa: c.wa_id, desa: c.area_desa || "", status: c.status, doc: c.customer_fs_id || "",
            at: Date.parse(c.pesan_terakhir_pada) || 0, read: Date.parse(c.dibaca_staf_pada) || 0 }))
          .filter((c) => c.at > since && !(c.status === "selesai" && c.read >= c.at)).sort((x, y) => x.at - y.at);
        jg.all = b.percakapan || []; jg.waAt = Date.now(); jg.waErr = "";
      } catch (err) { jg.waErr = err.message; jg.waAt = Date.now(); }
      jgPill(); jgChime();
      if (view.mode === "jaga") drawBody();
    }
    // ---- the alarm: a pill beside the Dock's button, and the tab's title and icon from 25 minutes ----
    let jgTitle = null, jgIcon = null;
    function jgPill() {
      const w = jg.wa || [], sig = (jg.cand || []).filter((c) => c.sig).length;
      let p = document.querySelector(".jg-pill");
      if (!w.length && !sig) { p?.remove(); document.querySelector(".jg-say")?.remove(); jgTab(null); return; }
      if (!p) { p = el("button", "jg-pill"); p.type = "button"; document.body.append(p); }
      // a screen reader hears the pill only when what it says changes (a new chat, a new level), not its clock every 30 s
      let say = document.querySelector(".jg-say");
      if (!say) { say = el("div", "jg-say"); say.setAttribute("role", "status"); say.setAttribute("aria-live", "polite"); document.body.append(say); }
      const m = w.length ? jgMin(w[0].at) : 0, lv = w.length ? jgLevel(m) : "calm";
      p.className = `jg-pill ${lv}`;
      p.replaceChildren(...(w.length ? [el("b", null, `${w.length} chat`), el("span", null, jgLeft(m))] : []), ...(sig ? [el("span", "sub", `${sig} no ticket`)] : []));
      p.title = w.length ? `${w.length} WhatsApp chat${w.length > 1 ? "s" : ""} waiting for a reply; the oldest ${jgDur(m)} (limit ${JG_LIMIT} min). Click to open them all (tabs, oldest first).` : `${sig} customer${sig > 1 ? "s" : ""} with signs of a disturbance and no ticket yet`;
      p.setAttribute("aria-label", p.title);
      const news = w.length ? `${w.length} chat${w.length > 1 ? "s" : ""} waiting for a reply${lv === "late" ? ", past the limit" : lv === "warn" ? ", near the limit" : ""}` : `${sig} customer${sig > 1 ? "s" : ""} without a ticket`;
      if (say.dataset.k !== `${w.length}|${lv}|${sig}`) { say.dataset.k = `${w.length}|${lv}|${sig}`; say.textContent = news; }
      p.onclick = () => (w.length ? chatOpenAll(w.map((c) => ({ id: c.id, name: titleCase(c.name) }))) : (open(), view.mode = "jaga", view.card = null, drawBody(), jgCandidates()));
      const f = document.querySelector(".erp-dock-fab")?.getBoundingClientRect();
      if (f && f.width) { p.style.right = `${Math.round(innerWidth - f.left + 10)}px`; p.style.bottom = `${Math.round(innerHeight - f.bottom + (f.height - 34) / 2)}px`; }
      else { p.style.right = "16px"; p.style.bottom = "16px"; }
      jgTab(w.length && m >= 25 ? `(${w.length}) ${jgLeft(m)}` : null);
    }
    // the tab's title and icon, while the oldest chat is past 25 minutes (left alone while the ERP's critical alarm is up)
    function jgTab(text) {
      if (document.querySelector('[data-layar-wajib][aria-label="Alarm insiden kritis"]')) return;
      const link = document.querySelector('link[rel~="icon"]');
      if (text) {
        const base = jgTitle ?? document.title.replace(/^\(\d+\) [^·]+ (left|over) · /, "");
        jgTitle = base; document.title = `${text} · ${base}`;
        if (link && jgIcon == null) { jgIcon = link.href; const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d");
          g.fillStyle = INK.canvas; g.beginPath(); g.arc(16, 16, 15, 0, 7); g.fill(); g.fillStyle = INK.red; g.beginPath(); g.arc(16, 16, 10, 0, 7); g.fill(); link.href = c.toDataURL(); }
      } else if (jgTitle != null) { document.title = jgTitle; jgTitle = null; if (link && jgIcon != null) { link.href = jgIcon; jgIcon = null; } }
    }
    function jgChime() {
      const due = (jg.wa || []).filter((c) => jgMin(c.at) >= 20 && jgMin(c.at) < JG_LIMIT); if (!due.length || !rawConnect) return;
      let kept = {}; try { kept = JSON.parse(localStorage.getItem(JG_CHIMED)) || {}; } catch {}
      for (const k in kept) if (Date.now() - kept[k] > 12 * 3600000) delete kept[k];
      const fresh = due.filter((c) => !kept[`${c.id}:${c.at}`]); if (!fresh.length) return;
      for (const c of fresh) kept[`${c.id}:${c.at}`] = Date.now(); try { localStorage.setItem(JG_CHIMED, JSON.stringify(kept)); } catch {}
      try { // three rising notes, louder than the alarm cue: it has to cut through a NOC room
        const ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume().catch(() => {});
        [[660, 0], [830, 0.2], [990, 0.4]].forEach(([hz, at]) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
          o.type = "triangle"; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
          rawConnect.call(o, g); rawConnect.call(g, ctx.destination); o.start(t); o.stop(t + 0.38); });
        setTimeout(() => ctx.close().catch(() => {}), 1400);
      } catch {}
    }
    // ---- who may need a ticket: WA today from a linked customer, and the Dock's own actions on a customer today ----
    async function jgCandidates(force) {
      if (jg.loading) return; jg.loading = true;
      try {
        await data().catch(() => {});
        if (!live) await liveSessions().catch(() => {});
        const t0 = new Date(new Date().setHours(0, 0, 0, 0)).getTime();
        const byDoc = new Map((customers || []).filter((r) => r.customerDocId).map((r) => [r.customerDocId, r]));
        const byUser = new Map((customers || []).map((r) => [String(r.username).toLowerCase(), r]));
        const cand = new Map(), add = (doc, r, why, at, acted) => { if (!doc) return; const c = cand.get(doc) || { doc, r, why: [], at, acted: false }; c.why.push(why); c.at = Math.max(c.at, at); c.acted ||= acted; cand.set(doc, c); };
        for (const c of jg.all || []) { const at = Date.parse(c.pesan_terakhir_pada) || 0; if (at < t0 || !c.customer_fs_id) continue;
          add(c.customer_fs_id, byDoc.get(c.customer_fs_id) || { nama: jgName(c), username: "", customerDocId: c.customer_fs_id }, `WA ${hhmm(at)}`, at, false); cand.get(c.customer_fs_id).chat = c.id; }
        for (const x of (await idbGet("shiftlog").catch(() => null)) || []) { if (x.t < t0 || !x.rujukan) continue;
          const r = byUser.get(String(x.rujukan).toLowerCase()); if (r?.customerDocId) add(r.customerDocId, r, `${x.teks.split(" ").slice(0, 3).join(" ")} ${hhmm(x.t)}`, x.t, true); }
        // their tickets (kept 5 minutes; "Check again" clears): a ticket from the last 24 hours, or any still open, covers them
        if (force || Date.now() - jg.tixAt > 5 * 60000) { jg.tix.clear(); jg.fail.clear(); jg.tixAt = Date.now(); }
        const need = [...cand.keys()].filter((d) => !jg.tix.has(d)).slice(0, JG_CHECK);
        for (let i = 0; i < need.length; i += 6) await Promise.all(need.slice(i, i + 6).map((d) =>
          api(`/api/pg-read/tickets?where=${encodeURIComponent(`customerId:${d}`)}&limit=5&orderBy=${encodeURIComponent("createdAt:desc")}`)
            .then((j) => { jg.fail.delete(d); jg.tix.set(d, (j.data || []).some((t) => /^(Terbuka|Sedang Diproses)$/.test(t.status) || Date.now() - tsMs(t.createdAt) < 24 * 3600000)); })
            .catch(() => jg.fail.add(d))));
        const skip = ls.get(JG_SKIP, {});
        jg.total = cand.size; jg.checkedAt = Date.now();
        jg.cand = [...cand.values()].filter((c) => jg.tix.get(c.doc) !== true && skip[c.doc] !== jgToday()).map((c) => {
          const s = c.r.username ? live?.by.get(String(c.r.username).toLowerCase()) : null;
          c.state = !c.r.username || !live ? "" : s ? "online" : "offline";
          c.unchecked = !jg.tix.has(c.doc); // not looked up (failed, or past the limit): shown, never dropped
          c.sig = c.acted || c.state === "offline"; return c; })
          .sort((a, b) => b.sig - a.sig || b.at - a.at);
        jg.hidden = [...cand.values()].filter((c) => skip[c.doc] === jgToday());
      } finally { jg.loading = false; }
      jgPill(); if (view.mode === "jaga") drawBody();
    }
    // ---- the view ----
    function jgChatRow(c) {
      const m = jgMin(c.at), lv = jgLevel(m), row = el("button", "item jg-chat"); row.type = "button"; row.title = "Open the chat here (this marks it read)";
      row.onclick = () => chatOpen(c.id, c.name);
      row.append(el("span", `jg-dot ${lv}`), el("span", "t", titleCase(c.name)), el("span", `r jg-left ${lv}`, `${jgDur(m)} · ${jgLeft(m)}`),
        el("span", "s", [c.wa, c.desa, c.status === "selesai" ? "a new message in a closed chat" : c.status].filter(Boolean).join(" · ")));
      return row;
    }
    function jgCandRow(c) {
      const r = c.r, box = el("div", `jg-cand${c.sig ? " sig" : ""}`), name = r.nama || r.username;
      const meta = [r.username, r.desa, c.state === "offline" ? "offline now" : c.state, ...c.why, c.unchecked ? "ticket not checked yet" : ""].filter(Boolean).join(" · ");
      const nm = el("div", "jg-name", titleCase(name)); nm.title = name; box.append(nm, el("div", "jg-meta", meta));
      const acts = el("div", "actions");
      const tk = el("button", `btn${c.sig ? " primary" : ""}`, "Open ticket"); tk.type = "button";
      tk.onclick = () => { jg.tix.delete(c.doc); openTicket(r, `Gangguan pelanggan ${name}${r.username ? ` (${r.username})` : ""}: `, "jaga"); };
      acts.append(tk);
      if (c.chat != null) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.onclick = () => chatOpen(c.chat, name); acts.append(ch); }
      else if (r.phone) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.onclick = () => chatWith(name, r.phone, ch); acts.append(ch); }
      if (r.username) { const card = el("button", "btn", "Card"); card.type = "button"; card.title = "Customer card in the Dock"; card.onclick = () => { view.mode = null; view.card = r; view.sel = 0; remember(r); draw(); }; acts.append(card); }
      const no = el("button", "btn jg-quiet", "Not a disturbance"); no.type = "button"; no.title = "Hide for today (can be undone)";
      no.onclick = () => { const k = ls.get(JG_SKIP, {}); for (const x in k) if (k[x] !== jgToday()) delete k[x]; k[c.doc] = jgToday(); ls.set(JG_SKIP, k);
        jg.cand = jg.cand.filter((x) => x !== c); (jg.hidden ||= []).push(c); jg.undo = { c, until: Date.now() + 8000 }; jgPill(); drawBody();
        setTimeout(() => { if (jg.undo?.c === c && Date.now() >= jg.undo.until) { jg.undo = null; if (view.mode === "jaga") drawBody(); } }, 8100); };
      acts.append(no); box.append(acts); return box;
    }
    function jgUnhide(c) { const k = ls.get(JG_SKIP, {}); delete k[c.doc]; ls.set(JG_SKIP, k); jg.hidden = (jg.hidden || []).filter((x) => x !== c); jg.cand = [...(jg.cand || []), c].sort((a, b) => b.sig - a.sig || b.at - a.at); jg.undo = null; jgPill(); drawBody(); }
    function jagaView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Jam jaga");
      const tools = el("div", "tools");
      const when = el("span", "jg-when", jg.waAt ? `checked ${hhmm(Math.min(jg.waAt, jg.checkedAt || jg.waAt))}` : "");
      const again = el("button", "btn", "Check again"); again.type = "button"; again.onclick = () => { again.disabled = true; again.textContent = "Checking…"; jgWa().then(() => jgCandidates(true)); };
      const inbox = el("a", "jg-link", "Inbox WA ↗"); inbox.href = "/wa/inbox";
      tools.append(when, again, inbox); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      // 1. waiting for a reply
      const s1 = el("div", "near"), h1 = el("div", "eyebrow"); h1.style.margin = "0 0 6px"; h1.append("Waiting for a reply", el("b", null, ` · limit ${JG_LIMIT} min`));
      const key = el("div", "jg-key"); key.append(el("span", "jg-dot warn"), "15 min", el("span", "jg-dot late"), "25 min");
      const hr = el("div", "jg-headrow"); hr.append(h1, key); s1.append(hr);
      if (!jg.wa) s1.append(el("p", jg.waErr ? "note late" : "note ld", jg.waErr ? `Inbox WA didn't answer: ${jg.waErr}` : "Membaca Inbox WA…"));
      if (!jg.wa && !jg.waAt) jgWa();
      else if (jg.wa && !jg.wa.length) s1.append(el("p", "note", "Nobody waiting: every customer chat from the last 12 hours has a reply."));
      else if (jg.wa) for (const c of jg.wa) s1.append(jgChatRow(c));
      out.push(s1);
      // 2. disturbances without a ticket
      const s2 = el("div", "near"), h2 = el("div", "eyebrow"); h2.style.margin = "0 0 4px"; h2.append("Today, no ticket yet");
      s2.append(h2, el("p", "note", "A disturbance needs a ticket. Anything else: mark it Not a disturbance."));
      if (jg.undo && Date.now() < jg.undo.until) { const u = el("div", "jg-undo"), b = el("button", "btn", "Undo"); b.type = "button"; b.onclick = () => jgUnhide(jg.undo.c);
        u.append(el("span", null, `${titleCase(jg.undo.c.r.nama || jg.undo.c.r.username)} hidden for today.`), b); s2.append(u); }
      if (!jg.cand) { s2.append(el("p", "note ld", "Checking their tickets…")); if (jg.wa && !jg.loading) jgCandidates(); }
      else {
        const sig = jg.cand.filter((c) => c.sig), chat = jg.cand.filter((c) => !c.sig), bad = jg.cand.filter((c) => c.unchecked).length;
        if (bad) { const w = el("div", "jg-warn"), b = el("button", "btn", "Try again"); b.type = "button"; b.onclick = () => { b.disabled = true; jgCandidates(true); };
          w.append(el("span", null, `${bad} customer${bad > 1 ? "s" : ""} whose tickets couldn't be checked${jg.total > JG_CHECK ? ` (${JG_CHECK} of ${jg.total} checked)` : ""}; they stay listed.`), b); s2.append(w); }
        if (!jg.cand.length) s2.append(el("p", "note", "Everyone has a ticket."));
        if (sig.length) { s2.append(el("div", "jg-group", `Signs of a disturbance · ${sig.length}`)); for (const c of sig) s2.append(jgCandRow(c)); }
        else if (jg.cand.length) s2.append(el("p", "note", "Nobody shows signs of a disturbance (a Dock action, or offline now)."));
        if (chat.length) { const d = el("details", "jg-fold"); d.append(el("summary", null, `Chat only · ${chat.length}`)); for (const c of chat) d.append(jgCandRow(c)); s2.append(d); }
      }
      if (jg.hidden?.length) { const d = el("details", "jg-fold"); d.append(el("summary", null, `Hidden today · ${jg.hidden.length}`));
        for (const c of jg.hidden) { const row = el("div", "jg-hidden"), b = el("button", "btn", "Show again"); b.type = "button"; b.onclick = () => jgUnhide(c); row.append(el("span", null, titleCase(c.r.nama || c.r.username)), b); d.append(row); }
        s2.append(d); }
      out.push(s2);
      return out;
    }
    function jagaItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      const w = jg.wa || [], m = w.length ? jgMin(w[0].at) : 0, sig = (jg.cand || []).filter((c) => c.sig).length;
      b.append(el("span", `jg-dot ${w.length ? jgLevel(m) : sig ? "warn" : jg.wa ? "clear" : "wait"}`), el("span", "t", "Jam jaga"),
        el("span", "r", jg.wa ? (w.length ? `${w.length} chat · ${jgLeft(m)}` : "chats done") + (jg.cand ? ` · ${sig} no ticket` : "") : "WA + tickets"),
        el("span", "s", `Chats waiting for a reply (limit ${JG_LIMIT} min) and today's disturbances without a ticket`));
      b.onclick = () => { view.mode = "jaga"; view.card = null; drawBody(); jgCandidates(); };
      return b;
    }
    setTimeout(jgWa, 8000); setInterval(jgWa, 60000);
    setTimeout(() => jgCandidates(), 20000); setInterval(() => { if (!document.hidden) jgCandidates(); }, 5 * 60000); // the pill's "no ticket" count
    setInterval(jgPill, 30000); addEventListener("resize", jgPill); // the time left ticks between readings
    { const css = document.createElement("style"); css.id = "erp-jg"; css.textContent = `
      .jg-pill { position: fixed; z-index: 2147483001; height: 34px; display: inline-flex; align-items: center; gap: 8px; padding: 0 12px; border-radius: 17px; cursor: pointer;
        font: 500 13px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; white-space: nowrap; border: 1px solid var(--edge);
        background: var(--raised); color: var(--paper); box-shadow: 0 6px 18px -4px rgba(0,0,0,.55); }
      .jg-pill b { font-weight: 700; } .jg-pill .sub { color: var(--body); font-size: 12px; } .jg-pill b + span::before, .jg-pill span + .sub::before { content: "·"; margin-right: 8px; color: var(--muted); }
      .jg-pill.calm { background: #121516; } .jg-pill.warn { background: var(--amber); border-color: var(--amber); color: #1a1305; } .jg-pill.warn .sub, .jg-pill.warn b + span::before { color: #3d2d0b; }
      .jg-pill.late { background: #b81f12; border-color: var(--red); color: #fff; } .jg-pill.late .sub, .jg-pill.late b + span::before { color: #ffd9d4; }
      .jg-say { position: fixed; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .jg-pill:hover { filter: brightness(1.08); } .jg-pill:focus-visible { outline: 2px solid var(--bone); outline-offset: 3px; }
      @media (prefers-reduced-motion: no-preference) { .jg-pill.late { animation: jg-pulse 1.6s ease-in-out infinite; }
        @keyframes jg-pulse { 50% { box-shadow: 0 6px 18px -4px rgba(0,0,0,.55), 0 0 0 6px rgba(241,38,20,.28); } } }
      .erp-dock .jg-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; align-self: center; background: #5a5d5e; }
      .erp-dock .jg-dot.warn { background: var(--amber); } .erp-dock .jg-dot.late { background: var(--red); } .erp-dock .jg-dot.clear { background: var(--green); }
      .erp-dock .item.jg-chat .jg-dot { grid-row: 1 / span 2; }
      .erp-dock .jg-left { font-variant-numeric: tabular-nums; } .erp-dock .jg-left.warn { color: var(--amber); } .erp-dock .jg-left.late { color: #ff7a6b; font-weight: 600; }
      .erp-dock .jg-headrow { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
      .erp-dock .jg-key { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--muted); white-space: nowrap; } .erp-dock .jg-key .jg-dot + * { margin-right: 6px; }
      .erp-dock .jg-key .jg-dot { width: 7px; height: 7px; }
      .erp-dock .jg-when { font-size: 12px; color: var(--muted); align-self: center; font-variant-numeric: tabular-nums; }
      .erp-dock .jg-link { font-size: 12px; color: var(--body); align-self: center; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: var(--edge); }
      .erp-dock .jg-link:hover { color: var(--paper); }
      .erp-dock .jg-group { margin: 10px 0 2px; font-size: 12px; font-weight: 600; color: var(--paper); }
      .erp-dock .jg-cand { padding: 9px 0 10px; border-top: 1px solid var(--hair); }
      .erp-dock .jg-name { color: var(--paper); font-weight: 500; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erp-dock .jg-meta { color: var(--muted); font-size: 12px; margin: 2px 0 7px; }
      .erp-dock .jg-cand .actions { margin: 0; gap: 6px; } .erp-dock .jg-cand .btn { min-height: 32px; }
      .erp-dock .btn.jg-quiet { margin-left: auto; color: var(--muted); }
      .erp-dock .jg-fold { margin-top: 10px; border-top: 1px solid var(--hair); padding-top: 8px; }
      .erp-dock .jg-fold > summary { cursor: pointer; font-size: 12px; font-weight: 600; color: var(--body); padding: 4px 0; list-style-position: inside; }
      .erp-dock .jg-fold > summary:focus-visible { outline: 2px solid var(--bone); outline-offset: 2px; border-radius: 4px; }
      .erp-dock .jg-fold .jg-cand:first-of-type { border-top: 0; }
      .erp-dock .jg-hidden { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 0; color: var(--body); font-size: 13px; }
      .erp-dock .jg-undo, .erp-dock .jg-warn { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 6px 0; padding: 8px 10px; border-radius: 8px; font-size: 12.5px; }
      .erp-dock .jg-undo { background: var(--raised); color: var(--paper); } .erp-dock .jg-warn { background: rgba(224,178,82,.12); color: #f0d49a; }
      .erp-dock .back:focus-visible { outline: 2px solid var(--bone); outline-offset: 2px; border-radius: 4px; }`;
      (document.head || document.documentElement).append(css); }
    // ---- Chat: Inbox WA conversations in one window in the middle of the screen, opened from the Dock ----
    // Jam jaga's waiting chats, the customer card ("Chat"), Jam jaga's "no ticket yet" rows and Tiket NOC open a
    // conversation here without leaving the page. One window, as wide as the page's content (Papan Pengumuman's width),
    // centred; each open chat is a tab (up to five). Photos open full size on a click; videos, voice notes and documents
    // load on a click (play / save). Files go out by the attach button, by dragging them onto the window, or by pasting a
    // picture; each is shown first in a tray, then sent with the text as its caption. It uses Inbox WA's own calls: the
    // messages (read only), "dibaca" when a chat is shown (as opening it in Inbox WA does), "balas" and "kirim-media" to
    // send as you. Replies go without the ERP's greeting by default ("Tanpa salam", remembered). Outside WhatsApp's
    // 24-hour window a reply needs a paid template, so the window says so and links to Inbox WA instead of sending.
    const CH_SALAM = "erpDock.chatNoSalam"; // a new key, so everyone starts with the greeting on
    const IC = { // drawn icons (24 grid, stroke)
      clip: "M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7L10 17.7a1.7 1.7 0 0 1-2.4-2.4l8-8",
      out: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
      fold: "M5 12h14", x: "M6 6l12 12M18 6L6 18", play: "M8 5v14l11-7z", file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5",
      pin: "M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", send: "M4 12l16-8-6 16-3-7z",
    };
    const chw = { el: null, tabs: [], cur: null, min: false, timer: null }; // the window; tabs: [{ id, title, msgs, last, info, err, draft, files, busy }]
    const chatTime = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? hhmm(d) : d.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
    const noSalam = () => ls.get(CH_SALAM, false); // true = "Tanpa salam"; off by default: replies go with the ERP greeting
    async function chatFor(phone) { // a customer's chat id from their number (the Inbox WA's own search)
      const d = String(phone || "").replace(/\D/g, "").replace(/^0/, "62"); if (d.length < 9) return null;
      const j = await api(`/api/wa/inbox?cari=${encodeURIComponent(d)}&limit=5`).catch(() => null);
      return (j?.percakapan || []).find((c) => String(c.wa_id).replace(/\D/g, "") === d)?.id ?? null;
    }
    async function chatWith(name, phone, btn) {
      if (btn) { btn.disabled = true; btn.textContent = "Finding the chat…"; }
      const id = await chatFor(phone);
      if (btn) { btn.disabled = false; btn.textContent = id == null ? "No WA chat" : "Chat"; }
      if (id != null) chatOpen(id, name);
    }
    const chatTab = () => chw.tabs.find((t) => t.id === chw.cur);
    const chatWaits = (id) => (typeof jg === "object" && jg.wa || []).find((x) => x.id === id); // still waiting for a reply?
    // Five tabs at most. A new chat takes the place of one already answered, never one still waiting: the oldest waiting
    // chat is the most urgent one. Only when all five wait does the one waiting least give way (its draft is kept).
    function chatRoom(keep = []) {
      while (chw.tabs.length >= 5) {
        const free = chw.tabs.filter((t) => !keep.includes(t.id) && t.id !== chw.cur);
        const pool = free.length ? free : chw.tabs.filter((t) => !keep.includes(t.id));
        if (!pool.length) return;
        const done = pool.filter((t) => !chatWaits(t.id)), quiet = done.find((t) => !t.draft) || done[0];
        const least = quiet || pool.reduce((a, b) => (chatWaits(a.id).at >= chatWaits(b.id).at ? a : b)); // the newest wait
        if (least.draft) chatDrafts.set(least.id, least.draft);
        chw.tabs = chw.tabs.filter((t) => t !== least);
      }
    }
    // several at once (the pill: every chat waiting for a reply), as tabs; only the one on show is marked read
    function chatOpenAll(list) {
      const pick = list.slice(0, 5); if (!pick.length) return;
      for (const c of pick) if (!chw.tabs.some((x) => x.id === c.id)) { // in order, the oldest first
        chatRoom(pick.map((x) => x.id));
        const t = { id: c.id, title: c.name || "Chat", msgs: [], last: 0, info: null, err: "", draft: chatDrafts.get(c.id) || "", files: [], busy: false }; chw.tabs.push(t); chatLoad(t, true); }
      chatOpen(pick[0].id, pick[0].name);
    }
    function chatSwitch(id) { const t = chw.tabs.find((x) => x.id === id); if (!t || (chw.cur === id && !chw.min)) return; chw.cur = id; chw.min = false; chatDraw(); chatRead(t); }
    function chatOpen(id, title) {
      if (id == null) return;
      close(); // the Dock makes way
      let t = chw.tabs.find((x) => x.id === id);
      if (!t) { chatRoom([id]); t = { id, title: title || "Chat", msgs: [], last: 0, info: null, err: "", draft: chatDrafts.get(id) || "", files: [], busy: false }; chw.tabs.push(t); chatLoad(t, true); }
      chw.cur = id; chw.min = false;
      if (!chw.el) { chw.el = el("section", "erp-chat"); chw.el.setAttribute("role", "dialog"); chw.el.setAttribute("aria-label", "WhatsApp chats"); document.body.append(chw.el); chatDrop(); chatDrag(); }
      if (!chw.timer) chw.timer = setInterval(() => { if (!document.hidden) for (const x of chw.tabs) if (x.id === chw.cur || Date.now() % 20000 < 5000) chatLoad(x); }, 5000);
      chatDraw(); chatRead(t); setTimeout(() => chw.el && chatSize(), 400); // again once the Dock has closed and the page settled
    }
    // the whole window: every tab goes, each unsent reply kept for when that chat opens again; nothing else is shown or read
    function chatCloseAll() {
      for (const t of chw.tabs) if (t.draft) chatDrafts.set(t.id, t.draft); else chatDrafts.delete(t.id);
      chw.tabs = []; clearInterval(chw.timer); chw.timer = null; chw.el?.remove(); chw.el = null; chw.cur = null;
    }
    // one tab (its own ×, or a middle click): the next tab comes into view but isn't marked read until you pick it
    function chatCloseTab(id) {
      const gone = chw.tabs.find((x) => x.id === id); if (gone?.draft) chatDrafts.set(id, gone.draft); else chatDrafts.delete(id); // reopening brings an unsent reply back
      chw.tabs = chw.tabs.filter((x) => x.id !== id);
      if (!chw.tabs.length) { clearInterval(chw.timer); chw.timer = null; chw.el?.remove(); chw.el = null; chw.cur = null; return; }
      if (chw.cur === id) chw.cur = chw.tabs[chw.tabs.length - 1].id;
      chatDraw();
    }
    async function chatLoad(t, first) {
      try {
        const [d, m] = await Promise.all([api(`/api/wa/inbox/${t.id}/detail`), api(`/api/wa/inbox/${t.id}${!first && t.last ? `?since=${t.last}` : "?limit=50"}`)]);
        t.info = d.percakapan || t.info; t.err = "";
        const fresh = m.pesan || [];
        if (first || m.resync) t.msgs = fresh; else { const have = new Set(t.msgs.map((x) => x.id)); for (const x of fresh) if (!have.has(x.id)) t.msgs.push(x); }
        t.msgs = t.msgs.slice(-120); t.last = t.msgs.reduce((a, x) => Math.max(a, x.id), t.last);
        const newIn = !first && fresh.some((x) => x.arah === "masuk");
        if (first || fresh.length || m.resync) { chatDrawTabs(); if (t.id === chw.cur) { chatDrawBody(); if (first) chatDrawFoot(); } if (newIn && t.id === chw.cur && !chw.min) chatRead(t); }
        else if (t.id === chw.cur) chatSub();
      } catch (err) { t.err = err.message; if (t.id === chw.cur) chatDrawBody(); }
    }
    const chatRead = (t) => { if (t && !chw.min && t.id === chw.cur) api(`/api/wa/inbox/${t.id}/dibaca`, {}).then(() => { if (typeof jgWa === "function") jgWa(); }).catch(() => {}); };
    const windowOpen = (t) => { const e = Date.parse(t.info?.jendela_sampai_pada || ""); return e ? e > Date.now() : true; };
    // ---- moving it: drag the window by its top bar (a tab too, once it has moved a few pixels); the spot is kept for
    // next time, double-click the bar to put it back in the middle. Esc closes the chat on show (its unsent reply is kept). ----
    const CH_POS = "erpDock.chatPos", chatDrafts = new Map();
    function chatPlace() {
      const e = chw.el; if (!e) return;
      const p = ls.get(CH_POS, null);
      if (!p || chw.min) { e.classList.remove("moved"); e.style.left = e.style.top = e.style.transform = ""; return; }
      const r = e.getBoundingClientRect(), w = r.width || 760, h = r.height || 400;
      const x = Math.min(Math.max(8 - w + 120, p.x), innerWidth - 120), y = Math.min(Math.max(8, p.y), innerHeight - 48); // a handle always stays on screen
      e.classList.add("moved"); e.style.transform = "none"; e.style.left = `${Math.round(x)}px`; e.style.top = `${Math.round(y)}px`; void h;
    }
    function chatDrag() {
      const e = chw.el; let start = null, moved = false;
      e.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0 || !ev.target.closest(".ch-head") || ev.target.closest(".ch-tools") || chw.min) return;
        const r = e.getBoundingClientRect(); start = { x: ev.clientX, y: ev.clientY, left: r.left, top: r.top, id: ev.pointerId }; moved = false;
      });
      e.addEventListener("pointermove", (ev) => {
        if (!start || ev.pointerId !== start.id) return;
        const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        if (!moved) { moved = true; e.classList.add("dragging-win"); try { e.setPointerCapture(ev.pointerId); } catch {} }
        ls.set(CH_POS, { x: start.left + dx, y: start.top + dy }); chatPlace();
      });
      const end = () => { if (!start) return; start = null; e.classList.remove("dragging-win"); if (moved) setTimeout(() => { moved = false; }, 0); };
      e.addEventListener("pointerup", end); e.addEventListener("pointercancel", end);
      e.addEventListener("click", (ev) => { if (moved) { ev.stopPropagation(); ev.preventDefault(); } }, true); // a drag that began on a tab isn't a click
      e.addEventListener("dblclick", (ev) => { if (ev.target.closest(".ch-head") && !ev.target.closest(".ch-tools")) { ls.set(CH_POS, null); chatPlace(); } });
    }
    addEventListener("keydown", (ev) => { // Alt+↑ / Alt+↓ move between the chat tabs (Alt+← and Alt+1… are Firefox's own Back and tab keys)
      if (!chw.el || chw.min || !ev.altKey || ev.ctrlKey || ev.metaKey || chw.tabs.length < 2) return;
      const i = chw.tabs.findIndex((x) => x.id === chw.cur); let to = -1;
      if (ev.key === "ArrowDown") to = (i + 1) % chw.tabs.length; else if (ev.key === "ArrowUp") to = (i - 1 + chw.tabs.length) % chw.tabs.length;
      if (to < 0) return; ev.preventDefault(); ev.stopPropagation(); chatSwitch(chw.tabs[to].id);
    }, true);
    // the waiting marks on the tabs follow Jam jaga's readings
    setInterval(() => { if (chw.el && !chw.min) chatDrawTabs(); }, 30000);
    addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || !chw.el || chw.min || ev.defaultPrevented || document.querySelector(".ch-lightbox")) return;
      const a = document.activeElement; if (a && a !== document.body && !chw.el.contains(a)) return; // typing somewhere else on the page: not ours
      ev.preventDefault(); ev.stopPropagation(); chatCloseAll();
    }, true);
    // the window: centred, the width of the page's content (Papan Pengumuman) and never narrower than 760 px
    function chatSize() {
      const main = document.querySelector("main"), wide = (sel) => main && [...main.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().width > 600);
      const card = wide("[class*='border-l-amber-500']") || wide(".rounded-lg, .rounded-xl");
      const want = card ? card.getBoundingClientRect().width : main ? main.getBoundingClientRect().width - 48 : 1100;
      chw.el.style.width = `${Math.round(Math.min(Math.max(760, want), innerWidth - 24))}px`;
    }
    function chatDraw() {
      if (!chw.el) return;
      chw.el.classList.toggle("min", chw.min); chatSize(); chatPlace();
      const head = el("header", "ch-head"); head.append(el("div", "ch-tabs"));
      const tools = el("div", "ch-tools"), t = chatTab();
      const erp = el("a"); erp.href = `/wa/inbox?c=${t?.id ?? ""}`; erp.title = "Open in Inbox WA"; erp.setAttribute("aria-label", "Open in Inbox WA"); erp.append(svg(IC.out));
      const fold = el("button"); fold.type = "button"; fold.title = chw.min ? "Open" : "Fold"; fold.setAttribute("aria-label", fold.title); fold.append(svg(IC.fold));
      fold.onclick = () => { chw.min = !chw.min; chatDraw(); if (!chw.min) chatRead(chatTab()); };
      const x = el("button"); x.type = "button"; x.title = "Close all chats (Esc)"; x.setAttribute("aria-label", "Close all chats"); x.append(svg(IC.x)); x.onclick = () => chatCloseAll();
      tools.append(erp, fold, x); head.append(tools);
      chw.el.replaceChildren(head, el("div", "ch-body"), el("footer", "ch-foot"), el("div", "ch-drop", "Drop to attach"));
      chatDrawTabs(); if (!chw.min) { chatDrawBody(); chatDrawFoot(); }
    }
    function chatDrawTabs() {
      const box = chw.el?.querySelector(".ch-tabs"); if (!box) return;
      box.replaceChildren(...chw.tabs.map((t) => {
        const b = el("button", `ch-tab${t.id === chw.cur ? " on" : ""}`); b.type = "button"; b.setAttribute("aria-pressed", String(t.id === chw.cur));
        const w = chatWaits(t.id), m = w ? jgMin(w.at) : null;
        const top = el("span", "ch-tabtop"); if (w) top.append(el("i", `ch-wait ${jgLevel(m)}`));
        top.append(el("b", null, t.info ? (t.info.nama_terdaftar || t.info.nama_kontak || t.title) : t.title)); if (w) top.append(el("span", `ch-left ${jgLevel(m)}`, jgLeft(m)));
        b.append(top, el("span", "ch-sub", "")); b.title = "Alt+↑ / Alt+↓ switch chats";
        b.onclick = () => chatSwitch(t.id);
        b.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); chatCloseTab(t.id); } }; // middle click: close this one
        const x = el("span", "ch-tabx"); x.setAttribute("role", "button"); x.tabIndex = 0; x.title = "Close this chat"; x.setAttribute("aria-label", `Close ${t.title}`); x.append(svg(IC.x));
        x.onclick = (e) => { e.stopPropagation(); chatCloseTab(t.id); }; x.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); chatCloseTab(t.id); } };
        b.append(x);
        return b; }));
      const more = (typeof jg === "object" && jg.wa || []).filter((w) => !chw.tabs.some((t) => t.id === w.id)); // waiting, not open here
      if (more.length) {
        const b = el("button", "ch-more", `+${more.length} waiting`); b.type = "button";
        b.title = `${more.length} more chat${more.length > 1 ? "s" : ""} waiting for a reply. Click to open the oldest (in place of a tab already answered).`;
        b.onclick = () => chatOpen(more[0].id, titleCase(more[0].name || "Chat"));
        box.append(b);
      }
      chatSub();
    }
    function chatSub() {
      const subs = [...(chw.el?.querySelectorAll(".ch-tab .ch-sub") || [])];
      chw.tabs.forEach((t, i) => { const s = subs[i]; if (!s) return;
        const e = Date.parse(t.info?.jendela_sampai_pada || ""), left = e - Date.now();
        s.textContent = [t.info?.wa_id, t.info?.area_desa, e ? (left > 0 ? `free for ${Math.floor(left / 3600000)} h ${Math.floor((left % 3600000) / 60000)} min` : "24-hour window closed") : ""].filter(Boolean).join(" · "); });
    }
    function chatBubble(x) {
      const out = x.arah === "keluar", b = el("div", `ch-msg ${out ? "out" : "in"}${x.status === "gagal" ? " fail" : ""}`);
      if (out) b.append(el("span", "ch-who", x.pengirim === "ai" ? "AI" : "CS"));
      const loc = x.tipe === "location" && x.meta?.lokasi, media = /^(image|sticker|video|audio|document)$/.test(x.tipe) && (x.media_id || x.media_url);
      if (loc) { const a = el("a", "ch-loc"); a.href = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`; a.target = "_blank"; a.rel = "noreferrer"; a.append(svg(IC.pin), el("span", null, [loc.nama || "Shared location", loc.alamat].filter(Boolean).join(" · "))); b.append(a); }
      else if (media) b.append(chatMedia(x));
      if (x.body && x.tipe !== "location") b.append(el("div", "ch-text", x.body));
      if (!x.body && !loc && !media) b.append(el("em", null, `[${x.tipe || "pesan"}]`));
      b.append(el("span", "ch-time", `${chatTime(x.dibuat_pada)}${out && x.status ? ` · ${x.status}` : ""}`));
      return b;
    }
    // a message's file from Inbox WA (by the message's id), kept per message while the page is open
    const chatBlobs = new Map();
    const chatFile = (x) => chatBlobs.get(x.id) || chatBlobs.set(x.id, token().then((auth) => realFetch(`/api/wa/inbox/media/${x.id}`, { headers: { authorization: auth } }))
      .then(async (r) => { if (!r.ok) throw new Error(r.status === 404 ? "no longer on WhatsApp's server" : `HTTP ${r.status}`); return URL.createObjectURL(await r.blob()); })).get(x.id);
    function chatMedia(x) {
      if (/^(image|sticker)$/.test(x.tipe)) {
        const btn = el("button", "ch-img"); btn.type = "button"; btn.title = "View full size"; const img = el("img"); img.alt = x.body || "foto"; btn.append(img);
        chatFile(x).then((u) => { img.src = u; }).catch((e) => btn.replaceWith(el("em", null, `[foto: ${e.message}]`)));
        btn.onclick = () => chatFile(x).then((u) => chatLightbox(u, x.body)).catch(() => {}); return btn;
      }
      const label = x.tipe === "video" ? "Video" : x.tipe === "audio" ? "Voice note" : x.media_nama || "Document";
      const b = el("button", "ch-file"); b.type = "button"; b.append(svg(x.tipe === "document" ? IC.file : IC.play), el("span", null, label));
      b.title = x.tipe === "document" ? "Save the file" : "Load and play";
      b.onclick = () => {
        b.disabled = true; b.lastChild.textContent = `${label} · loading…`;
        chatFile(x).then((u) => {
          if (x.tipe === "document") { const a = el("a"); a.href = u; a.download = x.media_nama || "dokumen"; a.click(); b.disabled = false; b.lastChild.textContent = `${label} · saved`; return; }
          const m = el(x.tipe === "video" ? "video" : "audio"); m.src = u; m.controls = true; m.autoplay = true; b.replaceWith(m);
        }).catch((e) => { b.disabled = false; b.lastChild.textContent = `${label} · ${e.message}`; });
      };
      return b;
    }
    function chatLightbox(src, caption) {
      const lb = el("div", "ch-lightbox"); lb.setAttribute("role", "dialog"); lb.setAttribute("aria-label", "Photo");
      const img = el("img"); img.src = src; img.alt = caption || "foto"; lb.append(img); if (caption) lb.append(el("p", null, caption));
      const shut = () => { lb.remove(); removeEventListener("keydown", key, true); };
      const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); shut(); } };
      lb.onclick = shut; addEventListener("keydown", key, true); document.body.append(lb);
    }
    function chatDrawBody() {
      const body = chw.el?.querySelector(".ch-body"), t = chatTab(); if (!body || !t || chw.min) return;
      const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 80, out = [];
      if (t.err) out.push(el("p", "ch-note", `Inbox WA didn't answer: ${t.err}`));
      else if (!t.info) out.push(el("p", "ch-note", "Loading the chat…"));
      let day = "";
      for (const m of t.msgs) { const d = new Date(m.dibuat_pada).toDateString(); if (d !== day) { day = d; out.push(el("div", "ch-day", d === new Date().toDateString() ? "Today" : new Date(m.dibuat_pada).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "short" }))); } out.push(chatBubble(m)); }
      const first = !body.querySelector(".ch-msg"); body.replaceChildren(...out); chatSub();
      if (first || atEnd) { body.scrollTop = body.scrollHeight; setTimeout(() => { body.scrollTop = body.scrollHeight; }, 300); }
    }
    function chatDrawFoot() {
      const foot = chw.el?.querySelector(".ch-foot"), t = chatTab(); if (!foot || !t) return;
      if (t.info && !windowOpen(t)) { const p = el("p", "ch-note"), a = el("a", null, "Inbox WA"); a.href = `/wa/inbox?c=${t.id}`; p.append("The 24-hour window has closed: WhatsApp only allows a paid template now. Send it from ", a, "."); foot.replaceChildren(p); return; }
      const quick = el("div", "ch-quick"); let own = []; try { own = JSON.parse(localStorage.getItem(QUICK)) || []; } catch {}
      const ta = el("textarea"); ta.rows = 1; ta.placeholder = "Write a reply…   Enter sends · Shift+Enter new line · paste or drop a photo/file"; ta.value = t.draft; ta.setAttribute("aria-label", "Reply");
      ta.oninput = () => { t.draft = ta.value; };
      for (const [l, x] of [...QUICK_START, ...own]) { const q = el("button", null, l); q.type = "button"; q.title = x; q.onclick = () => { ta.value = t.draft = x; ta.focus(); }; quick.append(q); }
      const tray = el("div", "ch-tray");
      const drawTray = () => tray.replaceChildren(...t.files.map((f, i) => {
        const item = el("div", "ch-att");
        if (f.type.startsWith("image/")) { const im = el("img"); im.src = f.url ||= URL.createObjectURL(f); im.alt = ""; item.append(im); } else item.append(svg(IC.file));
        item.append(el("span", null, `${f.name} · ${(f.size / 1048576).toFixed(1).replace(".", ",")} MB`));
        const rm = el("button"); rm.type = "button"; rm.title = "Remove"; rm.setAttribute("aria-label", `Remove ${f.name}`); rm.append(svg(IC.x)); rm.onclick = () => { t.files.splice(i, 1); drawTray(); }; item.append(rm);
        return item; }));
      drawTray(); t.addFiles = (list) => { for (const f of list) if (f && f.size) t.files.push(f); drawTray(); ta.focus(); };
      ta.onpaste = (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); t.addFiles(fs); } };
      const pick = el("input"); pick.type = "file"; pick.multiple = true; pick.hidden = true; pick.onchange = () => { t.addFiles([...pick.files]); pick.value = ""; };
      const att = el("button", "ch-attach"); att.type = "button"; att.title = "Attach photo or file"; att.setAttribute("aria-label", "Attach photo or file"); att.append(svg(IC.clip)); att.onclick = () => pick.click();
      const row = el("div", "ch-row"), lab = el("label"), cb = el("input"); cb.type = "checkbox"; cb.checked = noSalam(); cb.onchange = () => ls.set(CH_SALAM, cb.checked); lab.append(cb, " Tanpa salam");
      const send = el("button", "ch-send"); send.type = "button"; send.append(svg(IC.send), el("span", null, "Send"));
      const status = el("span", "ch-status");
      const go = async () => {
        const text = ta.value.trim(); if ((!text && !t.files.length) || t.busy) return;
        t.busy = true; send.disabled = true; status.textContent = ""; status.className = "ch-status";
        try {
          const files = [...t.files];
          for (let i = 0; i < files.length; i++) { // each file; the text goes as the first one's caption
            status.textContent = `Sending ${files[i].name}…`;
            const fd = new FormData(); fd.append("file", files[i]); if (i === 0 && text) fd.append("caption", text);
            const auth = await token(), r = await realFetch(`/api/wa/inbox/${t.id}/kirim-media`, { method: "POST", headers: { authorization: auth }, body: fd });
            const j = await r.json().catch(() => ({})); if (!r.ok || j.success !== true) throw new Error(j.error || `HTTP ${r.status}`);
            t.files.splice(t.files.indexOf(files[i]), 1); drawTray();
          }
          if (text && !files.length) { status.textContent = "Sending…"; await api(`/api/wa/inbox/${t.id}/balas`, { text, tanpaSalam: noSalam(), tanpaTtd: false }); }
          ta.value = t.draft = ""; status.textContent = "Sent"; await chatLoad(t); if (typeof jgWa === "function") jgWa();
        } catch (err) { status.textContent = `Not sent: ${err.message}`; status.className = "ch-status bad"; }
        finally { t.busy = false; send.disabled = false; }
      };
      send.onclick = go; ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } };
      const compose = el("div", "ch-compose"); compose.append(att, ta, send);
      row.append(lab, status);
      foot.replaceChildren(quick, tray, compose, row, pick);
      setTimeout(() => ta.isConnected && ta.focus(), 0);
    }
    // drag files onto the window
    function chatDrop() {
      let depth = 0; const on = (v) => chw.el?.classList.toggle("dragging", v);
      const files = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
      chw.el.addEventListener("dragenter", (e) => { if (files(e)) { depth++; on(true); e.preventDefault(); } });
      chw.el.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
      chw.el.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; on(false); } });
      chw.el.addEventListener("drop", (e) => { depth = 0; on(false); const fs = [...(e.dataTransfer?.files || [])]; if (!fs.length) return; e.preventDefault();
        if (chw.min) { chw.min = false; chatDraw(); } const t = chatTab(); if (t && windowOpen(t)) t.addFiles?.(fs); });
    }
    addEventListener("resize", () => { if (chw.el) { chatSize(); chatPlace(); } });
    { const css = document.createElement("style"); css.id = "erp-chat"; css.textContent = `
      .erp-chat { --ch-bg: #0b0e10; --ch-raised: #12171a; --ch-line: #262a2c; --ch-text: var(--paper); --ch-dim: #9a9b99; --ch-bone: var(--bone);
        position: fixed; z-index: 2147483001; left: 50%; top: 50%; transform: translate(-50%, -50%); height: min(780px, calc(100vh - 48px));
        display: flex; flex-direction: column; background: var(--ch-bg); color: var(--ch-text); border: 1px solid var(--ch-line); border-radius: 14px;
        box-shadow: 0 24px 64px -12px rgba(0,0,0,.6), 0 2px 8px rgba(0,0,0,.35); font: 14px/1.45 system-ui, sans-serif; overflow: hidden; }
      .erp-chat.erp-chat.moved { animation: none !important; } .erp-chat .ch-head { cursor: grab; user-select: none; } .erp-chat.dragging-win, .erp-chat.dragging-win .ch-head, .erp-chat.dragging-win .ch-tab { cursor: grabbing; }
      .erp-chat.dragging-win { box-shadow: 0 32px 80px -12px rgba(0,0,0,.7), 0 2px 8px rgba(0,0,0,.35); }
      .erp-chat.min { top: auto; bottom: 16px; transform: translateX(-50%); height: auto; }
      .erp-chat ::selection { background: rgba(233,225,220,.28); }
      .erp-chat svg { width: 18px; height: 18px; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }
      .erp-chat .ch-head { display: flex; align-items: stretch; gap: 8px; padding: 6px 6px 0 6px; border-bottom: 1px solid var(--ch-line); background: var(--ch-raised); }
      .erp-chat .ch-tabs { flex: 1; min-width: 0; display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; }
      .erp-chat .ch-more { flex: none; align-self: center; margin-left: 6px; padding: 5px 10px; border: 1px solid var(--amber); border-radius: 8px; background: transparent; color: var(--amber); font: 600 12px/1.2 inherit; cursor: pointer; white-space: nowrap; }
      .erp-chat .ch-more:hover { background: rgba(224, 178, 82, .12); } .erp-chat .ch-more:focus-visible { outline: 2px solid var(--bone); outline-offset: 2px; }
      .erp-chat .ch-tab { position: relative; padding-right: 26px !important; } .erp-chat .ch-tabx { position: absolute; top: 6px; right: 5px; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 4px; color: var(--ch-dim); opacity: .55; cursor: pointer; }
      .erp-chat .ch-tabx svg { width: 12px; height: 12px; } .erp-chat .ch-tab:hover .ch-tabx, .erp-chat .ch-tab.on .ch-tabx { opacity: 1; } .erp-chat .ch-tabx:hover { background: var(--ch-line); color: var(--ch-text); } .erp-chat .ch-tabx:focus-visible { outline: 2px solid var(--bone); opacity: 1; }
      .erp-chat .ch-tab { min-width: 0; max-width: 320px; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; padding: 7px 14px 9px; border: 0; border-radius: 9px 9px 0 0;
        background: none; color: var(--ch-dim); font: inherit; text-align: left; cursor: pointer; box-shadow: inset 0 -2px 0 transparent; }
      .erp-chat .ch-tabtop { display: flex; align-items: center; gap: 6px; max-width: 100%; min-width: 0; }
      .erp-chat .ch-wait { width: 7px; height: 7px; border-radius: 50%; flex: none; background: #5a5d5e; } .erp-chat .ch-wait.warn { background: var(--amber); } .erp-chat .ch-wait.late { background: var(--red); }
      .erp-chat .ch-left { flex: none; font-size: 12px; font-weight: 600; color: var(--ch-dim); font-variant-numeric: tabular-nums; } .erp-chat .ch-left.warn { color: var(--amber); } .erp-chat .ch-left.late { color: #ff7a6b; }
      .erp-chat .ch-tab b { min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 13.5px; }
      .erp-chat .ch-tab:hover { color: var(--ch-text); } .erp-chat .ch-tab.on { color: var(--ch-text); background: var(--ch-bg); box-shadow: inset 0 -2px 0 var(--ch-bone); }
      .erp-chat .ch-sub { font-size: 12px; color: var(--ch-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; font-variant-numeric: tabular-nums; }
      .erp-chat .ch-tools { display: flex; align-items: center; gap: 2px; padding-bottom: 6px; }
      .erp-chat .ch-tools > * { width: 32px; height: 32px; display: grid; place-items: center; border: 0; border-radius: 8px; background: none; color: var(--ch-dim); cursor: pointer; }
      .erp-chat .ch-tools > *:hover { background: #1c2124; color: var(--ch-text); }
      .erp-chat :is(button, a, textarea):focus-visible { outline: 2px solid var(--ch-bone); outline-offset: 2px; }
      .erp-chat .ch-body { flex: 1; overflow-y: auto; padding: 14px 28px 18px; display: flex; flex-direction: column; gap: 6px; scrollbar-width: thin; scrollbar-color: #34393b transparent; }
      .erp-chat .ch-day { align-self: center; font-size: 12px; color: var(--ch-dim); background: #161b1e; padding: 2px 10px; border-radius: 7px; margin: 12px 0 4px; }
      .erp-chat .ch-msg { max-width: min(62%, 560px); padding: 7px 11px 6px; border-radius: 11px; display: flex; flex-direction: column; gap: 4px; overflow-wrap: anywhere; }
      .erp-chat .ch-msg.in { align-self: flex-start; background: #1a2023; border-top-left-radius: 3px; }
      .erp-chat .ch-msg.out { align-self: flex-end; background: #17362f; border-top-right-radius: 3px; }
      .erp-chat .ch-msg.fail { box-shadow: inset 0 0 0 1px #e5484d; }
      .erp-chat .ch-text { white-space: pre-wrap; } .erp-chat .ch-who { font-size: 12px; color: #8fd1b9; font-weight: 600; }
      .erp-chat .ch-time { align-self: flex-end; font-size: 12px; color: var(--ch-dim); font-variant-numeric: tabular-nums; }
      .erp-chat .ch-img { padding: 0; border: 0; background: #0f1315; cursor: zoom-in; border-radius: 8px; overflow: hidden; display: block; min-width: 120px; min-height: 80px; }
      .erp-chat .ch-img img { display: block; max-width: 100%; max-height: 300px; }
      .erp-chat .ch-file, .erp-chat .ch-loc { display: inline-flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(255,255,255,.05); border: 0; color: var(--ch-text); font: inherit; cursor: pointer; text-decoration: none; text-align: left; }
      .erp-chat .ch-file:hover, .erp-chat .ch-loc:hover { background: rgba(255,255,255,.09); } .erp-chat .ch-file:disabled { cursor: progress; opacity: .8; }
      .erp-chat video, .erp-chat audio { max-width: 100%; border-radius: 8px; } .erp-chat video { max-height: 320px; }
      .erp-chat .ch-note { color: var(--ch-dim); margin: 8px 2px; } .erp-chat .ch-note a { color: var(--ch-text); text-underline-offset: 3px; }
      .erp-chat .ch-foot { border-top: 1px solid var(--ch-line); padding: 10px 14px; display: flex; flex-direction: column; gap: 8px; background: var(--ch-raised); }
      .erp-chat.min .ch-body, .erp-chat.min .ch-foot { display: none; }
      .erp-chat .ch-quick { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
      .erp-chat .ch-quick button { flex: none; border: 1px solid #34393b; background: none; color: var(--ch-dim); border-radius: 999px; padding: 3px 11px; font: inherit; font-size: 12.5px; cursor: pointer; }
      .erp-chat .ch-quick button:hover { color: var(--ch-text); border-color: #5a5f61; }
      .erp-chat .ch-tray { display: flex; gap: 8px; flex-wrap: wrap; } .erp-chat .ch-tray:empty { display: none; }
      .erp-chat .ch-att { display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 9px; background: #1a1f22; max-width: 320px; font-size: 12.5px; }
      .erp-chat .ch-att img { width: 40px; height: 40px; object-fit: cover; border-radius: 6px; } .erp-chat .ch-att > svg { margin: 0 4px; }
      .erp-chat .ch-att span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erp-chat .ch-att button { width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: var(--ch-dim); cursor: pointer; } .erp-chat .ch-att button:hover { color: var(--ch-text); background: #262b2e; }
      .erp-chat .ch-att button svg { width: 15px; height: 15px; }
      .erp-chat .ch-compose { display: flex; align-items: flex-end; gap: 8px; }
      .erp-chat .ch-attach { width: 40px; height: 40px; display: grid; place-items: center; border: 0; border-radius: 10px; background: none; color: var(--ch-dim); cursor: pointer; } .erp-chat .ch-attach:hover { color: var(--ch-text); background: #1c2124; }
      .erp-chat textarea { flex: 1; resize: none; min-height: 40px; max-height: 160px; field-sizing: content; box-sizing: border-box; background: var(--ch-bg); color: var(--ch-text); border: 1px solid #34393b; border-radius: 10px; padding: 9px 12px; font: inherit; caret-color: var(--ch-bone); }
      .erp-chat textarea::placeholder { color: #808280; } .erp-chat textarea:focus { outline: none; border-color: var(--muted); }
      .erp-chat .ch-send { height: 40px; display: inline-flex; align-items: center; gap: 7px; padding: 0 16px; border: 0; border-radius: 10px; background: var(--ch-bone); color: var(--canvas); font: inherit; font-weight: 600; cursor: pointer; }
      .erp-chat .ch-send:hover { background: #fff; } .erp-chat .ch-send:disabled { opacity: .55; cursor: progress; } .erp-chat .ch-send svg { width: 16px; height: 16px; }
      .erp-chat .ch-row { display: flex; align-items: center; gap: 12px; font-size: 12.5px; color: var(--ch-dim); }
      .erp-chat .ch-row label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; } .erp-chat .ch-row input { accent-color: var(--ch-bone); }
      .erp-chat .ch-status { margin-left: auto; } .erp-chat .ch-status.bad { color: #ff8a8a; }
      .erp-chat .ch-drop { position: absolute; inset: 0; display: none; place-items: center; background: rgba(7,9,11,.84); border: 2px dashed var(--muted); border-radius: 14px; font-size: 16px; font-weight: 600; color: var(--ch-text); pointer-events: none; }
      .erp-chat.dragging .ch-drop { display: grid; }
      .ch-lightbox { position: fixed; inset: 0; z-index: 2147483003; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: rgba(4,5,6,.9); cursor: zoom-out; }
      .ch-lightbox img { max-width: calc(100vw - 64px); max-height: calc(100vh - 110px); border-radius: 6px; box-shadow: 0 20px 60px rgba(0,0,0,.6); }
      .ch-lightbox p { color: #ecebe8; font: 14px/1.4 system-ui, sans-serif; max-width: 70ch; text-align: center; margin: 0; }
      @media (prefers-reduced-motion: no-preference) { .erp-chat:not(.min) { animation: erp-chat-in .22s cubic-bezier(.16,1,.3,1); }
        @keyframes erp-chat-in { from { opacity: 0; transform: translate(-50%, calc(-50% + 10px)) scale(.985); } } }`;
      (document.head || document.documentElement).append(css); }
    // ---- Data health: which numbers to trust ----
    // OLT polling age (a list not read for days makes the PON board and signal watch stale), routers whose session feed
    // is dead (the radar can't see them), and customers whose RO on file isn't where their session is (Remote ONU and
    // the radar's RO grouping go wrong for them).
    let polling = new Set(), wrongRo = null;
    async function readOlt(pid, name) {
      polling.add(pid); drawBody();
      try {
        const j = await api(`/api/olt/profiles/${pid}/onts`), d = j.data || [], p = { id: pid, name, vendor: "" };
        if (j.stale || j.fallback) view.healthMsg = { bad: true, text: `${name}: the ERP couldn't reach the OLT (${j.message || "no reason given"}), so it gave its old copy. The OLT's connection needs fixing on the ERP side.` };
        else { const rows = [...onts.rows.filter((o) => o.pid !== pid), ...d.filter((o) => o.serialNumber).map((o) => ontRow(o, p))];
          const v = { at: onts.at, rows, olts: onts.olts }; idbPut("onts", v); onts = indexOnts(v); view.healthMsg = { good: true, text: `${name}: read ${d.length} modems from the OLT just now.` }; }
      } catch (err) { view.healthMsg = { bad: true, text: `${name} didn't answer: ${err.message}` }; }
      polling.delete(pid); drawBody();
    }
    function healthView() {
      const out = []; boardHead("Data health", out); if (!needOnts(out)) return out;
      if (view.healthMsg) out.push(el("p", `note ${view.healthMsg.bad ? "late" : "good"}`, view.healthMsg.text));
      // 1. OLT lists by age
      const olts = new Map(); for (const o of onts.rows) { let g = olts.get(o.pid); if (!g) olts.set(o.pid, (g = { pid: o.pid, olt: o.olt, n: 0, newest: 0 })); g.n++; const t = o.seen ? new Date(o.seen).getTime() : 0; if (t > g.newest) g.newest = t; }
      const list = [...olts.values()].sort((a, b) => a.newest - b.newest), age = (g) => Date.now() - g.newest;
      const stale = list.filter((g) => age(g) > 24 * 3600000).length;
      const e1 = el("div", "eyebrow"); e1.append("OLT lists ", el("b", null, stale ? `${stale} of ${list.length} older than a day` : `all ${list.length} read within a day`)); out.push(e1);
      list.forEach((g, i) => {
        const row = el("div", "item hrow rise"); row.style.setProperty("--i", String(Math.min(i, 14)));
        const a = age(g), lv = !g.newest || a > 3 * 86400000 ? "bad" : a > 24 * 3600000 ? "drop" : a > 6 * 3600000 ? "" : "on";
        const read = el("button", "copy", polling.has(g.pid) ? "Reading…" : "Read now"); read.type = "button"; read.disabled = polling.has(g.pid);
        read.title = "Ask the OLT for its modem list now (read-only; up to ~50 s)"; read.onclick = () => readOlt(g.pid, g.olt);
        const info = onts.olts.find((x) => x.id === g.pid), why = a > 24 * 3600000 && info && info.ok === false && info.err ? ` · the ERP can't reach it${info.ip ? ` (${info.ip})` : ""}: ${info.err.replace(/\s+/g, " ").slice(0, 110)}…` : "";
        row.append(el("span", `dot ${lv}`), el("span", "t", g.olt), read, el("span", "s", `${g.n} modems · newest reading ${g.newest ? when(g.newest) : "never"}${why}`));
        out.push(row);
      });
      // 2. router session feeds (from the radar)
      const e2 = el("div", "eyebrow"); e2.append("Router session feeds"); out.push(e2);
      if (!radar) { out.push(el("p", "note ld", "Reading the routers…")); radarTick(true).then(() => view.mode === "health" && drawBody()); }
      else {
        if (!areas) areaNames().then(() => view.mode === "health" && drawBody());
        const dead = radar.list.filter((x) => !x.healthy || x.level === "silent");
        if (!dead.length) out.push(el("p", "note good", `All ${radar.list.length} routers are reporting sessions.`));
        dead.forEach((x) => { const a = areaOf(x.name), row = el("div", "item hrow");
          row.append(el("span", `dot ${(a?.active ?? 0) >= 20 ? "bad" : ""}`), el("span", "t", x.name), el("span", "r", `${x.open} sessions`),
            el("span", "s", (a?.active ?? 0) >= 20 ? `feed ${x.healthy ? "quiet" : "stopped"}, yet ${a.active} active customers on file: their sessions are counted on another router, or the feed is broken` : `feed ${x.healthy ? "quiet" : "stopped"}; few or no customers on file (likely retired)`));
          out.push(row); });
      }
      // 3. customers on the wrong RO
      const e3 = el("div", "eyebrow"); e3.append("Customers on the wrong RO"); out.push(e3);
      if (!customers) out.push(custLoad());
      else if (!wrongRo) { const b = el("button", "btn", "Check now (reads the live sessions, ~1 s)"); b.type = "button"; b.style.margin = "0 6px";
        b.onclick = async () => { b.disabled = true; b.textContent = "Checking…"; try { wrongRo = findWrongRo(await liveSessions()); } catch (err) { view.healthMsg = { bad: true, text: err.message }; } drawBody(); }; out.push(b); }
      else {
        out.push(el("p", "note", `${wrongRo.list.length} of ${wrongRo.online.toLocaleString("id-ID")} online customers have a different RO on file than where their session is. The ERP's Remote ONU can't find them, and the radar counts them on the other router.`));
        const csv = ["username,nama,ro_di_data,ro_sesi", ...wrongRo.list.map((x) => [x.c.username, `"${String(x.c.nama || "").replace(/"/g, "'")}"`, x.from || "(kosong)", x.to].join(","))].join("\n");
        const acts = el("div", "actions"); acts.style.margin = "0 6px 6px"; const c = el("button", "btn", "Copy the list (CSV)"); c.type = "button"; c.onclick = () => copy(csv, c); acts.append(c); out.push(acts);
        wrongRo.pairs.slice(0, 12).forEach(([k, l], i) => {
          const b = el("button", "item desa rise"); b.type = "button"; b.style.setProperty("--i", String(i));
          const m = el("span", "meter"), f = el("i"); f.style.width = `${Math.round((l.length / wrongRo.pairs[0][1].length) * 100)}%`; m.append(f);
          b.append(el("span", "t", k), m, el("span", "r", String(l.length))); b.onclick = () => { view.roPair = view.roPair === k ? null : k; drawBody(); }; out.push(b);
          if (view.roPair === k) l.slice(0, 50).forEach((x, j) => out.push(custItem(x.c, j)));
        });
      }
      return out;
    }
    function findWrongRo(lv) {
      const word = (x) => String(x || "").toUpperCase().replace(/^RO[\s-]+/, "").split(/[\s-]/)[0];
      const list = []; let online = 0;
      for (const c of customers) { const s = lv.by.get(String(c.username).toLowerCase()); if (!s || s.type !== "pppoe") continue; online++;
        if (word(c.router) !== word(s.ro)) list.push({ c, from: c.router || "", to: s.ro }); }
      const by = new Map(); for (const x of list) { const k = `${x.from || "(kosong)"} → ${x.to}`; by.set(k, [...(by.get(k) || []), x]); }
      return { at: Date.now(), online, list, pairs: [...by].sort((a, b) => b[1].length - a[1].length) };
    }
    // The whole network on one map (Map Terpadu in the Dock): every active customer with a saved location, online from the
    // live session list (else the customer list), with the same brief, villages, boxes and replay as a router's map.
    // From the Go to tile it opens full screen.
    function mapView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Network map");
      const erp = el("button", "btn", "ERP's Peta Terpadu"); erp.type = "button"; erp.onclick = () => go("/customer-map");
      const tools = el("div", "tools"); tools.append(erp); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (!customers) { out.push(custLoad()); return out; }
      const on = (c) => (live && Date.now() - live.at < 10 * 60000 ? live.by.has(lower(c.username)) : !!c.online);
      const pts = customers.filter((c) => !c.isInactive).map((c) => ({ c, p: where(c), on: on(c) })).filter((z) => z.p);
      const map = areaMap(pts, `Map of ${pts.length} customers`, { what: "Semua pelanggan" });
      // the live list arrives after: update who's online in place (a fresh drawBody would close full screen)
      if (!live || Date.now() - live.at > 10 * 60000) liveSessions().then(() => { for (const z of pts) z.on = on(z.c); map.isConnected && map.redraw(); }).catch(() => {});
      out.push(map, el("p", "note", `${pts.length} of ${customers.length} customers have a saved location. Problems are framed and named; F or ⤢ for full screen.`));
      if (view.mapFull) { view.mapFull = false; setTimeout(() => map.isConnected && toggleFull(map), 50); }
      return out;
    }
    function boardItem(i, mode) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      const [t, s, icon] = { signal: ["Weak signal", "Modems below −28 / −26 dBm, and PON ports where several are weak", "M4 18h2M8 14h2v4H8zM12 10h2v8h-2zM16 6h2v12h-2z"],
        pon: ["PON board", "Every PON port by share offline or weak signal; open one for its modems and map", "M4 6h16M4 12h16M4 18h16M8 4v4M14 10v4M10 16v4"],
        health: ["Data health", "Which numbers to trust: OLT polling age, router session feeds, customers on the wrong RO", "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7zM9 12l2 2 4-4"] }[mode];
      b.append(svg(icon), el("span", "t", t), el("span", "r", ""), el("span", "s", s));
      b.onclick = () => { view.mode = mode; view.pon = null; view.from = null; view.card = null; drawBody(); }; return b;
    }

    function draw() {
      if (!panel) return;
      const top = el("div", "top"), input = el("input"); input.placeholder = "Customer, modem SN, page or tool…"; input.value = view.q; input.setAttribute("aria-label", "Search the Dock");
      input.oninput = () => { if (view.mode === "tickets") { ntState.q = input.value; drawBody(); return; } // a filter, not a new search
        view.q = input.value; view.sel = 0; view.card = null; view.mode = null; view.modem = null; drawBody(); };
      input.onpaste = (e) => { const t = e.clipboardData?.getData("text") || ""; if (t.split("\n").filter((x) => x.trim()).length >= 2) { e.preventDefault(); openBulk(t); } }; // a pasted list: Bulk Lunas
      const shut = el("button", "shut"); shut.type = "button"; shut.setAttribute("aria-label", "Close the Dock"); shut.title = "Close (Esc)"; shut.append(svg(ICON.x)); shut.onclick = () => { close(); fab?.focus(); };
      const mono = el("button", "shut"); mono.type = "button"; mono.setAttribute("aria-label", "Monochrome theme"); mono.setAttribute("aria-pressed", String(monoOn()));
      mono.title = monoOn() ? "Monochrome on: back to the ERP's colours" : "Monochrome: the whole site in black and bone";
      mono.append(svg("M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 3v18M12 8h4M12 12h5M12 16h4")); mono.onclick = () => { monoToggle(); draw(); };
      top.append(svg(ICON.search), input, el("kbd", null, "Esc"), mono, shut);
      const body = el("div", "scroll"), foot = el("div", "foot");
      foot.append(el("span", null, customers ? `${customers.length.toLocaleString("id-ID")} customers · ${ago(custAt)}` : "Customer list not loaded"), el("span", null, invoices ? `Invoices ${MONTHS_ID[Number(invKey.split("-")[2]) - 1]} kept` : "Invoices: open Invoices once"));
      // the Dock's version, as Tampermonkey installed it (its GM_info is there even without grants)
      const ver = typeof GM_info !== "undefined" ? GM_info.script?.version : ""; if (ver) { const v = el("span", "ver", `v${ver}`); v.title = "Dock version: Tampermonkey → Check for userscript updates gets the newest"; foot.append(v); }
      const was = document.activeElement, keep = was === document.body || !was || panel.contains(was); // focus was in the Dock: the new box takes it
      panel.replaceChildren(top, body, foot);
      drawBody();
      if (keep && bulk?.el?.contains(was) && was.isConnected) was.focus();
      else if (keep) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }
    // a redraw (the radar's minute, an OLT list arriving) rebuilds the maps: each new one keeps the old one's zoom and
    // place, and a map open full screen stays open and takes the new data instead of closing under you
    let mapWas = null;
    const viewSig = () => JSON.stringify([view.mode || null, view.card?.username || null, view.nas || null, view.inc || null, view.pon || null, view.modem || null]);
    // "More": the less used buttons of a place, folded behind one toggle (open stays open for that ticket or card)
    const moreOpen = new Set();
    function moreActs(acts, list, key) {
      if (!list.length) return;
      const on = moreOpen.has(key), t = el("button", "btn more-t", on ? "More ▴" : "More ▾"); t.type = "button"; t.setAttribute("aria-expanded", String(on));
      t.onclick = () => { if (moreOpen.has(key)) moreOpen.delete(key); else moreOpen.add(key); const was = panel?.querySelector(".scroll")?.scrollTop; drawBody(); const sc = panel?.querySelector(".scroll"); if (sc && was != null) sc.scrollTop = was; };
      acts.append(t); if (on) acts.append(...list);
    }
    // the top box searches the whole Dock; in Tiket NOC it filters the tickets instead (Esc clears it, ← Back leaves)
    function topBox() {
      const i = panel?.querySelector(".top input"); if (!i) return;
      const tk = view.mode === "tickets", want = tk ? ntState.q : view.q;
      i.placeholder = tk ? "Search tickets: number, name, problem…" : "Customer, modem SN, page or tool…";
      i.setAttribute("aria-label", tk ? "Search Tim NOC's tickets" : "Search the Dock");
      if (i.value !== want) i.value = want;
    }
    // no customer list in this browser yet: one button that loads it (LDN Radius → Pelanggan keeps it here as it loads)
    function custLoad() {
      const box = el("div", "note cust-load"), b = el("button", "btn primary", "Load the customer list"); b.type = "button";
      b.onclick = () => { b.disabled = true; b.textContent = "Opening LDN Radius…"; go("/ldn-radius"); };
      box.append(el("p", null, "This browser has no customer list yet. Load it once (about 30 s) and customer search is instant from then on, kept up to date by itself."), b);
      return box;
    }
    // One step back, the same for the back button and Esc: out of an editor, a card, a modem, a PON port or a router,
    // then out of the tool to the Dock's home. false when already home (Esc then closes the Dock).
    function dockBack() {
      if (view.mode === "bulk") { if (bulk?.phase === "paying") return true; view.mode = null; }
      else if (view.topoEdit) view.topoEdit = false;
      else if (view.card) view.card = null;
      else if (view.modem) view.modem = null;
      else if (view.pon) { view.pon = null; if (view.from) { view.mode = view.from; view.from = null; } }
      else if (view.nas) { view.nas = null; view.desa = null; }
      else if (view.mode) { view.mode = null; view.inc = null; }
      else if (view.q) { view.q = ""; view.sel = 0; const i = panel?.querySelector(".top input"); if (i) i.value = ""; }
      else return false;
      drawBody(); panel?.querySelector(".top input")?.focus(); return true;
    }
    let bodySig = null; // the view the rows last came in for: the same view again redraws without motion
    function drawBody() {
      topBox();
      { const sig = viewSig() + (view.q || ""); panel?.classList.toggle("still", sig === bodySig); bodySig = sig; }
      const body = panel?.querySelector(".scroll"); if (!body) return;
      const was = (mapWas = new Map([...document.querySelectorAll(".erp-dock .map[data-what]")].map((m) => [m.dataset.what, m])));
      const full = fullMap(); if (full) full.kept = false;
      // a full-screen map this redraw didn't rebuild (its name changed, or it has nothing new to show) stays open as it
      // was, unless you went to another view (another customer, router, incident or tool)
      queueMicrotask(() => { if (mapWas === was) mapWas = null; const f = fullMap(); if (f && !f.kept && f.viewSig !== viewSig()) dropFull(); });
      items = []; const parts = [];
      if (panel.classList.toggle("wide", view.mode === "bulk") !== panel.classList.contains("was-wide")) { panel.classList.toggle("was-wide"); place(); }
      if (view.mode === "bulk") { parts.push(bulkView()); body.replaceChildren(...parts); items = []; return bulkDraw(); }
      if (view.card) parts.push(cardView(view.card));
      else if (view.modem) { const w = el("div", "card"), back = el("button", "back", "← Back"); back.type = "button"; back.onclick = () => { view.modem = null; drawBody(); };
        w.append(back, modemBox(view.modem, null)); parts.push(w); }
      else if (view.mode === "radar") parts.push(...radarView());
      else if (view.mode === "signal") parts.push(...signalView());
      else if (view.mode === "pon") parts.push(...ponBoard());
      else if (view.mode === "health") parts.push(...healthView());
      else if (view.mode === "map") parts.push(...mapView());
      else if (view.mode === "incident") parts.push(incidentView(view.inc));
      else if (view.mode === "journal") parts.push(...journalView());
      else if (view.mode === "tickets") parts.push(...ntView());
      else if (view.mode === "jaga") parts.push(...jagaView());
      else if (view.mode === "history") parts.push(...historyView());
      else if (!view.q.trim()) parts.push(...homeView());
      else parts.push(...resultsView(view.q));
      // every view away from home has a way back: its own (← Back, ← All routers…) or this one, at the top
      if ((view.mode || view.card || view.modem) && !parts.some((p) => p?.matches?.(".back") || p?.querySelector?.(":scope > .back, :scope > .card > .back"))) {
        const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => dockBack(); parts.unshift(back); }
      body.replaceChildren(...parts);
      items = [...body.querySelectorAll(".item, .tile")];
      items.forEach((x, i) => x.setAttribute("aria-selected", String(i === view.sel)));
    }
    function homeView() {
      const out = [...incidentRows()];
      if (customers) {
        const on = customers.filter((r) => r.online && !r.isolir).length, iso = customers.filter((r) => r.isolir).length;
        const e = el("div", "eyebrow"); e.append("Customers ", el("b", null, ago(custAt))); out.push(e);
        const s = el("div", "stats");
        for (const [cls, n, l] of [["", customers.length, "customers"], ["on", on, "online"], ["iso", iso, "isolir"]]) { const d = el("div", `stat ${cls} rise`); d.append(el("b", null, k(n)), el("span", null, l)); s.append(d); }
        out.push(s);
      }
      const e2 = el("div", "eyebrow"); e2.append("Go to"); out.push(e2);
      const g = el("div", "grid");
      SHORTCUTS.forEach(([label, path, icon], i) => { const t = el("button", "tile rise"); t.type = "button"; t.style.setProperty("--i", String(i)); t.append(svg(icon), label);
        t.onclick = path === "/customer-map" ? () => { view.mode = "map"; view.mapFull = true; view.card = null; drawBody(); } : () => go(path); g.append(t); }); // Map Terpadu: the Dock's own map
      out.push(g);
      const e4 = el("div", "eyebrow"); e4.append("Tools"); out.push(e4, jagaItem(0), radarItem(1), ntToolItem(2), historyItem(3), journalItem(4), boardItem(5, "pon"), boardItem(6, "signal"), boardItem(7, "health"), spkToolItem(8, "bulk"), spkToolItem(9, "review")); // Bulk Lunas shows when searched (or a list is pasted)
      const recent = ls.get(RECENT, []).map((u) => customers?.find((r) => r.username === u)).filter(Boolean);
      if (recent.length) { const e3 = el("div", "eyebrow"); e3.append("Recent customers"); out.push(e3, ...recent.slice(0, 5).map(custItem)); }
      if (!customers) out.push(custLoad());
      return out;
    }
    function resultsView(q) {
      const sn = snLike(q), out = [], cs = sn ? findCustomers(q).filter((r) => r._hay.includes(fold(q))) : findCustomers(q), ps = sn ? [] : findPages(q);
      if (cs.length) { const e = el("div", "eyebrow"); e.append("Customers"); out.push(e, ...cs.map(custItem)); }
      if (ps.length) { const e = el("div", "eyebrow"); e.append("Pages"); out.push(e, ...ps.map(pageItem)); }
      if (sn) {
        if (onts && acs) { const ms = findModems(q); if (ms.length) { const e = el("div", "eyebrow"); e.append("Modems"); out.unshift(e, ...ms.map(modemItem)); } }
        else { out.push(el("p", "note ld", "Looking modems up on the OLTs…")); Promise.all([ontIndex(), acsIndex()]).then(() => { if (view.q === q && !view.card) drawBody(); }); }
      }
      const tool = /^(bul|lun|bay|tan|pay|mas|mar)/.test(fold(q)), net = /^(rad|out|gan|mat|rou|off|jar|dow|put)/.test(fold(q));
      const sig = /^(sig|sin|red|rx|lem|wea|dbm|red)/.test(fold(q)), pn = /^(pon|odp|spl|olt|lin)/.test(fold(q)), hl = /^(dat|hea|sta|pol|wro|sal|kes)/.test(fold(q));
      const hs = /^(his|riw|sej|ula|rep|ser)/.test(fold(q)), sb = /^(spk|bul|akt|tar|tia|cek|wor|pla|buat)/.test(fold(q)), rq = /^(rev|app|set|que|ver|lap|qc|per)/.test(fold(q));
      if (sb || rq) { const e = el("div", "eyebrow"); e.append("SPK tools"); out.push(e); if (sb) out.push(spkToolItem(0, "bulk")); if (rq) out.push(spkToolItem(1, "review")); }
      if (tool || net || sig || pn || hl || hs) { const e = el("div", "eyebrow"); e.append("Tools"); out.push(e); if (net) out.push(radarItem(0)); if (net || hs) out.push(historyItem(0)); if (pn) out.push(boardItem(1, "pon")); if (sig) out.push(boardItem(2, "signal")); if (hl) out.push(boardItem(3, "health")); if (tool) out.push(toolItem(4)); }
      if (!cs.length && !ps.length && !tool && !net && !sig && !pn && !hl && !sb && !rq && !hs && !snLike(q)) out.push(customers ? el("p", "note", "Nothing matches all of those words.") : custLoad());
      return out;
    }
    function cardView(r) {
      const wrap = el("div", "card");
      const back = el("button", "back", "← Back"); back.type = "button"; back.onclick = () => { view.card = null; drawBody(); panel.querySelector("input")?.focus(); };
      const who = el("div", "who rise"); const pill = el("span", "pill"); pill.append(el("span", `dot ${r.outside ? "outside" : state(r)}`), r.outside ? "Not in RADIUS" : r.isolir ? "Isolir" : stuckSince(r) ? `Unknown since ${hhmm(stuckSince(r))}` : r.online ? "Online" : "Offline");
      if (!r.isolir && stuckSince(r)) pill.title = `${r.router} stopped reporting sessions at ${hhmm(stuckSince(r))}, so whether this customer is online isn't known (the ERP still says ${r.online ? "online" : "offline"}).`;
      who.append(el("h3", null, r.nama || r.username), pill);
      const facts = el("dl", "facts rise"); facts.style.setProperty("--i", "1");
      const fact = (label, value, opts = {}) => { if (!value) return; const dd = el("dd", opts.mono ? "mono" : null, value);
        if (opts.copy) { const c = el("button", "copy", "Copy"); c.type = "button"; c.onclick = () => copy(String(value), c); dd.append(c); }
        if (opts.link) { const a = el("a", "copy", opts.link[0]); a.href = opts.link[1]; a.target = "_blank"; a.rel = "noreferrer"; dd.append(a); }
        facts.append(el("dt", null, label), dd); };
      fact("Username", r.username, { mono: true, copy: true });
      fact("Phone", r.phone, { mono: true, copy: true, link: wa(r.phone) ? ["WhatsApp", wa(r.phone)] : null });
      fact("Address", r.address); fact("Area", [r.desa, r.kecamatanErp].filter(Boolean).join(", "));
      fact("Plan", r.paket); fact("Router", r.router); fact("IP", r.ip, { mono: true, copy: true });
      fact("Active since", r.tglAktif && !isNaN(new Date(r.tglAktif)) ? new Date(r.tglAktif).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : r.tglAktif); fact("Expires", r.expirasi && !isNaN(new Date(r.expirasi)) ? new Date(r.expirasi).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : r.expirasi); fact("ONT", r.ontSerial, { mono: true, copy: true }); fact("Partner", r.mitra);
      const tech = techBox(r);
      const acts = el("div", "actions rise"); acts.style.setProperty("--i", "2");
      const act = (label, fn, primary) => { const b = el("button", `btn${primary ? " primary" : ""}`, label); b.type = "button"; b.onclick = fn; acts.append(b); };
      // one primary (a disturbance needs a ticket), the everyday ones beside it, the rest under Lainnya
      act("Open ticket", () => openTicket(r), true); if (digits(r.phone)) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.title = "Their WhatsApp chat, in a panel here"; ch.onclick = () => chatWith(r.nama || r.username, r.phone, ch); acts.append(ch); }
      act("Remote ↗", () => remoteGo(r)); act("Open in LDN", () => openIn.ldn(r));
      const more = [], extra = (label, fn) => { const b = el("button", "btn", label); b.type = "button"; b.onclick = fn; more.push(b); };
      extra("Invoices", () => openIn.invoices(r)); extra("Map Terpadu", () => openIn.map(r)); extra("Master", () => openIn.master(r));
      const loc = where(r); if (loc) { const a = el("a", "btn", "Google Maps"); a.href = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`; a.target = "_blank"; a.rel = "noreferrer"; more.push(a); }
      const link = linkBox(r), lb = el("button", "btn", "1× link"); lb.type = "button"; lb.onclick = () => link.send();
      lb.title = !r.customerDocId ? "Needs the customer list refreshed (LDN → Pelanggan → Update)" : !digits(r.phone) ? "No phone number: the ERP needs one to send the link" : "Make the one-click login link and send it on WhatsApp, as Master Pelanggan does";
      lb.disabled = !r.customerDocId || !digits(r.phone); more.push(lb); moreActs(acts, more, `card${r.username}`);
      const bill = payBox(r); billDraw(bills.get(r.username));
      if (r.outside) { // in the ERP, not in LDN RADIUS: say so first; the line readings come from RADIUS, so they're left out
        const n = el("p", "outside-note rise");
        n.append(el("b", null, "Not in LDN RADIUS. "), `The ERP has them as ${r.outside}${r.syncedAt ? `, last synced to RADIUS ${new Date(r.syncedAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}` : ", never synced to RADIUS"}, so they can't log in and there's no line data here. To put them back: LDN Radius → "SATU KLIK: dorong pelanggan ERP yang BELUM sinkron → LDN", or save the customer again in Master.`);
        wrap.append(back, who, n, facts, tech, acts, link, bill, modemBox(`u:${r.username}`, r)); return wrap;
      }
      wrap.append(back, who, facts, tech, acts, link, answerBox(r), forensicBox(r), trafficBox(r), pathBox(r), bill, modemBox(`u:${r.username}`, r), nearView(r));
      return wrap;
    }
    // Master Pelanggan's "Link 1× Klik": one press makes the customer's one-click login link and the ERP tries to send it
    // on WhatsApp; when its gateway fails, the link, the login and the ready message are here to send by hand. The answer
    // is kept in memory only, so it survives the card being redrawn but not a reload.
    const links = new Map(), linkBoxes = new Map(); // username → the answer, and the box showing it now
    function linkBox(r) {
      const box = el("div", "near webbox"), u = lower(r.username); linkBoxes.set(u, box);
      const draw = () => { box.replaceChildren(); const s = links.get(u); if (!s) return;
        const e = el("div", "eyebrow"); e.append("One-click login link"); box.append(e);
        if (s.busy) { box.append(el("p", "note ld", "Making the link and sending it on WhatsApp…")); return; }
        if (s.err) { box.append(el("p", "note warn", `Couldn't make the link: ${s.err}`)); return; }
        const j = s.j, msg = j.waMessageText || j.magicLink, to = String(j.phoneE164 || "").replace(/\D/g, "");
        box.append(el("p", j.waSent ? "note" : "note warn", j.waSent ? `Sent on WhatsApp to ${j.phone || r.phone}.` : `WhatsApp gateway failed, send it yourself. ${j.waError || ""}`.trim()));
        const facts = el("dl", "facts"), fact = (label, v) => { if (!v) return; const dd = el("dd", "mono", v), c = el("button", "copy", "Copy"); c.type = "button"; c.onclick = () => copy(String(v), c); dd.append(c); facts.append(el("dt", null, label), dd); };
        fact("Link", j.magicLink); fact("Username", j.credentials?.username || j.phone); fact("Password", j.credentials?.password); box.append(facts);
        const acts = el("div", "actions"), btn = (label, fn, cls = "btn") => { const b = el("button", cls, label); b.type = "button"; b.onclick = () => fn(b); acts.append(b); };
        if (to && msg && !j.waSent) { const a = el("a", "btn primary", "WhatsApp ↗"); a.href = `https://wa.me/${to}?text=${encodeURIComponent(msg)}`; a.target = "_blank"; a.rel = "noreferrer noopener"; acts.append(a); }
        btn("Copy link", (b) => copy(j.magicLink, b)); if (j.waMessageText) btn("Copy message", (b) => copy(j.waMessageText, b));
        if (!j.waSent) btn("Try WhatsApp again", () => box.send());
        box.append(acts); };
      box.send = async () => {
        if (links.get(u)?.busy) return; links.set(u, { busy: true }); draw();
        try { links.set(u, { j: await api(`/api/admin/customers/${encodeURIComponent(r.customerDocId)}/resend-login-link`, {}) }); }
        catch (err) { links.set(u, { err: err.message }); }
        linkBoxes.get(u)?.draw();
      };
      box.draw = draw; draw(); return box;
    }
    // the Nearby radii: up to 5 km, for an outage over a whole area
    const RADII = [100, 300, 1000, 2000, 5000];
    const radText = (m) => (m < 1000 ? `${m} m` : `${m / 1000} km`.replace(".", ","));
    function nearView(r) {
      const box = el("div", "near rise"); box.style.setProperty("--i", "3");
      const head = el("div", "row"), e = el("div", "eyebrow"); e.style.margin = "0"; e.append("Nearby");
      const seg = el("div", "seg"); for (const m of RADII) { const b = el("button", null, radText(m)); b.type = "button"; b.setAttribute("aria-pressed", String(view.radius === m)); b.onclick = () => { view.radius = m; view.zoom = 0; drawBody(); }; seg.append(b); }
      head.append(e, seg); box.append(head);
      const n = nearby(r, view.radius);
      if (!n) { box.append(el("p", "note", customers && !("lat" in r) ? "Locations arrive with the next refresh of the customer list (LDN → Pelanggan → Update)." : "This customer has no location saved.")); return box; }
      // open full screen, the map stays through the Dock's refresh (as the Network map does), drawn with the new data;
      // the card gets a spot where it goes back to
      const key = `near:${r.username}`, old = mapWas?.get(key), full = old?.classList.contains("full");
      const map = full ? old : el("div", "map"); map.setAttribute("role", "group"); map.setAttribute("aria-label", `Map of ${n.list.length} customers within ${view.radius} metres`); map.dataset.what = key;
      if (full) { map.fullHome = el("span"); map.kept = true; }
      else if (old?.spk) map.spk = old.spk; // SPK picks survive the card redrawing
      const pon = el("div", "ponbox");
      box.append(full ? map.fullHome : map, cartoKeyRow(() => drawBody()), pon);
      const rows = [];
      for (const [i, x] of n.list.slice(0, 8).entries()) { const it = custItem(x.r, i); it.querySelector(".r").textContent = `${Math.round(x.d)} m`;
        it.addEventListener("mouseenter", () => map.hl?.(i, true)); it.addEventListener("mouseleave", () => map.hl?.(i, false)); rows.push(it); box.append(it); }
      setTimeout(() => { tileMap(map, r, n, view.radius, rows); ponLine(pon, r, map); }, 0); // once the card is on the page (a frame may not come while the tab is hidden)
      if (n.list.length > 8) box.append(el("p", "note", `and ${n.list.length - 8} more within ${radText(view.radius)}`));
      return box;
    }
    // A tile map drawn without a map library: a dark street map (OpenStreetMap's own tiles, darkened here; no key) where the status colours
    // stand out, or the satellite view Peta Terpadu uses (Google hybrid) for finding the house. This customer in the
    // middle, rings at half and full radius, every neighbour a dot; a dot and its row in the list light up together,
    // a dot opens that customer, and customers on the same PON port are outlined.
    const BASEMAP = "erpDock.basemap", CARTO_KEY = "erpDock.cartoKey", CARTO_OFF = "erpDock.cartoOff"; // your own CARTO key, kept only in this browser (the script is public)
    const TILES = {
      dark: { url: (x, y, z) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, max: 19, attr: "© OpenStreetMap" }, // CARTO now wants a key
      sat: { url: (x, y, z) => `https://mt${(x + y) % 4}.google.com/vt/lyrs=y&hl=id&x=${x}&y=${y}&z=${z}`, max: 20, attr: "Google" },
    };
    function tileSource() {
      const kind = ls.get(BASEMAP, "dark") === "sat" ? "sat" : "dark", key = ls.get(CARTO_KEY, ""), carto = kind === "dark" && !!key && !ls.get(CARTO_OFF, false); // the key stays when you switch to OSM
      const T = carto ? { url: (x, y, z) => `https://basemaps.cartocdn.com/rastertiles/dark_all/${z}/${x}/${y}.png?key=${encodeURIComponent(key)}`, max: 20, attr: "© OpenStreetMap © CARTO" } : TILES[kind];
      return { kind, carto, T };
    }
    // the same map for a group of customers (a PON port, a router's offline customers): fitted to where they are,
    // isolir red, offline white, online green; a dot shows the name and opens the customer
    function areaMap(pts, label, about = {}) {
      const key = about.key || about.what || label, old = mapWas?.get(key);
      if (old?.classList.contains("full")) { // open full screen: it stays, with the new data; this spot is where it goes back to
        const spot = el("span"); old.fullHome = spot; old.kept = true; old.setAttribute("aria-label", label);
        old.redraw = () => drawAreaMap(old, pts, about); old.redraw(); spot.redraw = () => old.redraw(); return spot;
      }
      const box = el("div", "map"); box.setAttribute("role", "group"); box.setAttribute("aria-label", label); box.dataset.what = key;
      if (old) { box.zoom = old.zoom; box.ctr = old.ctr; box.spk = old.spk; }
      box.redraw = () => drawAreaMap(box, pts, about); setTimeout(box.redraw, 0); return box;
    }
    function drawAreaMap(box, pts, about = {}) {
      const w = box.clientWidth, h = box.clientHeight; if (!w || !pts.length) return;
      const { kind, carto, T } = tileSource(), q = (a, f) => a[Math.min(a.length - 1, Math.max(0, Math.floor(a.length * f)))];
      // with customers in trouble the map frames them (the rest still show where they fall), so they can be named
      const rp = box.replayT || 0, offT = rp ? offAt(rp) : null;
      const kinds = pts.map((z0) => { let on = z0.on ?? !!z0.c.online;
        if (offT) { const u = lower(z0.c.username); if (drops?.u[u] || drops?.off[u]) on = !offT.has(u); }
        const k = !on && offT && !z0.c.isolir && (z0.on ?? !!z0.c.online) ? "off" : health(z0.c, on); // online now, down then: no OLT reason for back then
        return mark({ ...z0, k }, rp); }), focus = kinds.filter((z0) => RANK[z0.k] > 1), fit = focus.length ? focus : kinds;
      const la = fit.map((z) => z.p.lat).sort((a, b) => a - b), lo = fit.map((z) => z.p.lng).sort((a, b) => a - b), cut = fit.length > 20 ? 0.02 : 0;
      const b = { s: q(la, cut), n: q(la, 1 - cut), w: q(lo, cut), e: q(lo, 1 - cut) }, mid = { lat: (b.s + b.n) / 2, lng: (b.w + b.e) / 2 };
      const proj = (p, z) => { const size = 256 * 2 ** z, sin = Math.sin(p.lat * Math.PI / 180); return [((p.lng + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size]; };
      let z = Math.min(T.max, 17); while (z > 8) { const [x0, y0] = proj({ lat: b.n, lng: b.w }, z), [x1, y1] = proj({ lat: b.s, lng: b.e }, z); if (x1 - x0 <= w - 96 && y1 - y0 <= h - 150) break; z--; } // clear of the strip and the legend
      z = Math.max(8, Math.min(T.max, z + (box.zoom || 0)));
      const size = 256 * 2 ** z, [cx, cy] = box.ctr ? [box.ctr[0] * size, box.ctr[1] * size] : proj(mid, z), left = cx - w / 2, top = cy - h / 2 - (box.ctr ? 0 : 6), tiles = el("div", "tiles");
      box.geo = { size, cx, cy, left, top }; panMap(box);
      for (let tx = Math.floor((left - 256) / 256); tx * 256 < left + w + 256; tx++) for (let ty = Math.floor((top - 256) / 256); ty * 256 < top + h + 256; ty++) {
        const img = el("img"); img.src = T.url(tx, ty, z); img.alt = ""; img.draggable = false; img.style.left = `${tx * 256 - left}px`; img.style.top = `${ty * 256 - top}px`; tiles.append(img); }
      const tip = el("span", "tip"); tip.hidden = true;
      waitForBrief(box);
      // only dots within the view and its tile margin are made. Past 250 buttons the page spent 50-90 ms laying them out
      // on every zoom or drag (Map Terpadu has 1000+ customers down at any time), so then they're painted on one canvas
      // and found under the pointer instead: the same name on hover, the same click to open. Customers down for under
      // 30 minutes stay buttons (their ring pulses). Past 1500 in view the online ones are small dots without a name.
      const M = 260, near = [...kinds].sort((a, c) => RANK[a.k] - RANK[c.k]).map((z0) => [z0, proj(z0.p, z)])
        .filter(([, [px, py]]) => px - left > -M && py - top > -M && px - left < w + M && py - top < h + M);
      const many = near.length > 1500, fresh = (z0) => z0.t && Date.now() - z0.t < FRESH;
      const heavy = near.filter(([z0]) => !(many && z0.k === "on")).length > 250, painted = heavy ? near.filter(([z0]) => !fresh(z0)) : many ? near.filter(([z0]) => z0.k === "on") : [];
      const nameOf = (z0) => `${z0.c.nama || z0.c.username} · ${KIND[z0.k][0].toLowerCase()}${z0.t ? ` ${lama(Date.now() - z0.t)}` : ""}${z0.u ? " · tidak stabil" : ""}`;
      const open = (z0) => { view.card = z0.c; view.sel = 0; remember(z0.c); draw(); };
      let paint = null; box.hit = box.hover = null;
      if (painted.length) { const dpr = devicePixelRatio || 1; paint = el("canvas", "bgdots"); paint.width = (w + 2 * M) * dpr; paint.height = (h + 2 * M) * dpr;
        Object.assign(paint.style, { left: `${-M}px`, top: `${-M}px`, width: `${w + 2 * M}px`, height: `${h + 2 * M}px` });
        const g = paint.getContext("2d"); g.scale(dpr, dpr);
        for (const [z0, [px, py]] of painted) paintDot(g, px - left + M, py - top + M, z0.k, z0.k === "on" ? (many ? 3 : 5) : 6.5, z0.u);
        if (heavy) { // found by the pointer: the nearest painted dot within 9 px, through 16 px cells; small online dots aren't
          const cells = new Map(), key = (x, y) => `${Math.floor(x / 16)},${Math.floor(y / 16)}`;
          for (const d of painted) { if (many && d[0].k === "on") continue; const x = d[1][0] - left, y = d[1][1] - top, k = key(x, y); (cells.get(k) || cells.set(k, []).get(k)).push([x, y, d[0]]); }
          const at = (e) => { const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 81;
            for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const d of cells.get(key(x + i * 16, y + j * 16)) || []) { const q = (d[0] - x) ** 2 + (d[1] - y) ** 2; if (q <= bd) { bd = q; best = d; } }
            return best; };
          const ring = el("span", "mdot hl"); ring.hidden = true; ring.style.pointerEvents = "none";
          box.hover = (e) => { if (e?.target?.closest?.(".tech")) return; // a technician's own hover owns the tip then
            const d = e && !e.target.closest?.(".zoom, .brief, .foot, .sharesheet, button") ? at(e) : null; box.style.cursor = d ? "pointer" : "";
            ring.hidden = tip.hidden = !d; if (!d) return;
            ring.className = `mdot hl ${d[2].k}`; ring.style.left = tip.style.left = `${d[0]}px`; ring.style.top = tip.style.top = `${d[1]}px`;
            tip.textContent = nameOf(d[2]); tip.classList.toggle("low", d[1] < 34); };
          box.hit = (e) => { const d = at(e); if (d) open(d[2]); return !!d; };
          paint.ring = ring; } }
      const dots = near.filter((d) => !painted.includes(d)).map(([z0, [px, py]]) => { // problems drawn last, on top
        const d = el("button", `mdot ${z0.k}${z0.u ? " unst" : ""}${fresh(z0) ? " fresh" : ""}`); d.type = "button"; d.tabIndex = -1; d.style.left = `${px - left}px`; d.style.top = `${py - top}px`;
        const name = nameOf(z0); d.setAttribute("aria-label", name);
        d.onmouseenter = () => { tip.textContent = name; tip.style.left = d.style.left; tip.style.top = d.style.top; tip.classList.toggle("low", py - top < 34); tip.hidden = false; d.classList.add("hl"); };
        d.onmouseleave = () => { tip.hidden = true; d.classList.remove("hl"); };
        d.onclick = () => open(z0); return d; });
      const zoom = el("div", "zoom"), full = box.classList.contains("full"), fs = el("button", null, full ? "⤡" : "⤢"); fs.type = "button"; fs.title = full ? "Back (F or Esc)" : "Full screen (F)"; fs.onclick = () => toggleFull(box); zoom.append(fs);
      for (const [t, dz, label] of [["+", 1, "Zoom in"], ["−", -1, "Zoom out"]]) { const bt = el("button", null, t); bt.type = "button"; bt.setAttribute("aria-label", label);
        bt.disabled = (dz > 0 && z >= T.max) || (dz < 0 && z <= 8); bt.onclick = () => { box.zoom = (box.zoom || 0) + dz; box.redraw(); }; zoom.append(bt); }
      zoom.append(recentre(box), rxButton(box), baseButton(box, kind), techButton(box), spkButton(box), shareButton(box));
      box.classList.toggle("sat", kind === "sat"); box.classList.toggle("carto", carto);
      const mpp = 156543.03392 * Math.cos(mid.lat * Math.PI / 180) / 2 ** z;
      const bar = replayBar(box);
      const scene = briefScene({ pts: kinds, at: (p) => { const [x, y] = proj(p, z); return [x - left, y - top]; }, mpp, w, h, about: { ...about, replay: rp, bar: !!bar } });
      box.scene = scene;
      const tags = rxTags(near.map(([z0, [px, py]]) => [z0.c, px - left, py - top]), new Set(scene.labels.map((l) => l.c)));
      const tl = techLayer(box, (p) => { const [x, y] = proj(p, z); return [x - left, y - top]; }, w, h, tip);
      mapLayers(box, [tiles, ...briefUnder(scene), ...(paint ? [paint] : []), ...(paint?.ring ? [paint.ring] : []), ...dots, ...tags, tl, ...briefOver(scene), ...spkLayer(box, scene), tip, zoom, el("span", "attr", T.attr)]);
      if (bar) box.querySelector(".brief").append(bar);
      swapTiles(box, tiles, { z, kind: carto ? "carto" : kind, left, top, id: `area:${box.dataset.what}` });
    }
    function tileMap(box, r, n, radius, rows) {
      const w = box.clientWidth, h = box.clientHeight; if (!w) return;
      if (view.zoomFor !== r.username) { view.zoom = 0; view.zoomFor = r.username; }
      const mpp0 = 156543.03392 * Math.cos(n.c.lat * Math.PI / 180); // metres per pixel at zoom 0
      const { kind, carto, T } = tileSource();
      const z = Math.max(10, Math.min(T.max, Math.floor(Math.log2((mpp0 * Math.min(w, h - 120) * 0.6) / radius)) + (view.zoom || 0)));
      const size = 256 * 2 ** z, world = (p) => { const sin = Math.sin(p.lat * Math.PI / 180); return [((p.lng + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size]; };
      if (box.ctrFor !== r.username) { box.ctr = null; box.ctrFor = r.username; }
      const [cx, cy] = box.ctr ? [box.ctr[0] * size, box.ctr[1] * size] : world(n.c), left = cx - w / 2, top = cy - h / 2, mpp = mpp0 / 2 ** z;
      box.geo = { size, cx, cy, left, top }; panMap(box);
      const [mx, my] = world(n.c), hx = mx - left, hy = my - top; // this customer, wherever the map has been dragged
      const tiles = el("div", "tiles");
      for (let tx = Math.floor((left - 256) / 256); tx * 256 < left + w + 256; tx++) for (let ty = Math.floor((top - 256) / 256); ty * 256 < top + h + 256; ty++) {
        const img = el("img"); img.src = T.url(tx, ty, z); img.alt = ""; img.draggable = false; img.style.left = `${tx * 256 - left}px`; img.style.top = `${ty * 256 - top}px`; tiles.append(img); }
      const ring = (f, cls) => { const d = el("span", `ring ${cls}`), R = (radius * f) / mpp; d.style.cssText = `width:${2 * R}px;height:${2 * R}px;left:${hx - R}px;top:${hy - R}px`; return d; };
      const tip = el("span", "tip"); tip.hidden = true;
      waitForBrief(box);
      // signal on every online dot: an amber ring at −26…−28 dBm (under −28 the dot itself turns amber); a faded dot when
      // their modem isn't found on any OLT, so the map shows whose line it can't see
      // how long a down customer has been down: dimmer and smaller past a day, dimmest past a week
      const ageOf = (t) => (!t ? "age-unk" : Date.now() - t < 864e5 ? "age-h" : Date.now() - t < 7 * 864e5 ? "age-d" : "age-w");
      const sgOf = (c) => { if (!onts) return ""; const o = modemOf(c).ont; return !o ? "none" : usable(o) ? sigLevel(o.rx) : ""; };
      n.list.forEach((x) => { x.k = health(x.r); x.t = DOWN.has(x.k) ? downAt(x.r) : 0; x.u = (x.k === "on" || x.k === "weak") && unstable(x.r); x.sg = sgOf(x.r); });
      const dots = n.list.map((x, i) => {
        const [px, py] = world(x.p), b = el("button", `mdot ${x.k}${x.u ? " unst" : ""}${x.t && Date.now() - x.t < FRESH ? " fresh" : ""}${x.sg ? ` sg-${x.sg}` : ""}${DOWN.has(x.k) ? ` ${ageOf(x.t)}` : ""}`); b.type = "button"; b.tabIndex = -1; b.style.zIndex = RANK[x.k] > 1 ? "1" : "";
        b.style.left = `${px - left}px`; b.style.top = `${py - top}px`; b.style.setProperty("--d", `${Math.round(Math.min(1, x.d / radius) * 350)}ms`);
        b.setAttribute("aria-label", `${x.r.nama || x.r.username}, ${KIND[x.k][0].toLowerCase()}, ${Math.round(x.d)} m`);
        b.onmouseenter = () => hl(i, true); b.onmouseleave = () => hl(i, false);
        b.onclick = () => { view.card = x.r; view.sel = 0; remember(x.r); draw(); };
        return b;
      });
      function hl(i, on) {
        const d = dots[i], x = n.list[i]; if (!d) return;
        d.classList.toggle("hl", on); rows[i]?.setAttribute("aria-selected", String(on));
        tip.hidden = !on; if (on) { tip.textContent = `${x.r.nama || x.r.username} · ${Math.round(x.d)} m`; tip.style.left = d.style.left; tip.style.top = d.style.top; tip.classList.toggle("low", parseFloat(d.style.top) < 34); }
      }
      box.hl = hl;
      box.redraw = () => tileMap(box, r, n, radius, rows); // after going full screen and back
      box.pon = (set) => { box.ponSet = set; dots.forEach((d, i) => d.classList.toggle("pon", set.has(n.list[i].r.username))); };
      if (box.ponSet) box.pon(box.ponSet);
      const me = el("span", "mdot me"); me.style.left = `${hx}px`; me.style.top = `${hy}px`;
      const zoom = el("div", "zoom");
      const full = box.classList.contains("full"), fs = el("button", null, full ? "⤡" : "⤢"); fs.type = "button"; fs.title = full ? "Back (F or Esc)" : "Full screen (F)";
      fs.setAttribute("aria-label", full ? "Leave full screen" : "Full screen"); fs.onclick = () => toggleFull(box); zoom.append(fs);
      for (const [t, dz, label] of [["+", 1, "Zoom in"], ["−", -1, "Zoom out"]]) { const b = el("button", null, t); b.type = "button"; b.setAttribute("aria-label", label);
        b.disabled = (dz > 0 && z >= T.max) || (dz < 0 && z <= 10); b.onclick = () => { view.zoom = (view.zoom || 0) + dz; tileMap(box, r, n, radius, rows); }; zoom.append(b); }
      zoom.append(recentre(box), rxButton(box), baseButton(box, kind), techButton(box), spkButton(box), shareButton(box)); // SPK here too, as on the area maps
      // full screen hides the card's radius buttons, so the map gets its own (the card follows)
      if (full) for (const m of RADII) {
        const b = el("button", `bm rad${m === 100 ? " first" : ""}${radius === m ? " on" : ""}`, m < 1000 ? String(m) : `${m / 1000}k`); b.type = "button"; b.setAttribute("aria-pressed", String(radius === m));
        b.title = `Customers within ${radText(m)}`; b.setAttribute("aria-label", b.title);
        b.onclick = () => { if (view.radius === m) return; view.radius = m; view.zoom = 0; drawBody(); }; zoom.append(b);
      }
      box.classList.toggle("sat", kind === "sat"); box.classList.toggle("carto", !!carto);
      const at = (p) => { const [x, y] = world(p); return [x - left, y - top]; };
      if (box.pathFor !== r.username) { box.pathFor = r.username; box.path = null; // the Way up's verdict colours the line to the OLT
        pathFor(r).then((p) => { if (box.pathFor === r.username) { box.path = p; if (box.isConnected) box.redraw?.(); } }).catch(() => {}); }
      const scene = briefScene({ pts: [{ c: r, p: n.c, k: health(r), me: true }, ...n.list.map((x) => ({ c: x.r, p: x.p, k: x.k, t: x.t, u: x.u, sg: x.sg }))], at, mpp, w, h,
        rings: [[hx, hy, radius / 2 / mpp, radText(radius / 2)], [hx, hy, radius / mpp, radText(radius)]],
        me: [hx, hy, r.nama || r.username], about: { what: `Radius ${radText(radius)} dari ${r.nama || r.username}`, near: r, up: upPlaces(r), path: box.path } });
      box.scene = scene;
      const tags = rxTags(n.list.map((x) => { const [px, py] = world(x.p); return [x.r, px - left, py - top]; }), new Set(scene.labels.map((l) => l.c)));
      const named = new Set(scene.labels.map((l) => l.c)), short = (ms) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}j` : `${Math.round(m / 1440)}h`; };
      const ages = n.list.filter((x) => DOWN.has(x.k) && x.t && !named.has(x.r)).slice(0, 150).map((x) => { const [px, py] = world(x.p), t = el("span", `mrx age ${ageOf(x.t)}`, short(Date.now() - x.t));
        t.style.left = `${px - left}px`; t.style.top = `${py - top}px`; t.title = `Mati ${lama(Date.now() - x.t)}`; return t; });
      const tl = techLayer(box, at, w, h, tip, n.c);
      mapLayers(box, [tiles, ring(0.5, "half"), ring(1, ""), ...briefUnder(scene), ...dots, ...tags, ...ages, me, tl, ...briefOver(scene), ...spkLayer(box, scene), tip, zoom, el("span", "attr", T.attr)]);
      swapTiles(box, tiles, { z, kind: carto ? "carto" : kind, left, top, id: `near:${r.username}` });
    }
    // Drag a map to pan it: the picture follows the pointer, and every ~100 px (and on release) the tiles are drawn
    // again around the new centre, kept as a share of the world so zooming keeps the place. A press that moves less
    // than 4 px is still a click (a dot opens its customer). ◎ goes back to the start.
    // What moves with the map goes in one layer (.pan) and a drag moves only that layer, on the graphics card: moving the
    // ~900 dots and labels one by one cost ~23 ms a step on a big router. The strip, legend and buttons stay put.
    const MAP_FIXED = ".zoom, .seg, .attr, .tip, .brief, .foot, .sharesheet, .spksheet";
    function mapLayers(box, items) {
      const pan = el("div", "pan"), fixed = [];
      for (const c of items) if (c.matches(MAP_FIXED)) fixed.push(c); else pan.append(c);
      box.replaceChildren(pan, ...fixed);
    }
    function panMap(box) {
      if (box.panReady) return; box.panReady = true;
      let start = null, moved = false;
      const shift = (dx, dy) => { const p = box.querySelector(":scope > .pan"); if (p) p.style.transform = dx || dy ? `translate3d(${dx}px, ${dy}px, 0)` : ""; };
      const commit = (dx, dy) => { const g = box.geo; if (!g) return; box.ctr = [(g.cx - dx) / g.size, (g.cy - dy) / g.size]; box.redraw?.(); };
      box.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest(".zoom, .seg, .replay, .sharesheet")) return; // the slider and the share sheet aren't the map
        start = { x: e.clientX, y: e.clientY }; moved = false;
      });
      box.addEventListener("pointermove", (e) => {
        if (!start) { box.hover?.(e); return; }
        const dx = e.clientX - start.x, dy = e.clientY - start.y;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        if (!moved) { moved = true; box.classList.add("panning"); try { box.setPointerCapture(e.pointerId); } catch {} }
        if (Math.abs(dx) > 240 || Math.abs(dy) > 240) { commit(dx, dy); start = { x: e.clientX, y: e.clientY }; return; } // past the tile margin: fresh tiles around the new centre
        shift(dx, dy);
      });
      const end = (e) => {
        if (!start) { box.hover?.(e); return; }
        const dx = e.clientX - start.x, dy = e.clientY - start.y; start = null; box.classList.remove("panning");
        if (!moved) return;
        box.addEventListener("click", (c) => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true }); // the drag isn't a click on a dot
        commit(dx, dy);
      };
      box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
      box.addEventListener("pointerleave", () => box.hover?.(null));
      // a click on the map itself (not a dot, a button or a drag) copies that spot's Google Maps link, for a technician
      box.addEventListener("click", (e) => {
        if (e.defaultPrevented || e.target.closest(".zoom, .brief, .foot, .sharesheet, button")) return;
        if (box.hit?.(e)) return; // a painted dot: its customer
        const g = box.geo; if (!(e.target === box || e.target.matches(".pan, .tiles, .tiles img")) || !g || g.left == null) return;
        const r = box.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, x = g.left + px, y = g.top + py;
        const lng = (x / g.size) * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / g.size))) * 180) / Math.PI, url = `https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
        box.querySelector(".mpin")?.remove();
        const pin = el("span", "mpin", "Lokasi disalin"); pin.style.left = `${px}px`; pin.style.top = `${py}px`; box.append(pin);
        navigator.clipboard?.writeText(url).catch(() => { pin.textContent = url; });
        setTimeout(() => pin.remove(), 1800);
      });
      // Ctrl + wheel zooms (instead of the whole page), one level per notch, keeping the place under the pointer still
      let acc = 0, last = 0;
      box.addEventListener("wheel", (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault(); acc += e.deltaY;
        if (Math.abs(acc) < 40 || Date.now() - last < 180) return; // a touchpad sends many small steps
        const dz = acc < 0 ? 1 : -1; acc = 0; last = Date.now();
        const btn = box.querySelector(`.zoom button[aria-label="${dz > 0 ? "Zoom in" : "Zoom out"}"]`), g = box.geo;
        if (!btn || btn.disabled) return;
        if (g) { const r = box.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, ns = g.size * 2 ** dz;
          box.ctr = [(g.cx + dx) / g.size - dx / ns, (g.cy + dy) / g.size - dy / ns]; }
        btn.click();
      }, { passive: false });
    }
    // ---- the map's motion: a halftone screen ----
    // Loading: a faint dot screen with a sonar ring of brighter dots until the tiles arrive. A new view (zoom, full
    // screen, another radius, Map/Sat) keeps the old picture, scales it to where the new view puts it, then hands over
    // through a halftone dissolve: the new tiles appear through growing dots while the old ones shrink away. Panning and
    // data refreshes don't animate (and the dots don't pop again). Under half a second; off with reduced motion.
    let lastView = null; // the last map drawn, so a new map for the same customer (another radius) can carry on from it
    function swapTiles(box, tiles, v) {
      const prev = box.prevView || (lastView?.id === v.id && !lastView.tiles.isConnected ? lastView : null);
      box.prevView = lastView = { ...v, tiles };
      box.classList.remove("still");
      if (calm()) return;
      if (prev && prev.z === v.z && prev.kind === v.kind) {
        box.classList.add("still"); // same view, or panned: no pop
        if (prev.left === v.left && prev.top === v.top && prev.tiles !== tiles) { // a data refresh: keep the drawn tiles, and a loading screen or old view still on its way
          tiles.replaceWith(prev.tiles); box.prevView.tiles = lastView.tiles = prev.tiles;
          for (const x of box.htBusy || []) if (!x.isConnected) prev.tiles.before(x);
        }
        return;
      }
      const ready = Promise.race([Promise.all([...tiles.querySelectorAll("img")].map((im) => (im.complete ? 0 : new Promise((ok) => { im.onload = im.onerror = ok; })))), new Promise((ok) => setTimeout(ok, 900))]);
      tiles.classList.add("ht-wait");
      if (!prev) { // first view: the loading screen
        const load = el("div", "ht-load"); tiles.before(load); box.htBusy = [load];
        ready.then(() => { box.htBusy = []; tiles.classList.replace("ht-wait", "ht-in"); load.classList.add("gone"); setTimeout(() => { load.remove(); tiles.classList.remove("ht-in"); }, 520); });
        return;
      }
      // the old picture, moved to where the new view puts it: a point at old-screen x lands at s·(x + oldLeft) − newLeft
      const ghost = prev.tiles, s = 2 ** (v.z - prev.z);
      ghost.classList.remove("ht-in", "ht-wait", "ht-out"); ghost.classList.add("ghost"); ghost.style.transform = ""; tiles.before(ghost); box.htBusy = [ghost];
      if (prev.kind === v.kind) { void ghost.offsetWidth; ghost.style.transform = `translate(${s * prev.left - v.left}px, ${s * prev.top - v.top}px) scale(${s})`; } // after a layout, so it moves
      ready.then(() => { box.htBusy = []; tiles.classList.replace("ht-wait", "ht-in"); ghost.classList.add("ht-out"); setTimeout(() => { ghost.remove(); ghost.style.transform = ""; ghost.classList.remove("ghost", "ht-out"); tiles.classList.remove("ht-in"); }, 520); });
    }
    function recentre(box) {
      const b = el("button", null, "◎"); b.type = "button"; b.title = "Back to the start"; b.setAttribute("aria-label", "Recentre the map");
      b.disabled = !box.ctr; b.onclick = () => { box.ctr = null; box.redraw?.(); }; return b;
    }
    // ---- the Answer in the ERP's Inbox WA ----
    // With a chat open in /wa/inbox (?c=<chat>), the Dock's Answer for that customer sits above the ERP's own customer
    // panel: the verdict (area outage, their cable, modem off, speed cap, line fine…) and the next step, with the reply
    // to send. "Put in reply box" fills the ERP's message box and leaves sending to you; "Show reply" shows it first;
    // "Open card" opens the Dock's full card. Below it, quick replies for the everyday lines. The chat's customer comes from the ERP's own link (the chat's
    // customer_fs_id = the customer's document id); a number not linked to a customer gets nothing.
    const inboxWho = new Map(); // chat id → customer doc id ("" when not linked)
    let inboxBox = null, inboxChat = null;
    function putInReplyBox(text) {
      const ta = document.querySelector('textarea[placeholder^="Tulis balasan"]'); if (!ta) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, text); // React's own setter, so its state follows
      ta.dispatchEvent(new Event("input", { bubbles: true })); ta.focus(); ta.setSelectionRange(text.length, text.length);
      return true;
    }
    // Quick replies: the everyday lines, one press puts them in the reply box. "+ Add" keeps your own in this browser
    // (× on one of yours removes it); the first four are always there.
    const QUICK = "erpDock.quickReplies";
    const QUICK_START = [
      ["Pembayaran", "Terima kasih atas konfirmasi pembayarannya, kak 🙏"],
      ["Konfirmasi", "Terima kasih atas konfirmasinya, kak 🙏"],
      ["Cabut WiFi", "Mohon dibantu cabut modem WiFi-nya selama 1 menit, kemudian dicolok kembali ya kak."],
      ["Ke tim teknis", "Baik kak, untuk kendalanya akan kami sampaikan kepada tim teknis. Terima kasih atas kesabarannya 🙏"],
    ];
    function quickRow() {
      const row = el("div", "quick"), own = () => { try { return JSON.parse(localStorage.getItem(QUICK)) || []; } catch { return []; } };
      const draw = () => {
        row.replaceChildren(el("span", "qlabel", "Quick replies"));
        const chip = (label, text, i) => {
          const b = el("button", "btn chip", label); b.type = "button"; b.title = text;
          b.onclick = () => { if (putInReplyBox(text)) { b.classList.add("done"); setTimeout(() => b.classList.remove("done"), 900); } };
          if (i == null) return b;
          const x = el("button", "x", "×"); x.type = "button"; x.title = "Remove this one"; x.setAttribute("aria-label", `Remove ${label}`);
          x.onclick = () => { const l = own(); l.splice(i, 1); try { localStorage.setItem(QUICK, JSON.stringify(l)); } catch {} draw(); };
          const g = el("span", "mine"); g.append(b, x); return g;
        };
        for (const [l, t] of QUICK_START) row.append(chip(l, t));
        own().forEach(([l, t], i) => row.append(chip(l, t, i)));
        const add = el("button", "btn chip add", "+ Add"); add.type = "button"; add.title = "Save the text in the reply box (or type one) as a quick reply";
        add.onclick = () => {
          const typed = document.querySelector('textarea[placeholder^="Tulis balasan"]')?.value.trim();
          const text = (prompt("The reply text:", typed || "") || "").trim(); if (!text) return;
          const label = (prompt("A short name for its button:", text.split(/\s+/).slice(0, 3).join(" ")) || "").trim().slice(0, 24); if (!label) return;
          const l = own(); l.push([label, text]); try { localStorage.setItem(QUICK, JSON.stringify(l)); } catch {} draw();
        };
        row.append(add);
      };
      draw(); return row;
    }
    function inboxAnswer(r) {
      const wrap = el("div", "erp-dock erp-dock-inline"); wrap.setAttribute("role", "region"); wrap.setAttribute("aria-label", "Dock: the Answer for this customer");
      const box = answerBox(r); wrap.append(box, quickRow());
      // answerBox redraws itself (every 30 s while it waits for readings); the extra buttons go back in after each redraw
      const extras = () => {
        const acts = box.querySelector(".actions"), reply = box.querySelector(".reply"); if (!acts || acts.querySelector(".put")) return;
        const put = el("button", "btn put", "Put in reply box"); put.type = "button";
        put.onclick = () => { if (!putInReplyBox(reply?.textContent || "")) { put.textContent = "No reply box"; setTimeout(() => (put.textContent = "Put in reply box"), 1500); } };
        const show = el("button", "btn", wrap.classList.contains("open") ? "Hide reply" : "Show reply"); show.type = "button";
        show.onclick = () => { show.textContent = wrap.classList.toggle("open") ? "Hide reply" : "Show reply"; };
        const card = el("button", "btn", "Open card"); card.type = "button"; card.onclick = () => { location.hash = "dock=" + encodeURIComponent(r.username); };
        acts.prepend(put); acts.append(show, card);
      };
      new MutationObserver(extras).observe(box, { childList: true }); extras();
      return wrap;
    }
    async function inboxTick() {
      const chat = location.pathname === "/wa/inbox" ? new URLSearchParams(location.search).get("c") : null;
      if (chat !== inboxChat) { inboxBox?.remove(); inboxBox = null; inboxChat = chat; }
      if (!chat || inboxBox?.isConnected) return;
      const ta = document.querySelector('textarea[placeholder^="Tulis balasan"]'), col = ta?.closest(".flex-col");
      const head = col && [...col.children].find((c) => c.classList.contains("overflow-y-auto")); if (!head) return; // the chat is still loading
      if (!inboxWho.has(chat)) {
        inboxWho.set(chat, null);
        try { inboxWho.set(chat, (await api(`/api/wa/inbox/${encodeURIComponent(chat)}/detail`)).percakapan?.customer_fs_id || ""); } catch { inboxWho.delete(chat); return; }
      }
      const docId = inboxWho.get(chat); if (!docId || chat !== inboxChat) return;
      await data(); const r = customers?.find((c) => c.customerDocId === docId); if (!r || chat !== inboxChat || inboxBox?.isConnected) return;
      inboxBox?.remove(); inboxBox = inboxAnswer(r); head.before(inboxBox);
    }
    setInterval(() => { if (document.visibilityState === "visible") inboxTick().catch(() => {}); }, 1000);
    // ---- Technicians on the map: where the field team is now ----
    // The ERP's app reports each employee's position (liveEmployeeLocations in Firestore: name, position, a GeoPoint and
    // when it was last seen). The technical staff (Teknisi Lapangan, Kepala Teknis, Feeder Backbone; not the
    // Regu or KorCam) seen in the last 12 hours show on the card's map and the area maps as small blue diamonds: solid
    // when seen in the last 15 minutes, fainter the longer ago. Hover shows who, how long ago and how far from the
    // customer. "Tek" on the map turns them on or off; while on, they're read again every minute and moved in place.
    const TECH_ON = "erpDock.techOn", TECH_ROLE = /teknis|teknisi|regu|backbone|fe+der/i, TECH_KEEP = 12 * 3600000;
    let tekList = null, tekAt = 0, tekLoading = null, tekDb = null;
    const techOn = () => ls.get(TECH_ON, true);
    const fsVal = (v) => v == null ? null : "geoPointValue" in v ? { lat: v.geoPointValue.latitude, lng: v.geoPointValue.longitude }
      : "timestampValue" in v ? Date.parse(v.timestampValue) : fromFs(v);
    function techList() {
      if (tekList && Date.now() - tekAt < 55000) return Promise.resolve(tekList);
      return (tekLoading ||= (async () => {
        const db = (tekDb ||= fsDb() || ls.get("erpDock.fsDb", null)); if (!db) throw new Error("Firestore not seen yet");
        ls.set("erpDock.fsDb", db);
        const since = new Date(Date.now() - TECH_KEEP).toISOString();
        const rows = await fsCall(`${db}/documents:runQuery`, { structuredQuery: { from: [{ collectionId: "liveEmployeeLocations" }],
          where: { fieldFilter: { field: { fieldPath: "lastSeen" }, op: "GREATER_THAN", value: { timestampValue: since } } }, limit: 2000 } });
        tekList = rows.filter((r) => r.document).map((r) => { const f = r.document.fields || {}, g = (k) => fsVal(f[k]);
          return { id: r.document.name.split("/").pop(), name: g("employeeName") || "", role: g("position") || g("role") || "", p: g("coordinates"), seen: g("lastSeen") || 0 }; })
          .filter((t) => t.p && Number.isFinite(t.p.lat) && Math.abs(t.p.lat) > 0.1 && TECH_ROLE.test(t.role) && !/logistik|regu|korcam/i.test(t.role));
        tekAt = Date.now(); return tekList;
      })().finally(() => { tekLoading = null; }));
    }
    const techShort = (n) => { const w = titleCase(String(n || "").trim()).split(/\s+/); return (w[0]?.length <= 3 && w[1] ? `${w[0]} ${w[1]}` : w[0] || "").slice(0, 14); };
    // the card's "Nearest now": the closest technicians by their last position, those seen in the last 2 hours first
    function nearestTech(r, box) {
      const lat = Number(r.lat), lng = Number(r.lng); if (!lat || !lng || !techOn()) return;
      const draw = (list) => {
        const all = list.map((t) => ({ t, d: metres({ lat, lng }, t.p), age: Date.now() - t.seen })).sort((a, b) => a.d - b.d);
        const recent = all.filter((x) => x.age < 2 * 3600000), pick = (recent.length ? recent : all).slice(0, 3); if (!pick.length) return box.replaceChildren();
        const head = el("div", "eyebrow"); head.style.margin = "10px 0 6px"; head.append("Nearest now", el("b", null, recent.length ? " · seen in the last 2 hours" : " · none seen in 2 hours, last known"));
        box.replaceChildren(head, ...pick.map(({ t, d, age }) => { const row = el("div", "team");
          row.append(el("span", `tag k-tech${age < 15 * 60000 ? " live" : ""}`, far(d)), el("b", null, titleCase(t.name)), el("span", "sub", `${t.role} · ${techAge(age)}`)); return row; }));
      };
      if (tekList) draw(tekList); techList().then(draw).catch(() => {});
    }
    const techAge = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    const far = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
    // the layer: `at` places a {lat,lng} in the map's pixels, `from` (optional) is the customer, `tip` the map's tooltip
    function techLayer(box, at, w, h, tip, from) {
      const layer = el("div", "techlayer"); layer.hidden = !techOn();
      const fill = (list) => {
        const out = [], inView = list.map((t) => [t, at(t.p)]).filter(([, [x, y]]) => x > -20 && y > -20 && x < w + 20 && y < h + 20);
        const crowded = inView.length > 40; // then only those seen in the last 2 hours keep their name on show
        for (const [t, [x, y]] of inView) {
          const age = Date.now() - t.seen, d = el("span", `tech${age < 15 * 60000 ? " live" : age < 2 * 3600000 ? " recent" : " old"}`);
          d.style.left = `${x}px`; d.style.top = `${y}px`; d.append(el("i", "dia"));
          if (!crowded || age < 2 * 3600000) d.append(el("span", "tname", techShort(t.name)));
          const label = `${t.name} · ${t.role} · ${techAge(age)}${from ? ` · ${far(metres(from, t.p))} dari pelanggan` : ""}`; d.setAttribute("aria-label", label); d.title = "";
          d.onmouseenter = () => { tip.textContent = label; tip.style.left = d.style.left; tip.style.top = d.style.top; tip.classList.toggle("low", y < 34); tip.hidden = false; };
          d.onmouseleave = () => { tip.hidden = true; };
          out.push(d); }
        layer.replaceChildren(...out);
      };
      box.techPaint = () => { if (!techOn()) { layer.hidden = true; return; } layer.hidden = false; techList().then((l) => { if (layer.isConnected || !box.isConnected) fill(l); }).catch(() => {}); };
      if (techOn()) { if (tekList) fill(tekList); box.techPaint(); }
      return layer;
    }
    function techButton(box) {
      const on = techOn(), b = el("button", `bm${on ? " on" : ""}`, "Tek"); b.type = "button"; b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Hide technicians" : "Show technicians (where the field team is now)";
      b.onclick = () => { ls.set(TECH_ON, !on); box.redraw?.(); }; return b;
    }
    // while a map with technicians is on screen, read them again every minute and move them in place
    setInterval(() => { if (!techOn() || document.hidden) return;
      const maps = [...document.querySelectorAll(".erp-dock .map, .erp-dock-full .map")].filter((m) => m.techPaint); if (!maps.length) return;
      tekList = null; for (const m of maps) m.techPaint(); }, 60000);
    // ---- the map as a brief for a technician ----
    // What's wrong, where, and how bad, readable on the map itself and in the picture it shares: a strip with the
    // severity and the counts, a legend, the problem customers named, labelled rings and a scale bar, the network boxes
    // from Planning's asset list (cached when Planning was opened in this browser), and the box most likely at fault.
    // Words on the map are Indonesian like the outage report, since the picture goes to the technicians.
    // A customer's condition: the customer list says online or not; the OLT's modem list says why it's down (LOS is a
    // cut or bent fibre, dying gasp is the power) and how strong the signal is (critical below −28 dBm, the ERP's line).
    // isolir red, offline white, online green; for an offline modem the colour here is its ring (why it's down)
    const KIND = { los: ["Putus (LOS)", INK.red], pwr: ["Mati listrik", INK.muted], off: ["Offline", INK.paper], weak: ["Redaman tinggi", INK.amber], iso: ["Isolir", INK.red], on: ["Online", INK.green] };
    const RANK = { on: 0, iso: 1, weak: 2, off: 3, pwr: 3, los: 4 }, DOWN = new Set(["los", "pwr", "off"]);
    const LEVEL = { high: ["BERAT", INK.red], mid: ["SEDANG", INK.amber], low: ["RINGAN", "#a3a4a3"], ok: ["NORMAL", INK.green] };
    function health(c, on = !!c.online) {
      if (c.isolir) return "iso";
      const o = modemOf(c).ont;
      if (!on) return o && /los/i.test(o.st) ? "los" : o && /dying|power/i.test(o.st) ? "pwr" : "off";
      return o && usable(o) && o.rx < -28 ? "weak" : "on";
    }
    const detail = (z) => (z.k === "weak" ? dbm(modemOf(z.c).ont?.rx) : `${z.k === "los" ? "LOS" : z.k === "pwr" ? "mati listrik" : "offline"}${z.t ? ` ${lama(Date.now() - z.t)}` : ""}`);
    // one customer's dot on a canvas, as the buttons look: down white with its ring, the rest filled; an online one small
    // and dark-edged; a dashed amber ring when it keeps reconnecting
    function paintDot(g, x, y, kind, r = 6, unst = false) {
      g.beginPath(); g.arc(x, y, r, 0, 7);
      if (DOWN.has(kind)) { g.fillStyle = INK.paper; g.fill(); g.lineWidth = kind === "los" ? 2.5 : 2; g.strokeStyle = kind === "off" ? "rgba(7,9,11,.9)" : KIND[kind][1]; if (kind === "pwr") g.setLineDash([2, 2]); g.stroke(); g.setLineDash([]); }
      else { g.fillStyle = KIND[kind][1]; g.fill(); g.lineWidth = kind === "on" ? (r < 4 ? 1 : 1.5) : 2; g.strokeStyle = kind === "on" ? "rgba(7,9,11,.85)" : "rgba(255,255,255,.9)"; g.stroke(); }
      if (unst) { g.beginPath(); g.arc(x, y, r + 3.5, 0, 7); g.setLineDash([3, 2]); g.lineWidth = 2; g.strokeStyle = INK.amber; g.stroke(); g.setLineDash([]); }
    }
    const shortName = (c) => String(c.nama || c.username || "").trim().split(/\s+/).slice(0, 2).join(" ");
    // From the drop log and the modem's own TR-069 report: when an offline customer went down (0 = unknown), and whether
    // an online one keeps reconnecting (4+ new sessions in 24 h, as on the Down? box)
    function downAt(c) {
      const u = lower(c.username), gone = drops?.off[u], inf = modemOf(c).dev?.inform, tr = inf ? Date.parse(inf) || 0 : 0;
      if (gone) return tr && tr >= gone.from - 60000 && tr <= gone.seen ? tr : gone.from;
      return tr;
    }
    const unstable = (c) => (drops?.u[lower(c.username)]?.s || []).filter((t) => t > Date.now() - 86400000).length >= 4;
    const lama = (ms) => durText(Math.max(60000, ms));
    const FRESH = 30 * 60000;
    function mark(z, replay) { // t: down since; u: unstable. Neither while replaying (they describe now)
      z.t = !replay && DOWN.has(z.k) ? downAt(z.c) : 0; z.u = !replay && (z.k === "on" || z.k === "weak") && unstable(z.c); return z;
    }
    // Replay: who was offline at time T. Someone down now was already down then if they were last seen online before T;
    // then the readings since T are wound back for those who went down and came back in between
    function offAt(T) {
      const off = new Set(Object.entries(drops?.off || {}).filter(([, o]) => o.from <= T).map(([u]) => u));
      for (const [t, gone, back] of [...(drops?.ev || [])].reverse()) { if (t <= T) break; for (const u of gone) off.delete(u); for (const u of back) off.add(u); }
      return off;
    }
    function replayBar(box) {
      const first = drops?.first || 0; if (!first || Date.now() - first < 15 * 60000) return null; // the log needs a past to replay
      const step = 15 * 60000, t0 = Math.max(first, Date.now() - 86400000), n = Math.max(1, Math.round((Date.now() - t0) / step));
      const bar = el("div", "replay"), lab = el("span"), rng = el("input"); rng.type = "range"; rng.min = "0"; rng.max = String(n); rng.step = "1";
      rng.setAttribute("aria-label", "Replay the last 24 hours");
      const at = (v) => (+v >= n ? 0 : t0 + +v * step), say = (v) => { const T = at(v); lab.textContent = T ? `Putar ulang · ${hhmm(T)}` : "Putar ulang · sekarang"; };
      rng.value = String(box.replayT ? Math.max(0, Math.round((box.replayT - t0) / step)) : n); say(rng.value);
      rng.oninput = () => say(rng.value);
      rng.onchange = () => { box.replayT = at(rng.value); box.replayFocus = true; box.redraw(); };
      if (box.replayFocus) { box.replayFocus = false; setTimeout(() => rng.focus(), 0); }
      bar.append(lab, rng); return bar;
    }
    // each customer's nearest FAT/ODP within 250 m, through a grid of ~330 m cells so a big router stays quick
    let boxGrid = null;
    function nearestBox(p, c) {
      if (!netList?.length) return null;
      const known = c?.customerDocId && boxOf?.get(c.customerDocId); if (known) return known; // the ERP's own port record
      if (boxGrid?.list !== netList) { const g = new Map();
        for (const a of netList) if (/FAT|ODP/.test(a.type)) { const k = `${Math.floor(a.p.lat / 0.003)},${Math.floor(a.p.lng / 0.003)}`; if (!g.has(k)) g.set(k, []); g.get(k).push(a); }
        boxGrid = { list: netList, g }; }
      const i = Math.floor(p.lat / 0.003), j = Math.floor(p.lng / 0.003); let best = null, bd = 250;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const x of boxGrid.g.get(`${i + a},${j + b}`) || []) { const d = metres(p, x.p); if (d < bd) { bd = d; best = x; } }
      return best;
    }
    // FAT/ODP/FDT/ODC with a location: from Planning's cached asset list, else read from the ERP itself (its FAT and
    // ODP lists, ~3 MB, once per 12 hours, kept slim in this browser). A box's ports name some of its customers
    // (customerId = the customer's document id): those customers are drawn to that box, the rest to the nearest one.
    let netList = null, netLoading = null, boxOf = null;
    const slimAsset = (a, type) => {
      const lat = num(a.lokasiKoordinat?.latitude ?? a.lat), lng = num(a.lokasiKoordinat?.longitude ?? a.lng); if (!lat || !lng) return null;
      const code = String(a.kodeAset || "").trim(), ids = Object.values(a.ports || {}).map((v) => v?.customerId).filter(Boolean);
      return { type, code: code.toUpperCase().startsWith(type) ? code : `${type} ${code}`, p: { lat, lng }, desa: a.desa || "", ...(ids.length ? { ids } : {}) };
    };
    const indexBoxes = (list) => { boxOf = new Map(); for (const a of list) for (const id of a.ids || []) boxOf.set(id, a); return (netList = list); };
    const netAssets = () => (netLoading ||= (async () => {
      const kept = await idbGet("boxes");
      if (kept?.list?.length && Date.now() - kept.at < 12 * 3600000) return indexBoxes(kept.list);
      try {
        const out = [];
        for (const type of ["FAT", "ODP"]) { const j = await api(`/api/pg-read/networkAssets?where=tipeAset%3A${type}`); for (const a of j.data || []) { const x = slimAsset(a, type); if (x) out.push(x); } }
        if (out.length) { idbPut("boxes", { at: Date.now(), list: out }); return indexBoxes(out); }
      } catch { if (kept?.list?.length) return indexBoxes(kept.list); }
      try { const cache = await caches.open(CACHE);
        for (const req of await cache.keys()) {
          if (!/networkAssets/.test(req.url) || !/OLT.*FAT|FAT.*OLT/.test(decodeURIComponent(req.url))) continue;
          const j = await (await cache.match(req)).json(), seen = new Set(), out = [];
          for (const a of j.data || []) {
            const type = String(a.tipeAset || "").toUpperCase(); if (seen.has(a.id) || !/^(FAT|ODP|FDT|ODC)$/.test(type)) continue; seen.add(a.id);
            const x = slimAsset(a, type); if (x) out.push(x);
          }
          return indexBoxes(out);
        }
      } catch {}
      return indexBoxes([]);
    })());
    // The way up on Nearby: the customer's OLT (their modem's, matched to the ERP's OLT record by its management IP or
    // name) and that OLT's router (the record's parent), placed from their saved locations; read once per 12 hours
    let upList = null, upLoading = null;
    const upAssets = () => (upLoading ||= (async () => {
      const kept = await idbGet("upPlaces"); if (kept?.list && Date.now() - kept.at < 12 * 3600000) return (upList = kept.list);
      try {
        const out = [];
        for (const type of ["OLT", "ROUTER"]) for (const a of (await api(`/api/pg-read/networkAssets?where=tipeAset%3A${type}`)).data || []) {
          const lat = num(a.lokasiKoordinat?.latitude), lng = num(a.lokasiKoordinat?.longitude); if (!lat || !lng) continue;
          out.push({ type, id: a.id, code: String(a.kodeAset || "").trim(), ip: a.ipManajemen || "", parentId: a.routerIndukId || "", parentCode: a.routerIndukCode || "", p: { lat, lng } });
        }
        idbPut("upPlaces", { at: Date.now(), list: out }); return (upList = out);
      } catch { return (upList = kept?.list || []); }
    })());
    function upPlaces(c) {
      const o = modemOf(c).ont; if (!o || !upList?.length) return null;
      const prof = onts?.olts.find((x) => x.id === o.pid), name = lower(prof?.name || o.olt), ip = prof?.ip || "";
      const olt = upList.find((a) => a.type === "OLT" && ((ip && a.ip === ip) || lower(a.code) === name)); if (!olt) return null;
      const ro = upList.find((a) => a.type === "ROUTER" && ((olt.parentId && a.id === olt.parentId) || (olt.parentCode && a.code === olt.parentCode)));
      return { olt, ro: ro || null };
    }
    const WAY = { ok: ["lancar", INK.green], warn: ["padat", INK.amber], net: ["putus", INK.red], off: ["belum terbaca", INK.muted], unk: ["dibaca…", INK.muted] };
    // the modem list and the asset list arrive after the first drawing: draw once more when they're in
    function waitForBrief(box) {
      if (!netList && !box.netWait) { box.netWait = true; netAssets().then(() => box.isConnected && box.redraw?.()); }
      if (box.dataset.what?.startsWith("near:") && !upList && !box.upWait) { box.upWait = true; upAssets().then(() => box.isConnected && box.redraw?.()); }
      if (!onts && !box.ontWait) { box.ontWait = true; ontIndex().then(() => box.isConnected && box.redraw?.()).catch(() => {}); }
      if (!box.moreWait) { box.moreWait = true; Promise.all([dropsOf(), acsIndex(), techIndex().catch(() => {})]).then(() => box.isConnected && box.redraw?.()).catch(() => {}); }
    }
    // The box most likely at fault: with two or more customers down, the FAT/ODP closest to all of them (least total
    // distance), if it's within 400 m of them on average. A pointer for where to look first, not a proof.
    function suspect(down) {
      if (down.length < 2 || !netList?.length) return null;
      const mid = { lat: down.reduce((a, z) => a + z.p.lat, 0) / down.length, lng: down.reduce((a, z) => a + z.p.lng, 0) / down.length };
      let best = null;
      for (const a of netList) { if (!/FAT|ODP/.test(a.type) || metres(mid, a.p) > 800) continue;
        const sum = down.reduce((t, z) => t + metres(z.p, a.p), 0); if (!best || sum < best.sum) best = { a, sum }; }
      return best && best.sum / down.length <= 400 ? { ...best.a, avg: Math.round(best.sum / down.length) } : null;
    }
    function severity(pts) {
      const n = {}; for (const z of pts) n[z.k] = (n[z.k] || 0) + 1;
      const act = pts.filter((z) => z.k !== "iso").length, down = (n.los || 0) + (n.pwr || 0) + (n.off || 0), weak = n.weak || 0;
      const lv = down >= 5 || (down >= 3 && down / Math.max(1, act) >= 0.25) || (n.los || 0) >= 3 ? "high" : down >= 2 || weak >= 3 ? "mid" : down || weak ? "low" : "ok";
      return { n, act, down, weak, lv };
    }
    // Everything the brief shows, in map pixels, so the map on screen and the shared picture are drawn from one plan.
    function briefScene({ pts, at, mpp, w, h, rings = [], me = null, about = {} }) {
      for (const z of pts) if (z.t === undefined) mark(z, about.replay);
      const sev = severity(pts), probs = pts.filter((z) => z.k !== "on" && z.k !== "iso").sort((a, b) => RANK[b.k] - RANK[a.k]);
      const down = pts.filter((z) => DOWN.has(z.k)), fault = suspect(down);
      const vil = new Map(); for (const z of (probs.length ? probs : pts)) { const d = z.c.desa ? titleCase(z.c.desa.trim()) : ""; if (d) vil.set(d, (vil.get(d) || 0) + 1); }
      const villages = [...vil].sort((a, b) => b[1] - a[1]);
      const title = sev.down ? `${sev.down} dari ${sev.act} pelanggan mati` : sev.weak ? `${sev.weak} dari ${sev.act} redaman tinggi` : `Semua ${sev.act} pelanggan online`;
      const counts = ["los", "pwr", "off", "weak", "iso", "on"].filter((k) => sev.n[k]).map((k) => `${sev.n[k]} ${KIND[k][0].toLowerCase()}`).join(" · ");
      const sub = [about.what, villages.slice(0, 3).map(([d]) => d).join(", "), about.replay ? `per ${hhmm(about.replay)} (putar ulang)` : about.since ? `sejak ${hhmm(about.since)}` : `per ${hhmm(Date.now())}`].filter(Boolean).join(" · ");
      const inView = ([x, y], m = 0) => x >= -m && y >= -m && x <= w + m && y <= h + m;
      let assets = (netList || []).map((a) => ({ ...a, xy: at(a.p) })).filter((a) => inView(a.xy, 10));
      // zoomed out, hundreds of boxes bury the customers: keep the ones near a problem (200 m), at most 80
      // (the problems put in ~330 m cells first: every box against every problem froze the whole-network map)
      if (assets.length > 80) { const cell = new Map(), key = (p, a = 0, b = 0) => `${Math.floor(p.lat / 0.003) + a},${Math.floor(p.lng / 0.003) + b}`;
        for (const z of probs) { const k = key(z.p); (cell.get(k) || cell.set(k, []).get(k)).push(z); }
        const near = (a) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const z of cell.get(key(a.p, i, j)) || []) if (metres(z.p, a.p) <= 200) return true; return false; };
        const out = []; for (const a of assets) { if (near(a)) out.push(a); if (out.length >= 80) break; } assets = out; }
      const faultXY = fault ? at(fault.p) : null;
      // name the problems where there's room: beside the dot, else the other side, above or below; never over the strip,
      // the legend or another name
      const used = [[0, 0, w, about.bar ? 100 : 72], [0, h - 58, w, h]], labels = [];
      const free = (r) => r[0] >= 4 && r[2] <= w - 40 && used.every((u) => r[2] < u[0] || r[0] > u[2] || r[3] < u[1] || r[1] > u[3]);
      // each customer's nearest FAT/ODP: a line from every down customer to theirs, and on each box with any down a count
      // of down / all its customers on this map ("3/5"); half or more down with 2+ is the box to suspect
      const groups = new Map();
      for (const z of pts) { if (z.k === "iso" || z.me && !DOWN.has(z.k)) continue; const a = nearestBox(z.p, z.c); if (!a) continue; z.box = a; z.known = a === boxOf?.get(z.c.customerDocId);
        let g = groups.get(a.code); if (!g) groups.set(a.code, (g = { a, down: 0, all: 0, desa: new Map() })); g.all++; if (DOWN.has(z.k)) g.down++;
        if (z.c.desa) g.desa.set(z.c.desa, (g.desa.get(z.c.desa) || 0) + 1); }
      const fats = [...groups.values()].filter((g) => g.down).map((g) => ({ ...g, bad: g.down >= 2 && g.down / g.all >= 0.5, xy: at(g.a.p) }))
        .sort((a, b) => b.bad - a.bad || b.down - a.down || b.down / b.all - a.down / a.all);
      // the area map draws the down customers' lines; Nearby every customer's (online faint, down bright, the ERP's own
      // record solid, the nearest box dashed) and a count on every box
      const all = !!about.near, linked = (all ? pts.filter((z) => z.box && !z.me) : down.filter((z) => z.box));
      const links = linked.map((z) => [at(z.p), at(z.box.p), `${DOWN.has(z.k) ? "dn" : "up"}${z.known ? " known" : ""}`]).filter(([a, b]) => inView(a, 40) || inView(b, 40));
      if (all) for (const g of groups.values()) if (!g.down) fats.push({ ...g, bad: false, xy: at(g.a.p) });
      if (faultXY) used.push([faultXY[0] - 18, faultXY[1] - 18, faultXY[0] + 18, faultXY[1] + 18], [faultXY[0] - 75, faultXY[1] + 18, faultXY[0] + 75, faultXY[1] + 40]); // the ring and its tag
      for (const z of probs) { if (labels.length >= 14) break;
        const [x, y] = at(z.p); if (!inView([x, y])) continue;
        const text = `${shortName(z.c)} · ${detail(z)}`, tw = text.length * 6.3 + 12, th = 18;
        const r = [[x + 9, y - th / 2], [x - 9 - tw, y - th / 2], [x - tw / 2, y - 12 - th], [x - tw / 2, y + 12]].map(([a, b]) => [a, b, a + tw, b + th]).find(free);
        if (r) { used.push(r); labels.push({ x: r[0], y: r[1], w: tw, text, k: z.k, c: z.c }); }
      }
      // villages (where 3+ of the map's customers live), named at their middle with the field team that covers them
      const vg = new Map();
      for (const z of pts) { if (!z.c.desa) continue; const d = titleCase(z.c.desa.trim()); let v = vg.get(d); if (!v) vg.set(d, (v = { n: 0, la: 0, lo: 0 })); v.n++; v.la += z.p.lat; v.lo += z.p.lng; }
      const vlabels = [];
      for (const [d, v] of [...vg].sort((a, b) => b[1].n - a[1].n)) { if (v.n < 3 || vlabels.length >= 12) continue;
        const [x, y] = at({ lat: v.la / v.n, lng: v.lo / v.n }); if (!inView([x, y])) continue;
        const tl = teamsFor(d), team = (tl.find((t) => teamKind(t.name) === "field") || tl[0])?.name || "";
        const tw = Math.max(d.length * 6.6, team.length * 5.4) + 8, hh = team ? 13 : 7; // at the middle, else nudged until it's clear
        const spot = [[0, 0], [0, -28], [0, 28], [-tw * 0.7, 0], [tw * 0.7, 0], [-tw * 0.6, -26], [tw * 0.6, 26], [tw * 0.6, -26], [-tw * 0.6, 26]]
          .map(([dx, dy]) => [x + dx, y + dy]).find(([a, b]) => free([a - tw / 2, b - 13, a + tw / 2, b + hh]));
        if (!spot) continue; used.push([spot[0] - tw / 2, spot[1] - 13, spot[0] + tw / 2, spot[1] + hh]); vlabels.push({ x: spot[0], y: spot[1], d, team }); }
      // the counts last (names and villages first), only on boxes with 2+ down: a lone "1/1" is just the line
      const badges = [];
      for (const g of fats) { if (badges.length >= (all ? 30 : 15) || (all ? !g.down && g.all < 2 : g.down < 2) || !inView(g.xy)) continue; const text = `${g.down}/${g.all}`, tw = text.length * 6 + 10, r = [g.xy[0] + 6, g.xy[1] - 20, g.xy[0] + 6 + tw, g.xy[1] - 4];
        if (!free(r) && !g.bad) continue; used.push(r); badges.push({ x: r[0], y: r[1], w: tw, text, bad: g.bad, calm: !g.down, code: g.a.code }); }
      const shown = assets.length <= 30; // codes only when they fit; the squares always
      const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((m) => m / mpp <= 110).pop() || 10;
      const legend = ["los", "pwr", "off", "weak", "iso", "on"].filter((k) => sev.n[k]).map((k) => [k, KIND[k][0]]);
      if (assets.length) legend.push(["box", "FAT / ODP"]);
      if (fault) legend.push(["fault", "Cek di sini"]);
      if (links.length) legend.push(["link", all ? "Garis ke FAT/ODP (putus-putus: terdekat) · mati/semua" : "Garis ke FAT/ODP terdekat · mati/semua"]);
      if (all && pts.some((z) => z.sg === "warn")) legend.push(["sgwarn", "Redaman −26…−28"]);
      if (all && pts.some((z) => z.sg === "none" && !z.me)) legend.push(["sgnone", "Modem tidak ditemukan"]);
      if (pts.some((z) => z.t && Date.now() - z.t < FRESH)) legend.push(["fresh", "Baru mati (< 30 mnt)"]);
      if (all && down.some((z) => z.t)) legend.push(["age", "Lama mati di samping titik (m/j/h); pudar: lebih dari sehari"]);
      if (pts.some((z) => z.u)) legend.push(["unst", "Tidak stabil (4+ sambung ulang/24 jam)"]);
      const dots = pts.map((z) => ({ ...z, xy: at(z.p) })).filter((z) => inView(z.xy, 8)).sort((a, b) => RANK[a.k] - RANK[b.k]);
      // the way up (Nearby): customer → OLT → router in the Way up's colour; a place off the map gets its tag at the edge
      let way = null;
      if (all && about.up && me) {
        const v = about.path?.v?.[0] || "unk", nodes = [[me[0], me[1]], at(about.up.olt.p), ...(about.up.ro ? [at(about.up.ro.p)] : [])];
        const edge = (a, b) => { if (inView(b, -28)) return [b[0], b[1], false]; // off the map: where the line leaves it, 28 px in
          const lo = [28, 74], hi = [w - 28, h - 64]; let t = 1;
          for (let i = 0; i < 2; i++) { const d = b[i] - a[i]; if (!d) continue; const tt = ((d > 0 ? hi[i] : lo[i]) - a[i]) / d; if (tt > 0 && tt < t) t = tt; }
          return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, true]; };
        const km = (p) => { const d = metres(about.near.lat != null ? about.near : pts[0].p, p); return d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1).replace(".", ",")} km`; };
        const tags = [{ at: edge(nodes[0], nodes[1]), text: `${about.up.olt.code} · ${km(about.up.olt.p)}`, kind: "olt" }];
        if (about.up.ro) tags.push({ at: edge(nodes[0], nodes[2]), text: `${about.up.ro.code} · ${km(about.up.ro.p)}`, kind: "ro" });
        way = { v, nodes, tags, say: `Jalur naik: ${about.up.olt.code}${about.up.ro ? ` → ${about.up.ro.code}` : ""} · ${WAY[v][0]}` };
        legend.push(["way", `Jalur naik ke OLT/router · ${WAY[v][0]}`]);
      }
      return { w, h, dots, sev, title, counts, sub, villages, probs, labels, rings, me, assets, shown, fault, faultXY, legend, scale: { px: nice / mpp, label: nice >= 1000 ? `${nice / 1000} km` : `${nice} m` }, about, noNet: netList && !netList.length, fats, links, badges, vlabels, way };
    }
    // below the dots: the network boxes and the suspected one; above them: names, strip, legend, scale
    function briefUnder(s) {
      const out = [], NS = "http://www.w3.org/2000/svg";
      for (const v of s.vlabels) { const d = el("span", "vlbl", v.d); d.style.left = `${v.x}px`; d.style.top = `${v.y}px`; if (v.team) d.append(el("small", null, v.team)); out.push(d); }
      if (s.links.length) { const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "links"); svg.setAttribute("width", s.w); svg.setAttribute("height", s.h);
        for (const [[x1, y1], [x2, y2], cls] of s.links) { const l = document.createElementNS(NS, "line"); if (cls) l.setAttribute("class", cls); l.setAttribute("x1", x1); l.setAttribute("y1", y1); l.setAttribute("x2", x2); l.setAttribute("y2", y2); svg.append(l); }
        out.push(svg); }
      if (s.way) { const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", `way ${s.way.v}`); svg.setAttribute("width", s.w); svg.setAttribute("height", s.h);
        const pl = document.createElementNS(NS, "polyline"); pl.setAttribute("points", s.way.nodes.map((p) => p.join(",")).join(" ")); svg.append(pl);
        for (const p of s.way.nodes.slice(1)) { const c = document.createElementNS(NS, "rect"); c.setAttribute("x", p[0] - 5); c.setAttribute("y", p[1] - 5); c.setAttribute("width", 10); c.setAttribute("height", 10); c.setAttribute("transform", `rotate(45 ${p[0]} ${p[1]})`); svg.append(c); }
        out.push(svg);
        for (const t of s.way.tags) { const d = el("span", `uptag ${s.way.v}${t.at[2] ? " edge" : ""}`, `${/^(OLT|RO)\b/i.test(t.text) ? "" : t.kind === "olt" ? "OLT " : "Router "}${t.text}${t.at[2] ? " →" : ""}`); d.style.left = `${t.at[0]}px`; d.style.top = `${t.at[1]}px`; out.push(d); } }
      for (const a of s.assets) { const d = el("span", `asset ${a.type.toLowerCase()}`); d.style.left = `${a.xy[0]}px`; d.style.top = `${a.xy[1]}px`; d.title = a.code;
        if (s.shown && a.code !== s.fault?.code) d.append(el("i", null, a.code)); out.push(d); }
      if (s.faultXY) { const f = el("span", "fault"); f.style.left = `${s.faultXY[0]}px`; f.style.top = `${s.faultXY[1]}px`; f.append(el("i", null, `Cek di sini · ${s.fault.code}`)); out.push(f); }
      return out;
    }
    function briefOver(s) {
      const out = [];
      for (const b of s.badges) { const d = el("span", `fcnt${b.bad ? " bad" : b.calm ? " calm" : ""}`, b.text); d.style.left = `${b.x}px`; d.style.top = `${b.y}px`; d.title = `${b.code}: ${b.text} pelanggan mati`; out.push(d); }
      for (const [x, y, R, t] of s.rings) { const l = el("span", "ringlbl", t); l.style.left = `${x}px`; l.style.top = `${y - R}px`; out.push(l); }
      if (s.me) { const l = el("span", "melbl", s.me[2]); l.style.left = `${s.me[0]}px`; l.style.top = `${s.me[1]}px`; out.push(l); }
      for (const l of s.labels) { const d = el("span", `plbl ${l.k}`, l.text); d.style.left = `${l.x}px`; d.style.top = `${l.y}px`; out.push(d); }
      const strip = el("div", "brief"), lv = LEVEL[s.sev.lv], badge = el("b", `lv ${s.sev.lv}`, lv[0]);
      const t = el("div", "bt"); t.append(badge, el("span", null, s.title)); strip.append(t, el("div", "bs", s.sub));
      if (s.fault) strip.append(el("div", "bf", `Cek di sini: ${s.fault.code} (rata-rata ${s.fault.avg} m dari yang mati)`));
      if (s.way) { const b = el("div", `bw ${s.way.v}`, s.way.say); if (s.about.path?.v?.[1]) b.title = s.about.path.v[1]; strip.append(b); }
      out.push(strip);
      const leg = el("div", "legend"); for (const [k, label] of s.legend) { const i = el("span"); i.append(el("i", `k ${k}`), label); leg.append(i); }
      if (s.about.replay) strip.classList.add("replaying");
      const sc = el("div", "scale"), north = el("span", "north", "U"); north.title = "Utara: atas peta selalu utara"; north.setAttribute("aria-label", "North is up");
      sc.append(el("i"), s.scale.label, north); sc.firstChild.style.width = `${Math.round(s.scale.px)}px`;
      const foot = el("div", "foot"); foot.append(sc, leg); out.push(foot);
      return out;
    }
    // The note that goes with the picture: severity, where to look, and the problem customers with phone and location.
    function briefText(s) {
      const link = (p) => `https://www.google.com/maps?q=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
      const lines = [`*GANGGUAN ${LEVEL[s.sev.lv][0]}* · ${s.title}`, s.about.what || "", s.counts];
      if (s.villages.length) lines.push(`Desa: ${s.villages.slice(0, 6).map(([d, n]) => { const tl = teamsFor(d), t = (tl.find((x) => teamKind(x.name) === "field") || tl[0])?.name; return `${d} (${n}${t ? `, ${t}` : ""})`; }).join(", ")}`);
      if (s.fats.some((g) => g.down)) lines.push(`Per FAT/ODP terdekat: ${s.fats.filter((g) => g.down).slice(0, 6).map((g) => `${g.a.code} ${g.down}/${g.all} mati`).join(", ")}`);
      if (s.fault) lines.push(`Cek di sini: ${s.fault.code} (perkiraan) ${link(s.fault.p)}`);
      if (s.way) lines.push(s.way.say);
      for (const k of ["los", "pwr", "off", "weak"]) {
        const l = s.probs.filter((z) => z.k === k); if (!l.length) continue;
        lines.push("", `${KIND[k][0]} (${l.length}):`);
        l.slice(0, 20).forEach((z, i) => lines.push(`${i + 1}. ${z.c.nama || z.c.username} (${z.c.username})${k === "weak" ? ` · ${detail(z)}` : z.t ? ` · mati ${lama(Date.now() - z.t)}` : ""}${z.c.phone ? ` · ${z.c.phone}` : ""} · ${link(z.p)}`));
        if (l.length > 20) lines.push(`… dan ${l.length - 20} lagi`);
      }
      lines.push("", `Dibuat ${wib()} WIB`);
      return lines.filter((x, i, a) => x !== "" || (i > 0 && a[i - 1] !== "")).join("\n");
    }
    // The picture: the map's own tiles (those that allow it; Google's satellite doesn't, so that one shares on plain
    // dark) with the brief drawn on top, at twice the size for a phone screen.
    async function briefPng(box) {
      const s = box.scene, w = s.w, h = s.h, k = 2, cv = el("canvas"); cv.width = w * k; cv.height = h * k;
      const g = cv.getContext("2d"); g.scale(k, k); g.fillStyle = "#0f1214"; g.fillRect(0, 0, w, h);
      const imgs = [...box.querySelectorAll(".tiles:not(.ghost) img")]; // not the old view on its way out
      g.filter = imgs[0] ? getComputedStyle(imgs[0]).filter : "none";
      await Promise.all(imgs.map((im) => new Promise((ok) => { const i = new Image(); i.crossOrigin = "anonymous";
        i.onload = () => { try { g.drawImage(i, parseFloat(im.style.left), parseFloat(im.style.top), 256, 256); } catch {} ok(); }; i.onerror = () => ok(); i.src = im.src; })));
      g.filter = "none";
      const font = (wt, px) => { g.font = `${wt} ${px}px Inter, ui-sans-serif, system-ui, sans-serif`; };
      const pill = (x, y, ww, hh, r, fill) => { g.beginPath(); g.roundRect(x, y, ww, hh, r); g.fillStyle = fill; g.fill(); };
      const dot = (x, y, kind, r = 6) => paintDot(g, x, y, kind, r);
      for (const [x, y, R] of s.rings) { g.beginPath(); g.arc(x, y, R, 0, 7); g.lineWidth = 1.5; g.strokeStyle = "rgba(233,225,220,.6)"; g.stroke(); }
      g.shadowColor = "#000"; g.shadowBlur = 3; g.textAlign = "center";
      for (const v of s.vlabels) { font(600, 10); g.fillStyle = "rgba(233,225,220,.7)"; g.fillText(v.d.toUpperCase(), v.x, v.y + (v.team ? -1 : 3)); if (v.team) { font(500, 9); g.fillStyle = "rgba(170,200,255,.85)"; g.fillText(v.team, v.x, v.y + 10); } }
      g.shadowBlur = 0; g.textAlign = "start";
      for (const [[x1, y1], [x2, y2], cls = "dn"] of s.links) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.lineWidth = 1; g.setLineDash(/known/.test(cls) ? [] : [3, 3]); g.strokeStyle = /dn/.test(cls) ? "rgba(239,239,237,.75)" : "rgba(239,239,237,.4)"; g.stroke(); } g.setLineDash([]);
      if (s.way) { const col = WAY[s.way.v][1]; g.beginPath(); s.way.nodes.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineWidth = 2.5; g.strokeStyle = col; g.setLineDash([8, 5]); g.stroke(); g.setLineDash([]);
        font(600, 10); for (const t of s.way.tags) { const text = `${/^(OLT|RO)\b/i.test(t.text) ? "" : t.kind === "olt" ? "OLT " : "Router "}${t.text}`, tw = g.measureText(text).width + 10; pill(t.at[0] - tw / 2, t.at[1] - 20, tw, 15, 3, "rgba(9,11,12,.92)"); g.fillStyle = col; g.fillText(text, t.at[0] - tw / 2 + 5, t.at[1] - 9); } }
      for (const a of s.assets) { g.fillStyle = INK.blue; g.strokeStyle = INK.canvas; g.lineWidth = 1.5; g.fillRect(a.xy[0] - 4, a.xy[1] - 4, 8, 8); g.strokeRect(a.xy[0] - 4, a.xy[1] - 4, 8, 8);
        if (s.shown && a.code !== s.fault?.code) { font(500, 10); g.fillStyle = "rgba(170,200,255,.95)"; g.fillText(a.code, a.xy[0] + 7, a.xy[1] + 3); } }
      if (s.faultXY) { const [x, y] = s.faultXY; g.beginPath(); g.arc(x, y, 16, 0, 7); g.setLineDash([4, 3]); g.lineWidth = 2.5; g.strokeStyle = INK.red; g.stroke(); g.setLineDash([]);
        font(600, 11); const t = `Cek di sini · ${s.fault.code}`, tw = g.measureText(t).width + 12; pill(x - tw / 2, y + 20, tw, 18, 4, INK.red); g.fillStyle = "#fff"; g.fillText(t, x - tw / 2 + 6, y + 33); }
      const unst = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.setLineDash([3, 2]); g.lineWidth = 2; g.strokeStyle = INK.amber; g.stroke(); g.setLineDash([]); };
      for (const z of s.dots) if (!z.me) { if (z.k === "on" && z.sg === "none") g.globalAlpha = .45; dot(z.xy[0], z.xy[1], z.k, RANK[z.k] > 1 ? 6.5 : 5); g.globalAlpha = 1; if (z.u) unst(z.xy[0], z.xy[1], 9.5);
        if (z.k === "on" && z.sg === "warn") { g.beginPath(); g.arc(z.xy[0], z.xy[1], 7, 0, 7); g.lineWidth = 2; g.strokeStyle = INK.amber; g.stroke(); }
        if (z.t && Date.now() - z.t < FRESH) { g.beginPath(); g.arc(z.xy[0], z.xy[1], 11, 0, 7); g.lineWidth = 1.5; g.strokeStyle = "rgba(239,239,237,.7)"; g.stroke(); } }
      for (const b of s.badges) { font(700, 10); pill(b.x, b.y, b.w, 16, 3, b.bad ? INK.red : "rgba(9,11,12,.92)"); g.fillStyle = b.bad ? "#fff" : b.calm ? INK.muted : INK.paper; g.fillText(b.text, b.x + 5, b.y + 12); }
      if (s.me) { const [x, y, name] = s.me; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fillStyle = INK.bone; g.fill(); g.lineWidth = 3; g.strokeStyle = INK.canvas; g.stroke();
        font(600, 12); const tw = g.measureText(name).width + 12; pill(x - tw / 2, y + 12, tw, 20, 4, "rgba(233,225,220,.95)"); g.fillStyle = INK.canvas; g.fillText(name, x - tw / 2 + 6, y + 26); }
      for (const [x, y, R, t] of s.rings) { font(500, 10); const tw = g.measureText(t).width + 8; pill(x - tw / 2, y - R - 8, tw, 16, 3, "rgba(9,11,12,.85)"); g.fillStyle = INK.bone; g.fillText(t, x - tw / 2 + 4, y - R + 4); }
      for (const l of s.labels) { font(500, 11); pill(l.x, l.y, l.w, 18, 4, "rgba(9,11,12,.9)"); g.fillStyle = KIND[l.k][1]; g.fillRect(l.x, l.y + 3, 2.5, 12); g.fillStyle = INK.paper; g.fillText(l.text, l.x + 7, l.y + 13); }
      // strip
      pill(8, 8, w - 16, s.fault || s.way ? 62 : 46, 6, "rgba(9,11,12,.92)");
      const lv = LEVEL[s.sev.lv]; font(700, 11); const bw = g.measureText(lv[0]).width + 12; pill(16, 15, bw, 18, 3, lv[1]); g.fillStyle = s.sev.lv === "high" ? "#fff" : INK.canvas; g.fillText(lv[0], 22, 28);
      font(600, 13); g.fillStyle = INK.paper; g.fillText(s.title, 16 + bw + 8, 28, w - bw - 48);
      font(400, 11); g.fillStyle = INK.body; g.fillText(s.sub, 16, 46, w - 32);
      if (s.fault) { font(500, 11); g.fillStyle = "#ff8a7a"; g.fillText(`Cek di sini: ${s.fault.code} (rata-rata ${s.fault.avg} m dari yang mati)`, 16, 62, w - 32); }
      else if (s.way) { font(500, 11); g.fillStyle = WAY[s.way.v][1]; g.fillText(s.way.say, 16, 62, w - 32); }
      // legend and scale
      font(500, 11); const items = [], lines = [[]]; let x = 0;
      for (const [k, l] of s.legend) { const iw = g.measureText(l).width + 13; if (x && x + iw > w - 40) { lines.push([]); x = 0; } lines.at(-1).push([k, l, x]); x += iw + 10; }
      const fh = 30 + lines.length * 16; pill(8, h - fh - 6, w - 16, fh, 6, "rgba(9,11,12,.88)");
      const sy = h - fh + 12; g.fillStyle = INK.bone; g.fillRect(16, sy, s.scale.px, 1.5); g.fillRect(16, sy - 5, 1.5, 6); g.fillRect(16 + s.scale.px - 1.5, sy - 5, 1.5, 6); g.fillText(s.scale.label, 22 + s.scale.px, sy + 4);
      // north arrow at the scale's right end (U = utara)
      const nx = w - 24; g.beginPath(); g.moveTo(nx, sy - 12); g.lineTo(nx - 5, sy - 4); g.lineTo(nx + 5, sy - 4); g.closePath(); g.fill();
      font(700, 10); g.textAlign = "center"; g.fillText("U", nx, sy + 7); g.textAlign = "start"; font(500, 11);
      lines.forEach((row, i) => { const ly = sy + 22 + i * 16; for (const [k, l, lx] of row) { const x0 = 16 + lx;
        if (k === "box") { g.fillStyle = INK.blue; g.fillRect(x0, ly - 8, 8, 8); }
        else if (k === "fault") { g.beginPath(); g.arc(x0 + 4, ly - 4, 5, 0, 7); g.setLineDash([2, 2]); g.lineWidth = 1.5; g.strokeStyle = INK.red; g.stroke(); g.setLineDash([]); }
        else if (k === "link") { g.fillStyle = "rgba(239,239,237,.6)"; g.fillRect(x0 - 1, ly - 4.5, 10, 1); }
        else if (k === "unst") { dot(x0 + 4, ly - 4, "on", 3); unst(x0 + 4, ly - 4, 5.5); }
        else if (k === "fresh") { dot(x0 + 4, ly - 4, "off", 3); g.beginPath(); g.arc(x0 + 4, ly - 4, 5.5, 0, 7); g.lineWidth = 1; g.strokeStyle = "rgba(239,239,237,.7)"; g.stroke(); }
        else dot(x0 + 4, ly - 4, k, 4);
        g.fillStyle = INK.bone; g.fillText(l, x0 + 13, ly); } });
      return cv;
    }
    // each online modem's redaman by its dot: the dB button shows them all (kept in this browser); redaman tinggi (below
    // −28 dBm) shows either way, unless its name label already says it. Past 600 in view only those, until you zoom in.
    const RXON = "erpDock.mapRx";
    function rxTags(list, named = new Set()) { // [customer, x, y] on the map
      const all = !!ls.get(RXON, false), out = []; let n = 0;
      for (const [c, x, y] of list) { const o = modemOf(c).ont; if (!o || !usable(o)) continue; const crit = o.rx < -28;
        if (crit ? named.has(c) : !all || n++ >= 600) continue;
        const t = el("span", `mrx ${sigLevel(o.rx)}`, o.rx.toFixed(1).replace(".", ",")); t.style.left = `${x}px`; t.style.top = `${y}px`; out.push(t); }
      return out;
    }
    function rxButton(box) {
      const on = !!ls.get(RXON, false), b = el("button", `bm${on ? " on" : ""}`, "dB"); b.type = "button"; b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Hide the redaman (redaman tinggi stays)" : "Show every modem's redaman"; b.setAttribute("aria-label", "Redaman on the map");
      b.onclick = () => { ls.set(RXON, !on); box.redraw(); }; return b;
    }
    function baseButton(box, kind) {
      const b = el("button", "bm", kind === "sat" ? "Map" : "Sat"); b.type = "button"; b.title = kind === "sat" ? "Street map" : "Satellite";
      b.onclick = () => { ls.set(BASEMAP, kind === "sat" ? "dark" : "sat"); box.redraw(); }; return b;
    }
    // Maintenance SPKs from the map: with SPK on, every box with customers down gets a + to pick it, and each picked box
    // becomes one Maintenance Jaringan Umum SPK for the chosen team, at the box's place (the form's own manual SPK with a
    // location), titled for the technician: "Perbaikan FAT X · 5/8 pelanggan mati". Saved as Bulk SPK saves them.
    function spkButton(box) {
      const on = !!box.spk, b = el("button", `bm${on ? " on" : ""}`, "SPK"); b.type = "button"; b.setAttribute("aria-pressed", String(on));
      b.title = on ? "Stop making SPKs" : "Make Maintenance SPKs: pick the boxes with customers down"; b.setAttribute("aria-label", "Make SPKs from the map");
      b.onclick = () => { box.spk = on ? null : { picked: new Map(), team: "", date: todayIso(), armed: 0, msg: "" }; box.redraw(); }; return b;
    }
    let spkTeams = null; // Planning's own team list, read once
    const boxDesa = (g) => g.a.desa || [...(g.desa || [])].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const spkTitle = (g) => `Perbaikan ${g.a.code} · ${g.down}/${g.all} pelanggan mati`;
    function spkLayer(box, s) {
      const st = box.spk; if (!st) return [];
      const out = [];
      for (const g of s.fats) {
        const k = g.a.code, on = st.picked.has(k), b = el("button", `spkpick${on ? " on" : ""}`, on ? "✓" : "+"); b.type = "button";
        b.style.left = `${g.xy[0]}px`; b.style.top = `${g.xy[1]}px`; b.title = `${k}: ${g.down}/${g.all} pelanggan mati`; b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-label", `SPK for ${k}`);
        b.onclick = (e) => { e.stopPropagation(); if (on) st.picked.delete(k); else st.picked.set(k, g); st.armed = 0; st.msg = ""; box.redraw(); };
        out.push(b);
      }
      out.push(spkSheet(box));
      return out;
    }
    function spkSheet(box) {
      const st = box.spk, list = [...st.picked.values()], sheet = el("div", "spksheet");
      sheet.addEventListener("pointerdown", (e) => e.stopPropagation());
      const btn = (t, fn, cls = "copy") => { const b = el("button", cls, t); b.type = "button"; b.onclick = fn; return b; };
      sheet.append(el("b", null, list.length ? `${list.length} SPK${list.length > 1 ? "s" : ""}, Maintenance Jaringan Umum` : "SPK: click + on the boxes to send a technician to"));
      for (const g of list) sheet.append(el("span", "sub", spkTitle(g)));
      if (st.msg) sheet.append(el("span", st.ok ? "good" : "late", st.msg));
      const row = el("span", "acts");
      if (list.length && !st.ok) {
        const sel = el("select"); sel.setAttribute("aria-label", "Team");
        if (!spkTeams) { sel.append(new Option("Loading teams…", "")); spkTeams = spkLists().catch((e) => ({ err: e.message })); spkTeams.then(() => box.isConnected && box.redraw()); }
        else spkTeams.then((L) => {
          if (L.err) { sel.append(new Option(`No teams: ${L.err}`, "")); return; }
          // the field team that covers the first box's village, until one is picked
          if (!st.team) { const vil = fold(boxDesa(list[0])), want = vil && teamsFor(vil).filter((t) => teamKind(t.name) === "field").map((t) => fold(t.name));
            st.team = L.teams.find((t) => want?.includes(fold(t.namaTim || "")))?.id || ""; }
          sel.append(new Option("Team…", ""));
          for (const t of L.teams) sel.append(new Option(t.namaTim || t.id, t.id, false, t.id === st.team));
        });
        sel.onchange = () => { st.team = sel.value; st.armed = 0; };
        const date = el("input"); date.type = "date"; date.value = st.date; date.onchange = () => { st.date = date.value; st.armed = 0; };
        const go = btn(st.armed > Date.now() ? `Press again: make ${list.length}` : `Make ${list.length} SPK${list.length > 1 ? "s" : ""}`, () => {
          if (!st.team) { st.msg = "Pick the team first."; return box.redraw(); }
          if (!(st.armed > Date.now())) { st.armed = Date.now() + 5000; box.redraw(); setTimeout(() => box.isConnected && box.redraw(), 5100); return; }
          spkMake(box, list);
        }, "copy primary");
        row.append(sel, date, go);
      }
      row.append(btn(st.ok ? "Done" : "Cancel", () => { box.spk = null; box.redraw(); }));
      sheet.append(row);
      return sheet;
    }
    // all the picked boxes in one save (all made, or none), then Daftar SPK's copy refreshed, as Bulk SPK does
    async function spkMake(box, list) {
      const st = box.spk; st.armed = 0; st.msg = "Making the SPKs…"; box.redraw();
      try {
        const L = await spkTeams, db = L.db, team = L.teams.find((t) => t.id === st.team);
        const [y, m, d] = st.date.split("-").map(Number), day = new Date(y, m - 1, d), now = new Date(), when = day.toDateString() === now.toDateString() ? now : day;
        const writes = list.map((g) => {
          const id = Array.from(crypto.getRandomValues(new Uint8Array(20)), (n) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[n % 62]).join("");
          return { update: { name: `${db}/documents/workOrders/${id}`, fields: {
              name: S(spkTitle(g)), status: S("Baru"), workOrderType: S("Maintenance Jaringan Umum"), scheduledDate: { timestampValue: when.toISOString() },
              assignedTeamId: S(st.team), assignmentType: S("team"), assignedEmployeeIds: { arrayValue: {} }, assignedEmployeeNames: { arrayValue: {} },
              tasks: { arrayValue: {} }, installationTasks: { arrayValue: {} }, progress: { mapValue: { fields: { total: I(1), completed: I(0) } } },
              target: { mapValue: { fields: { type: S("manual"), lat: D(g.a.p.lat), lng: D(g.a.p.lng) } } }, projectId: { nullValue: null }, bukanProyek: B(true),
              ...(team && !(team.anggotaIds || []).length ? { teamEmptyAtCreate: B(true) } : {}) } },
            updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }, { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
            currentDocument: { exists: false } };
        });
        await fsCall(`${db}/documents:commit`, { writes });
        const auth = await fsToken(), res = await realFetch("/api/spk/mirror", { method: "POST", headers: auth ? { authorization: auth } : {} }).catch(() => null);
        st.ok = true; st.msg = `${list.length} SPK${list.length > 1 ? "s" : ""} made for ${team?.namaTim || "the team"}${res?.ok ? "" : ", not in Daftar SPK yet (opening Technical → Misi adds them)"}.`; st.picked.clear();
      } catch (e) { st.msg = `Not made: ${e.message}`; }
      box.redraw();
    }
    function shareButton(box) {
      const b = el("button", null, "⇪"); b.type = "button"; b.title = "Share with a technician: copies a picture of this map, then the note"; b.setAttribute("aria-label", "Share with a technician");
      b.onclick = () => {
        const png = briefPng(box).then((cv) => new Promise((ok) => cv.toBlob(ok, "image/png")));
        const sheet = el("div", "sharesheet"), msg = el("span", null, "Making the picture…"), acts = el("span");
        const done = el("button", "copy", "Close"); done.type = "button"; done.onclick = () => sheet.remove();
        const note = el("button", "copy", "Copy note"); note.type = "button"; note.onclick = () => copy(briefText(box.scene), note);
        const save = el("button", "copy", "Save PNG"); save.type = "button";
        save.onclick = () => png.then((bl) => { const a = el("a"); a.href = URL.createObjectURL(bl); a.download = `gangguan-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
        acts.append(note, save, done); sheet.append(msg, acts); box.querySelector(".sharesheet")?.remove(); box.append(sheet);
        sheet.addEventListener("pointerdown", (e) => e.stopPropagation());
        (navigator.clipboard?.write ? navigator.clipboard.write([new ClipboardItem({ "image/png": png })]) : Promise.reject())
          .then(() => { msg.textContent = "Picture copied: paste it into the chat, then the note."; })
          .catch(() => { msg.textContent = "Couldn't copy the picture here: save it instead."; });
      };
      return b;
    }
    // the customers on the same OLT PON port: when many of them are down together it's the line (PON, splitter, ODP),
    // not one house. Statuses come from the OLTs' cached ONT lists (kept 2 hours).
    // F over the map (or its ⤢ button) fills the window with it, F or Esc puts it back; the tiles are drawn again
    // for the new size. A window-filling layer rather than the browser's full screen, so it works in every browser.
    // (the map moves into a layer of its own on the page: inside the Dock, the Dock's animation would box it in)
    const fullMap = () => document.querySelector(".erp-dock-full .map");
    const dropFull = () => document.querySelector(".erp-dock-full")?.remove();
    function toggleFull(box) {
      if (!box) return;
      const layer = document.querySelector(".erp-dock-full");
      if (layer) { box.classList.remove("full"); box.fullHome?.replaceWith(box); layer.remove(); }
      else { const spot = el("span"); box.fullHome = spot; box.replaceWith(spot); const l = el("div", "erp-dock erp-dock-full"); box.classList.add("full"); box.viewSig = viewSig(); l.append(box); document.body.append(l); }
      box.redraw?.();
    }
    // paste your CARTO key once; it stays in this browser's storage and goes only to CARTO's tile server
    function cartoKeyRow(redraw) {
      const row = el("div", "keyrow"), key = ls.get(CARTO_KEY, "");
      if (key) { // CARTO or the darkened OSM map, without losing the key; Remove forgets it
        const seg = el("div", "seg"), off = ls.get(CARTO_OFF, false);
        for (const [label, v] of [["CARTO", false], ["OSM", true]]) { const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", String(off === v));
          b.onclick = () => { ls.set(CARTO_OFF, v); ls.set(BASEMAP, "dark"); redraw(); }; seg.append(b); }
        const rm = el("button", "copy", "Remove key"); rm.type = "button"; rm.onclick = () => { ls.set(CARTO_KEY, ""); ls.set(CARTO_OFF, false); redraw(); };
        row.append("Dark map", seg, rm); return row; }
      if (!view.keyOpen) { const b = el("button", "copy", "Use a CARTO key"); b.type = "button"; b.onclick = () => { view.keyOpen = true; redraw(); }; row.append(b); return row; }
      const inp = el("input", "field"); inp.type = "password"; inp.placeholder = "CARTO API key"; inp.autocomplete = "off"; inp.setAttribute("aria-label", "CARTO API key"); inp.dataset.k = "cartokey";
      const save = el("button", "btn", "Save"); save.type = "button";
      save.onclick = () => { const v = inp.value.trim(); if (!v) return; ls.set(CARTO_KEY, v); ls.set(CARTO_OFF, false); ls.set(BASEMAP, "dark"); view.keyOpen = false; redraw(); };
      inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); save.click(); } };
      row.append(inp, save); setTimeout(() => inp.focus(), 0); return row;
    }
    function ponLine(box, r, map) {
      if (!onts) { box.replaceChildren(el("p", "note ld", "Finding this customer's PON port on the OLTs… (the first time takes ~6 s)"));
        ontIndex().then(() => { if (box.isConnected) ponLine(box, r, map); }).catch(() => box.replaceChildren()); return; }
      const ont = modemOf(r).ont;
      if (!ont) { box.replaceChildren(el("p", "note", "This customer's modem isn't on any OLT's list, so there's no PON port to compare.")); return; }
      const same = onts.rows.filter((o) => o.pid === ont.pid && o.pon === ont.pon), off = same.filter((o) => o.st !== "online");
      const users = new Set(); for (const o of same) { const c = customerOf(o.sn, o, null); if (c) users.add(c.username); }
      map.ponSet = users; map.pon?.(users);
      const share = same.length ? off.length / same.length : 0, mine = ont.st !== "online";
      const verdict = off.length >= 3 && share >= 0.25 ? ["late", `${off.length} of ${same.length} down on this port together: most likely the line (PON, splitter or ODP), not one house.`]
        : mine && off.length <= 2 ? ["warn", "This modem is down but its PON is fine: most likely this house (power, modem, drop cable)."]
        : ["good", "This PON port looks normal."];
      const open = view.ponFor === r.username && view.ponOpen;
      const head = el("button", "item ponrow"); head.type = "button"; head.setAttribute("aria-expanded", String(!!open));
      head.append(el("span", `dot ${off.length >= 3 && share >= 0.25 ? "bad" : off.length ? "drop" : "on"}`), el("span", "t", `Same PON · ${ont.olt} · ${ont.pon}`),
        el("span", "r", `${off.length} / ${same.length} offline`), el("span", "s", `${same.length - off.length} online · ${users.size} matched to customers, outlined on the map · OLT list ${when(onts.at)}`));
      head.onclick = () => { view.ponFor = r.username; view.ponOpen = !open; ponLine(box, r, map); };
      const parts = [head, el("p", `note ${verdict[0]}`, verdict[1])];
      if (open) {
        if (!off.length) parts.push(el("p", "note", "Everyone on this port is online."));
        off.sort((a, b) => a.id - b.id).slice(0, 40).forEach((o, i) => {
          const c = customerOf(o.sn, o, null), b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
          b.append(el("span", `dot ${o.st === "offline" ? "off" : ""}`), el("span", "t", c?.nama || o.name || o.raw), el("span", "r", `ONU ${o.id}`),
            el("span", "s", [o.raw, o.st, o.seen ? `seen ${when(o.seen)}` : "", c ? c.username : "no customer linked"].filter(Boolean).join(" · ")));
          b.onclick = () => { if (c) { view.card = c; remember(c); } else view.modem = o.sn; view.sel = 0; draw(); };
          parts.push(b);
        });
      }
      box.replaceChildren(...parts);
    }

    // keys: Alt+K opens and closes; in the Dock, arrows move, Enter picks, Esc goes back or closes
    document.addEventListener("keydown", (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "k") { e.preventDefault(); panel ? close() : open(); return; }
      if (!panel || !panel.contains(document.activeElement) && document.activeElement !== document.body) return;
      // F over the map: full screen (the search box always has focus, so over the map F wins over typing)
      // Alt+R on a card: Remote (a plain R was too easy to hit while typing a name)
      if (e.code === "KeyR" && view.card && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); remoteGo(view.card); return; }
      if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey && (panel.querySelector(".map:hover") || fullMap())
        && (document.activeElement === panel.querySelector(".top input") || !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? ""))) { e.preventDefault(); e.stopPropagation(); toggleFull(fullMap() || panel.querySelector(".map:hover")); return; }
      if (e.key === "Escape" && fullMap()) { e.preventDefault(); e.stopPropagation(); toggleFull(fullMap()); return; }
      // typing anywhere in the open Dock goes to its search box, no click needed
      if (view.mode !== "bulk" && /^\S$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "") && !document.activeElement?.isContentEditable) {
        if (view.mode === "tickets" && !view.card) { panel.querySelector("input")?.focus(); return; } // Tiket NOC: the key filters its list
        if (view.card || view.mode || view.modem) { view.card = null; view.mode = null; view.modem = null; drawBody(); }
        panel.querySelector("input")?.focus(); return; // the key then lands in the box
      }
      if (e.key === "Escape" && view.mode === "tickets" && !view.card && ntState.q) { e.preventDefault(); ntState.q = ""; drawBody(); return; } // first Esc: clear the filter
      // Esc: one step back (dockBack), and closes the Dock only from its home
      if (e.key === "Escape") { e.preventDefault(); if (!dockBack()) { close(); fab?.focus(); } }
      else if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "") && document.activeElement !== panel.querySelector(".top input")) return; // a form field in the Dock keeps its keys
      else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) { e.preventDefault(); view.sel = (view.sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items.forEach((x, i) => x.setAttribute("aria-selected", String(i === view.sel))); items[view.sel].scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter" && document.activeElement?.tagName === "INPUT" && items[view.sel]) { e.preventDefault(); items[view.sel].click(); }
    }, true);
    // a click on the page closes the Dock only from its search; a tool, a card or a modem stays open beside the page you're
    // checking (Esc, Alt+K, × or the Dock button close it)
    document.addEventListener("pointerdown", (e) => { if (panel && !panel.contains(e.target) && !fab.contains(e.target) && !e.target.closest?.(".erp-dock-full, .erp-chat, .jg-pill")
      && !(view.mode || view.card || view.modem || view.nas || view.inc || view.pon)) close(); }, true);
    addEventListener("resize", place);
    addEventListener("erp-fast-saved", () => { if (panel) data().then(drawBody); }); // a fresher list was just saved

    const tick = () => { if (!document.body) return; mount(); learn(); runPending(); place(); };
    for (const m of ["pushState", "replaceState"]) { const orig = history[m]; history[m] = function () { const r = orig.apply(this, arguments); setTimeout(tick, 300); setTimeout(runPending, 1200); return r; }; }
    addEventListener("popstate", () => setTimeout(tick, 300));
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(tick, 600)); else setTimeout(tick, 600);
    // Opened from WhatsApp (erp-whatsapp.user.js, "Open in the Dock"): #dock=<username> opens that customer's card. The
    // address is cleaned at once, so a reload doesn't open it again; the same tab is reused for the next customer.
    async function fromHash() {
      const m = /^#dock=([^&]+)/.exec(location.hash); if (!m || !document.body) return;
      const u = decodeURIComponent(m[1]).toLowerCase();
      history.replaceState(history.state, "", location.pathname + location.search);
      await data(); const c = customers?.find((r) => String(r.username || "").toLowerCase() === u); if (!c) return;
      mount(); if (!panel) await open();
      view.card = c; view.sel = 0; view.mode = null; remember(c); draw();
    }
    setTimeout(fromHash, 1500); addEventListener("hashchange", fromHash);
    // Asked from WhatsApp (erp-whatsapp.user.js passes the request into this tab): check a line, load and pay bills, make
    // the login link, with the same code as the customer card. Each request has an id, and one already run is answered
    // from memory instead of run again, so a payment can't go twice.
    const waDone = new Map();
    const waReply = (id, res) => postMessage("erp-wa-res:" + JSON.stringify({ id, ...res }), location.origin);
    addEventListener("message", async (e) => {
      if (e.source !== window || e.origin !== location.origin || typeof e.data !== "string" || !e.data.startsWith("erp-wa:")) return;
      let q; try { q = JSON.parse(e.data.slice(7)); } catch { return; }
      if (!q?.id) return;
      if (waDone.has(q.id)) { const was = waDone.get(q.id); if (was !== "busy") waReply(q.id, was); return; }
      waDone.set(q.id, "busy");
      let res; try { res = { ok: true, data: await waOp(q.op, q.args || {}) }; } catch (err) { res = { ok: false, err: err?.message || String(err) }; }
      waDone.set(q.id, res); waReply(q.id, res);
    });
    const waBill = (row) => ({ state: row.state, err: row.err || "", paidTo: row.paidTo || "", invs: (row.invs || []).map((v) => ({ no: v.no, period: v.period, amount: v.amount, status: v.status,
      hutang: v.hutang, recharge: !!v.recharge, canRecharge: !!v.radius?.canRecharge, covered: !!v.radius?.alreadyCovered, expiry: v.radius?.expiryDate || "", result: v.result || null })) });
    async function waOp(op, a) {
      if (op === "ping") return { version: typeof GM_info !== "undefined" ? GM_info.script?.version : "" };
      if (op === "outages") { // the radar's alerts and the open PON incidents, as the Dock's home shows them
        if (!radar) await radarTick().catch(() => {});
        await incList();
        return { at: radar?.at || 0, off: radarOff || "", wide: !!radar?.wide,
          routers: (radar?.alerts || []).map((x) => ({ ip: x.ip, name: x.name, level: x.level, since: x.since, gap: x.gap, open: x.open, usual: x.usual })),
          pons: incOpen().filter((x) => x.kind === "pon").map((x) => ({ id: x.id, title: x.title, start: x.start, affected: x.affected, users: x.users.length, size: x.size || 0 })) };
      }
      if (op === "live") { // who of these is online now (RADIUS sessions under a minute old), and since when the others are down
        if (!live || Date.now() - live.at > 60000) { live = null; await liveSessions(); }
        drops = (await idbGet("drops")) || drops;
        const us = (a.usernames || []).slice(0, 500).map(lower), down = {};
        for (const x of us) { const g = drops?.off?.[x]; if (g && !live.by.has(x)) down[x] = g.from; }
        return { at: live.at, on: us.filter((x) => live.by.has(x)), down };
      }
      if (op === "outage") { // one outage's report for the technicians and the notice for customers, from who is offline now
        await data(); if (!customers) throw new Error("The ERP tab has no customer list yet");
        if (!techMap) await techIndex().catch(() => {});
        if (a.kind === "router") {
          if (!live || Date.now() - live.at > 60000) { live = null; await liveSessions(); }
          const { mine, off } = routerOff(a.ip, live), rx = radar?.list.find((x) => x.ip === a.ip);
          return { ...reportText({ title: x_name(a.ip), down: off.length, total: mine.length, since: rx?.level === "down" || rx?.level === "drop" ? rx.since : null, custs: off }), down: off.length, total: mine.length };
        }
        const inc = (await incList()).find((x) => x.id === a.id); if (!inc) throw new Error("This incident isn't open any more");
        drops = (await idbGet("drops")) || drops;
        const by = new Map(customers.map((c) => [lower(c.username), c])), custs = inc.users.map((x) => by.get(x)).filter(Boolean), down = custs.filter((c) => drops?.off[lower(c.username)]);
        return { ...reportText({ title: inc.title, down: down.length, total: inc.size || custs.length, since: inc.start, custs: down }), down: down.length, total: inc.size || custs.length };
      }
      await data(); const u = String(a.username || "").toLowerCase(), r = customers?.find((x) => String(x.username || "").toLowerCase() === u);
      if (!r) throw new Error("Not in the ERP tab's customer list");
      if (op === "check") { // fresh sessions, then the card's "Down?" evidence
        live = null; await liveSessions().catch(() => {});
        await Promise.all([onts ? 0 : ontIndex().catch(() => {}), acs ? 0 : acsIndex().catch(() => {})]);
        const d = await forensicLoad(r); hist.set(r.username, { at: Date.now(), d });
        const { facts, v, text, online } = forensicRead(r, d); return { facts, verdict: v, text, online };
      }
      if (op === "bills") {
        const row = { token: r.username, pick: r.username, state: "looking", invs: [] };
        await lookup(row); if (row.state === "found") await radius(row.invs);
        return { ...waBill(row), methods: METHODS, today: todayIso(), maySkip: maySkip() };
      }
      if (op === "pay") { // the months asked for, checked against what the ERP says now, under the card's rules
        const row = { token: r.username, pick: r.username, state: "looking", invs: [] };
        await lookup(row); if (row.state !== "found") throw new Error(row.err || "No unpaid invoices found");
        const want = new Set(a.nos || []); for (const v of row.invs) v.on = want.has(v.no);
        const ch = row.invs.filter((v) => v.on);
        if (!ch.length || ch.length !== want.size) throw new Error("A month you ticked isn't unpaid any more: load the bills again");
        if (!METHODS.includes(a.method)) throw new Error("Unknown payment method");
        const top = row.invs.indexOf(ch[ch.length - 1]), skipped = row.invs.filter((v, j) => j < top && !v.on).length;
        if (skipped && !a.skipOlder) throw new Error("Older months are unpaid: tick them too, or skip older months with a note");
        if (skipped && !maySkip()) throw new Error("Only finance, admin or NOC can skip older months");
        if (skipped && String(a.note || "").trim().length < 10) throw new Error("Skipping older months needs a note of 10+ letters");
        if (ch.some((v) => a.recharge?.[v.no])) await radius(ch);
        for (const v of ch) v.recharge = !!a.recharge?.[v.no] && !!v.radius?.canRecharge;
        await payQueue(ch.map((v) => [row, v]), { method: a.method, date: a.date || todayIso(), note: String(a.note || ""), skipOlder: !!a.skipOlder }, () => {}, "Lunas (Dock · WhatsApp)");
        bills.delete(r.username); // the customer card asks the ERP again
        return waBill(row);
      }
      if (op === "extras") { // the card's technicians and modem: who covers the village, the ONT and its PON port
        await Promise.all([techMap ? 0 : techIndex().catch(() => {}), onts ? 0 : ontIndex().catch(() => {}), acs ? 0 : acsIndex().catch(() => {})]);
        const { teams, how } = techMap ? guessTeams(r) : { teams: [], how: "The technician map couldn't be read" };
        const { ont: o, dev } = modemOf(r), port = o && onts ? onts.rows.filter((x) => x.pid === o.pid && x.pon === o.pon) : [];
        return { how, teams: teams.map((t) => ({ name: t.name, kind: teamKind(t.name), members: t.members.map((m) => `${titleCase(m.n)}${m.lead ? " (lead)" : ""}`) })),
          modem: o ? { olt: o.olt, pon: o.pon, st: o.st || "", rx: o.rx ?? null, seen: o.seen || "", sn: o.sn || "" } : null, tr069: dev ? { inform: dev.inform || "", model: dev.model || dev.productClass || "" } : null,
          port: port.length ? { all: port.length, off: port.filter((x) => !/online|working/i.test(x.st || "")).length } : null };
      }
      if (op === "traffic") { // the card's Traffic: the rate now against the plan, this session, since the start
        const t = await trafficRead(r, false), say = trafficSay(t, r);
        return { ...say, plan: t.plan, down: t.rate?.down ?? null, watching: t.watching };
      }
      if (op === "triage") return triageLoad(r, !!a.fresh); // the card's Answer: one verdict, the next step and the reply to send
      if (op === "path") return pathFor(r); // the card's Way up: the links from their OLT to the internet, where it's down or full
      if (op === "remote") { // the ERP's 5-minute port on the RO to the modem's own page (logged, as the card's Remote)
        const j = await api(`/api/noc/remote-onu?q=${encodeURIComponent(r.username)}`), c = (j.hasil || []).find((x) => lower(x.username) === u);
        if (!c) throw new Error("The ERP's Remote ONU doesn't know this username");
        const t = await api("/api/noc/remote-modem", { customerId: c.customerId }).catch((err) => { const why = remoteErr(err, { ro: c.ro }); throw why ? new Error(why.charAt(0).toUpperCase() + why.slice(1)) : err; });
        const url = String(t.url || ""), ro = String(t.ro || c.ro || ""), pub = publicUrl(url, ro); // the RO's public address when saved: opens from any network
        return { url: pub || url, wg: pub ? url : "", anywhere: !!pub, inner: !pub && innerUrl(url), secs: Number(t.kedaluwarsaDetik) || (Number(t.menit) > 0 ? Number(t.menit) : 5) * 60, ro };
      }
      if (op === "link") {
        if (!r.customerDocId) throw new Error("Needs the customer list refreshed (LDN → Pelanggan → Update)");
        const j = await api(`/api/admin/customers/${encodeURIComponent(r.customerDocId)}/resend-login-link`, {});
        return { waSent: !!j.waSent, waError: j.waError || "", link: j.magicLink || "", message: j.waMessageText || j.magicLink || "", phone: j.phone || r.phone };
      }
      throw new Error(`Unknown request: ${op}`);
    }
    setInterval(() => { if (document.visibilityState === "visible") { mount(); place(); learn(); } }, 5000);
    setTimeout(() => radarTick(), 8000); setInterval(() => radarTick(), 60000);
    setTimeout(() => dropTick(), 20000); setInterval(() => dropTick(), 60000);
  })();

  // ---------- one idle clock for all ERP tabs ----------
  // The ERP logs out after 120 minutes without a click, key, touch or scroll, counted in each tab on its own; and a
  // logout in any tab signs out every tab. So with ten tabs open and work in one, a forgotten tab ends everyone's
  // session. Here real activity in one tab is passed to the others (at most every 30 s), where it counts as a scroll,
  // which the ERP's idle timer listens for. Only real input is passed on: 120 minutes of really doing nothing still
  // logs you out, as the ERP intends.
  try {
    const chan = new BroadcastChannel("erp-fast-activity");
    let sent = 0;
    const real = (e) => {
      if (!e.isTrusted) return; // the scroll this script raises itself doesn't travel on
      const now = Date.now();
      if (now - sent < 30000) return;
      sent = now; chan.postMessage(now);
    };
    for (const t of ["mousedown", "keydown", "touchstart", "scroll"]) addEventListener(t, real, { capture: true, passive: true });
    chan.onmessage = () => dispatchEvent(new Event("scroll"));
  } catch { /* no BroadcastChannel: each tab keeps its own clock */ }

  // ---------- critical alarm: a quiet cue instead of the siren ----------
  // The siren of "Alarm Insiden Kritis" is muted (010), so an alarm in a tab you're not looking at would go unseen.
  // Instead, once per new alarm: one soft two-note chime (one tab chimes, not every open ERP tab), and while the red
  // screen is up the tab's title blinks "🔴 <the alarm>" and its icon turns into a red dot, so it shows in the tab
  // strip. Both go back as soon as the alarm is handled (Matikan Alarm / Saya tangani, here or in any tab).
  try {
    const CHIMED = "erpDock.alarmChimed";
    const read = () => {
      const s = document.querySelector('[data-layar-wajib][aria-label="Alarm insiden kritis"]');
      return s ? (s.querySelector("h2")?.textContent || "Alarm insiden kritis").replace(/^[\s🔴🚨]+/u, "").trim() : null;
    };
    const chime = (title) => {
      // one chime per alarm across tabs: the first tab to claim it in localStorage plays it
      let kept = {}; try { kept = JSON.parse(localStorage.getItem(CHIMED)) || {}; } catch {}
      const now = Date.now(); for (const k in kept) if (now - kept[k] > 6 * 3600000) delete kept[k];
      if (kept[title]) return;
      kept[title] = now; try { localStorage.setItem(CHIMED, JSON.stringify(kept)); } catch {}
      if (!rawConnect) return;
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === "suspended") ctx.resume().catch(() => {});
        [[660, 0], [880, 0.18]].forEach(([hz, at]) => {
          const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
          o.type = "sine"; o.frequency.value = hz;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
          rawConnect.call(o, g); rawConnect.call(g, ctx.destination); o.start(t); o.stop(t + 0.5);
        });
        setTimeout(() => ctx.close().catch(() => {}), 1200);
      } catch {}
    };
    const DOT = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#e5484d"/></svg>');
    let up = null, own = "", plain = document.title, flip = false, icon = null;
    const restore = () => {
      if (document.title === own) document.title = plain;
      icon?.remove(); icon = null; up = null;
    };
    setInterval(() => {
      const title = read();
      if (!title) { if (up) restore(); return; }
      if (title !== up) { up = title; chime(title); }
      if (!icon) { icon = document.createElement("link"); icon.rel = "icon"; icon.href = DOT; icon.dataset.erpAlarm = ""; document.head.append(icon); }
      else if (document.head.lastElementChild !== icon && document.head.querySelector('link[rel~="icon"]:not([data-erp-alarm])')) document.head.append(icon);
      if (document.title !== own) plain = document.title; // the ERP changed it (another page): keep the new one to restore
      flip = !flip; own = flip ? `🔴 ${title}` : plain; document.title = own;
    }, 1200);
  } catch {}
  // ---------- Aktivasi: a helper card in the activation form ----------
  // Technical → Antrean Aktivasi → ⚡ opens "Aktivasi Akun & Provisioning OLT". The card on top of it:
  // - FAT/ODP: the one the technician reported, matched to the database even when written loosely ("\FAT LDN NW15",
  //   "FAT 8BBLH"), and the nearest FATs/ODPs to the install point with distance and ports in use; Use fills the form's
  //   FAT and port fields the way you would by hand;
  // - Modem: Scan all OLTs sets the form to «Semua OLT» and presses its own Scan (every OLT and router at once);
  // - a checklist of what the form still needs, live.
  // On the queue each install date also says how many days it has waited; over 30 days is marked.
  // Everything here only reads or fills the form; Konfirmasi stays yours.
  {
    const AQ = "/technical-dashboard/activation-queue";
    const set = (input, v) => { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value"); d.set.call(input, v); input.dispatchEvent(new Event(input.tagName === "SELECT" ? "change" : "input", { bubbles: true })); };
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const norm = (x) => String(x ?? "").toUpperCase().replace(/[^A-Z0-9]+/g, "");
    async function get(path) {
      const auth = await fsToken(); if (!auth) throw new Error("not signed in");
      const r = await realFetch(path, { headers: { authorization: auth } }); if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }
    let queue = null, queueAt = 0, assets = null, lastRow = "";
    // the row whose ⚡ you pressed: its customer id (the small mono text under the name)
    document.addEventListener("pointerdown", (e) => { const tr = e.target.closest?.("tr"); if (tr && location.pathname.startsWith(AQ)) lastRow = tr.textContent; }, true);
    async function loadQueue() {
      if (queue && Date.now() - queueAt < 120e3) return queue;
      const f = "fields=namaPemohon,dataId,installationData,networkSurvey,shareLokasiGmaps,lokasiLat,lokasiLng,installationLocationCheck,teknologiKoneksi,jadwalPemasangan,desa,kecamatan,kabupaten";
      const parts = await Promise.all(["Menunggu Aktivasi Akun", "Menunggu Aktivasi Account"].map((v) => get(`/api/pg-read/prospectiveCustomers?where=statusVerifikasi%3A${encodeURIComponent(v)}&limit=500&${f}`).then((j) => j.data || []).catch(() => [])));
      queue = parts.flat(); queueAt = Date.now(); return queue;
    }
    // the customer behind the form: the row you pressed, else the name. The list comes from the ERP's Postgres copy, which
    // can trail the live data by minutes; a miss asks again without the cache, then reads the live record directly
    // (the row's text runs together, "BUDI SANTOSOACQ-I-AB12-0001FTTH…", so no word boundaries)
    const rowId = () => /(ACQ-[A-Z0-9]+-[A-Z0-9]{4}-\d{4}|REG\d{3,}|TEST-AKT-[A-Z0-9]+-\d{2})/.exec(lastRow)?.[1] || "";
    async function findCustomer(rows, name) {
      const id = rowId(), pick = (list) => list.find((r) => id && r.dataId === id) || list.find((r) => name && String(r.namaPemohon || "").trim().toUpperCase() === name)
        || list.filter((r) => name && r.namaPemohon && name.startsWith(String(r.namaPemohon).trim().toUpperCase() + " ")).sort((x, y) => y.namaPemohon.length - x.namaPemohon.length)[0] || null;
      let c = pick(rows); if (c) return c;
      queueAt = 0; c = pick(await loadQueue().catch(() => [])); if (c) return c;
      const db = fsDb(); if (!db) return null;
      for (const [field, v] of [["id", id], ["namaPemohon", name]]) {
        if (!v) continue;
        const hit = (await fsList(db, "prospectiveCustomers", { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: v } } }).catch(() => []))[0];
        if (hit) return { ...hit, dataId: hit.id && hit.id.length < 30 ? hit.id : id };
      }
      return null;
    }
    async function loadAssets() {
      if (assets) return assets;
      const [opts, ...geo] = await Promise.all([get("/api/network-assets/odp-options?semua=1"),
        ...["FAT", "ODP"].map((t) => get(`/api/pg-read/networkAssets?where=tipeAset%3A${t}&fields=kodeAset,tipeAset,lokasiKoordinat,desa&limit=20000`).then((j) => j.data || []).catch(() => []))]);
      const at = new Map(geo.flat().map((a) => [a.id, a])), byCode = new Map(geo.flat().map((a) => [norm(a.kodeAset), a]));
      assets = (opts.options || []).filter((o) => o.kodeAset && o.kodeAset.trim() !== "..").map((o) => {
        const g = at.get(o.docId) || byCode.get(norm(o.kodeAset)), p = g?.lokasiKoordinat;
        return { ...o, key: norm(o.kodeAset), lat: p?.latitude ?? null, lng: p?.longitude ?? null };
      });
      return assets;
    }
    // the install location: coordinates written in the Maps field, else the record's own lat/lng (kept beside a short
    // maps.app.goo.gl link, which can't be read from here), else where the registration put it
    const installAt = (c) => { const m = /(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{2,3}\.\d{3,})/.exec(String(c?.shareLokasiGmaps || "")); if (m) return { lat: +m[1], lng: +m[2] };
      const r = c?.installationLocationCheck?.registrationCoord, lat = Number(c?.lokasiLat ?? r?.lat), lng = Number(c?.lokasiLng ?? r?.lng);
      return lat && lng && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null; };
    // the technician's ODP text against the database: exact, then one code containing all of it, then every word found
    function reported(c, list) { return matchText(String(c?.installationData?.odpTerhubung || c?.networkSurvey?.odpTerdekat || ""), list); }
    function matchText(text, list) {
      const said = text.replace(/^[\s\\/]+/, "").trim();
      if (!said || norm(said).length < 3) return { said };
      const k = norm(said), words = said.toUpperCase().split(/[^A-Z0-9.]+/).map(norm).filter((w) => w.length > 1 && !/^(FAT|ODP|LDN)$/.test(w));
      let hits = list.filter((a) => a.key === k);
      if (!hits.length) hits = list.filter((a) => a.key.includes(k) || (k.length > 6 && k.includes(a.key) && a.key.length > 5))
        .sort((x, y) => Math.abs(x.key.length - k.length) - Math.abs(y.key.length - k.length)); // the closest in length first: "JIMAT 4C" before "JIMAT 4"
      if (!hits.length && words.length) hits = list.filter((a) => words.every((w) => a.key.includes(w)));
      return { said, hits: hits.slice(0, 3) };
    }
    async function useFat(dlg, a, port) {
      const btn = dlg.querySelector('[aria-label="Pilih FAT / ODP pelanggan dari database"]'); if (!btn) return false;
      btn.click(); await wait(250);
      const inp = document.querySelector("[cmdk-input]"); if (!inp) return false;
      set(inp, a.kodeAset); await wait(400);
      const item = [...document.querySelectorAll("[cmdk-item]")].find((it) => { const t = it.querySelector(".font-medium")?.firstChild?.textContent?.trim(); return t === a.kodeAset.trim(); });
      if (!item) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); return false; }
      item.click(); await wait(300);
      if (port) { const p = dlg.querySelector('input[type="number"][placeholder="mis. 4"]'); if (p) set(p, String(port)); }
      return true;
    }
    async function scanAll(dlg) {
      const sel = [...dlg.querySelectorAll("select")].find((x) => /^Semua OLT/.test(x.options[0]?.textContent || "")); if (!sel) return;
      if (sel.value) { set(sel, ""); await wait(150); }
      [...dlg.querySelectorAll("button")].find((b) => /^Scan OLT/.test(b.textContent.trim()))?.click();
    }
    // OLT: which OLT the customers around the install point are on (their modems in the OLTs' lists, by PPPoE), or the
    // one the modem itself is already listed on. The Dock's kept OLT lists are used when under 12 hours old, else read.
    let oltRows = null;
    async function oltLists() {
      if (oltRows && Date.now() - oltRows.at < 600e3) return oltRows.rows;
      const kept = await idbGet("onts");
      if (kept?.rows?.length && Date.now() - kept.at < 12 * 3600e3) { oltRows = { at: Date.now(), rows: kept.rows }; return kept.rows; }
      const pr = (await get("/api/olt/profiles")).data || [], rows = [];
      for (let i = 0; i < pr.length; i += 6) await Promise.all(pr.slice(i, i + 6).map((p) => get(`/api/olt/profiles/${p.id}/onts?cached=1`).then((j) => {
        for (const o of j.data || []) rows.push({ sn: norm(o.serialNumber), pid: p.id, olt: p.name, pon: [o.frame, o.slot, o.port].filter((x) => x != null).join("/"), pppoe: o.pppoeUsername || "" }); }).catch(() => {})));
      oltRows = { at: Date.now(), rows }; return rows;
    }
    async function oltGuess(c, here, sn) {
      const rows = await oltLists(), bySn = sn && rows.find((o) => norm(o.sn) === norm(sn));
      if (bySn) return { sn: bySn };
      const byUser = new Map(rows.filter((o) => o.pppoe).map((o) => [o.pppoe.toLowerCase(), o])), cust = (await idbGet("all"))?.rows || [];
      const desa = String(c?.desa || "").trim().toLowerCase();
      // the 25 nearest customers within 3 km whose modem is on an OLT list; without an install point, the same village
      let near = [];
      if (here) near = cust.map((x) => { const lat = Number(x.lat), lng = Number(x.lng); return lat && lng ? [x, metres(here, { lat, lng })] : null; })
        .filter((z) => z && z[1] < 3000 && byUser.has(String(z[0].username).toLowerCase())).sort((a, b) => a[1] - b[1]).slice(0, 25);
      if (!near.length && desa) near = cust.filter((x) => String(x.desa || "").trim().toLowerCase() === desa && byUser.has(String(x.username).toLowerCase())).map((x) => [x, null]);
      const votes = new Map();
      for (const [x, d] of near) { const o = byUser.get(String(x.username).toLowerCase()), v = votes.get(o.pid) || { pid: o.pid, olt: o.olt, n: 0, w: 0, close: Infinity, pons: new Map() };
        v.n++; v.w += d == null ? 1 : 1 / (1 + d / 200); if (d != null) v.close = Math.min(v.close, d); v.pons.set(o.pon, (v.pons.get(o.pon) || 0) + 1); votes.set(o.pid, v); }
      return { noList: !cust.length, near: near.length, byPlace: !!here && near[0]?.[1] != null, list: [...votes.values()].sort((a, b) => b.w - a.w).slice(0, 3) };
    }
    async function useOlt(dlg, pid) {
      const sel = [...dlg.querySelectorAll("select")].find((x) => /^Semua OLT/.test(x.options[0]?.textContent || "")); if (!sel || ![...sel.options].some((o) => o.value === pid)) return false;
      set(sel, pid); await wait(200);
      [...dlg.querySelectorAll("button")].find((b) => /^Scan OLT/.test(b.textContent.trim()))?.click();
      return true;
    }
    // what the form still needs, read straight from it
    function needs(dlg) {
      const fatBtn = dlg.querySelector('[aria-label="Pilih FAT / ODP pelanggan dari database"]'), fat = fatBtn && !/^(Pilih FAT|Memuat)/.test(fatBtn.textContent.trim());
      const port = dlg.querySelector('input[type="number"][placeholder="mis. 4"]')?.value;
      const sn = dlg.querySelector('input[placeholder^="Contoh: ZICG"]')?.value.trim();
      const olt = [...dlg.querySelectorAll("select")].find((x) => /^Semua OLT/.test(x.options[0]?.textContent || ""))?.value;
      const text = dlg.textContent, user = /Username "[^"]+" tersedia/.test(text) ? true : /Ganti username|sudah dipakai/i.test(text) ? false : null;
      const scanning = /Sedang memindai/.test(text);
      const name = [...dlg.querySelectorAll("label")].find((l) => l.textContent.trim() === "Nama Pelanggan")?.parentElement?.querySelector("input")?.value || "";
      return [["Name", /STARLITE\s*$/i.test(name)], ["FAT/ODP", !!fat], ["Port", !!port], ["OLT or modem", !!(sn || olt)], ["Modem SN", !!sn], ["Username", user]].map(([k, ok]) => ({ k, ok })).concat(scanning ? [{ k: "Scanning…", ok: null, busy: true }] : []);
    }
    const km = (m) => m == null ? "" : m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`;
    async function build(dlg) {
      const card = el("section", "erp-akt"); card.setAttribute("aria-label", "Dock: activation helper");
      const head = el("div", "hd"); head.append(el("span", "ey", "Dock · Aktivasi"), el("span", "chips"));
      const body = el("div", "bd"); body.append(el("p", "ld", "Reading the technician's report and the FAT list…"));
      card.append(head, body);
      const x = el("button", "x", "×"); x.type = "button"; x.title = "Close"; x.onclick = () => showHelper(false); head.append(x);
      helper = { dlg, card }; panelEl().replaceChildren(card);
      try {
        const [list, rows] = await Promise.all([loadAssets(), loadQueue()]);
        const label = [...dlg.querySelectorAll("label")].find((l) => l.textContent.trim() === "Nama Pelanggan");
        const name = label?.parentElement?.querySelector("input")?.value?.trim().toUpperCase();
        const c = await findCustomer(rows, name);
        body.replaceChildren();
        const inst = c?.installationData || {};
        if (c) {
          const facts = [inst.teknisi && `Technician ${inst.teknisi}`, (inst.odpTerhubung || c.networkSurvey?.odpTerdekat) && `ODP reported "${String(inst.odpTerhubung || c.networkSurvey?.odpTerdekat).trim()}"`,
            (inst.portOdp || c.networkSurvey?.portOdp) && `port ${inst.portOdp || c.networkSurvey?.portOdp}`, inst.redaman && `signal ${inst.redaman} dBm`, inst.modemTerpasang && `modem ${inst.modemTerpasang}`].filter(Boolean);
          body.append(el("p", "facts", facts.length ? facts.join(" · ") : "No installation report yet for this customer."));
        } else body.append(el("p", "facts", "Couldn't tell which customer this is: the suggestions below use nothing from the report."));
        const port = inst.portOdp || c?.networkSurvey?.portOdp || null, here = installAt(c);
        const row = (a, why, p = port, dist = false) => {
          const r = el("div", "opt"), used = `${a.portTerpakai ?? "?"}/${a.kapasitasPort || "?"} used${a.full ? " · FULL" : ""}`;
          const d = dist && here && a.lat != null ? km(metres(here, a)) : "";
          r.append(el("span", "code", a.kodeAset), el("span", "sub", [a.tipeAset, a.desa, used, d, why].filter(Boolean).join(" · ")));
          const b = el("button", null, "Use"); b.type = "button";
          b.onclick = async () => { b.disabled = true; b.textContent = "Filling…"; const ok = await useFat(dlg, a, p); b.textContent = ok ? "Filled" : "Not found in the form"; setTimeout(() => { b.disabled = false; b.textContent = "Use"; }, 2500); };
          r.append(b); return r;
        };
        // FAT/ODP: what the technician sends you first, the install report next, the nearest ones as a cross-check
        const fat = el("div", "blk"); fat.append(el("h4", null, "FAT / ODP"));
        const paste = el("input", "paste"); paste.type = "text"; paste.placeholder = "Paste what the technician sent, e.g. FAT 8BBLH port 6";
        paste.setAttribute("aria-label", "FAT from the technician"); const found = el("div", "blk");
        let tmo = 0;
        paste.oninput = () => { clearTimeout(tmo); tmo = setTimeout(() => {
          const t = paste.value, pm = /\bport\s*:?\s*(\d{1,2})\b/i.exec(t) || /[\/#-]\s*(\d{1,2})\s*$/.exec(t.trim());
          const said = pm ? t.replace(pm[0], " ") : t, m = matchText(said.replace(/\b(nya|nomor|no|di|ke|pakai|masuk|ya|pak|mas)\b\.?:?/gi, " ").replace(/\b(fat|odp)(\s+\1\b)+/gi, "$1"), list);
          const p = pm ? pm[1] : port;
          found.replaceChildren();
          if (!t.trim()) return;
          if (m.hits?.length) m.hits.forEach((a) => found.append(row(a, `matches what you pasted${p ? `, port ${p}` : ""}`, p)));
          else found.append(el("p", "warn", `Nothing in the FAT database matches "${m.said || t.trim()}". Check the code with the technician, or have it added in Aset & Peta.`));
        }, 250); };
        fat.append(paste, found);
        const rep = c ? reported(c, list) : { said: "" };
        if (rep.hits?.length) { fat.append(el("p", "sub", "From the installation report:")); rep.hits.forEach((a) => fat.append(row(a, `matches "${rep.said}"${port ? `, port ${port}` : ""}`))); }
        else if (rep.said) fat.append(el("p", "warn", `The installation report says "${rep.said}", which isn't in the FAT database.`));
        // the nearest ones, folded: a check that the technician's FAT is plausible, not a pick
        const nearBox = el("details", "near"); nearBox.append(el("summary", null, "Nearest FATs to the install point"));
        if (here) {
          list.filter((a) => a.lat != null && !a.full).map((a) => [a, metres(here, a)]).sort((x, y) => x[1] - y[1]).slice(0, 5).forEach(([a]) => nearBox.append(row(a, "", port, true)));
        } else nearBox.append(el("p", "sub", c?.shareLokasiGmaps ? "The install location is a short link, so no distances: open it from the queue map." : "No install location on record."));
        fat.append(nearBox);
        // username: other names in the ERP's own style (first name + initials + village code, 15 at most), each checked
        const un = el("div", "blk"); un.append(el("h4", null, "Username"));
        const ulabel = [...dlg.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith("Username Radius")), uin = ulabel?.parentElement?.querySelector("input");
        const nameNow = [...dlg.querySelectorAll("label")].find((l) => l.textContent.trim() === "Nama Pelanggan")?.parentElement?.querySelector("input")?.value || c?.namaPemohon || "";
        if (uin && nameNow) {
          const words = nameNow.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/\s+/).map((w) => w.replace(/[^a-z0-9]/g, "")).filter(Boolean);
          // the village code is what's left after the name part; a trailing 2–9 on a 4-digit code is the form's "already taken" suffix
          const base = (words[0] || "") + words.slice(1).map((w) => w[0]).join(""), v = uin.value.toLowerCase();
          let k = 0; while (k < base.length && v[k] === base[k]) k++;
          let code = /^\d+$/.test(v.slice(k)) ? v.slice(k) : /\d{2,}$/.exec(v)?.[0] || "";
          if (code.length === 5 && /[2-9]$/.test(code)) code = code.slice(0, 4);
          const fit = (b, suf = "") => b.slice(0, Math.max(1, 15 - code.length - suf.length)) + code + suf;
          const desa = String(c?.desa || "").toLowerCase().replace(/[^a-z]/g, "");
          // every idea is name + village code; when the plain name is taken (the form added a 2–9), the village name goes in
          // between instead of the extra number: budisukorejo0601 rather than budis06012
          const taken = /\d{4}[2-9]$/.test(v) || /Ganti username/i.test(ulabel?.parentElement?.textContent || ""); // only the username's own message
          const vil = (b) => desa && fit(b.slice(0, 6) + desa);
          const village = [
            vil(words[0] || ""),                                                     // budisukor0601
            words.length > 1 && vil(base),                                           // budissukor0601
          ];
          const plain = [
            words.length > 1 && fit(words[0] + words[1]),                            // budisantoso0601
            words.length > 1 && fit(words[1] + words[0][0]),                         // santosob0601
            words.length > 1 && fit(words[words.length - 1] + words[0].slice(0, 3)), // wijayabud0601
            words.length > 2 && fit(words[0] + words[1][0] + words[2]),              // budiswijaya0601
            words.length === 1 && fit(words[0].slice(0, 6)),                         // sutris0610
          ];
          const ideas = [...new Set((taken ? [...village, ...plain] : [...plain, ...village]).filter((u) => u && u.length >= 3 && u !== uin.value))].slice(0, 6);
          un.append(el("p", taken ? "warn" : "sub", taken ? `In the form: ${uin.value}: the plain name was taken, so the form added a number. With the village name instead:` : `In the form: ${uin.value || "–"}. Other names with the village code:`));
          for (const u of ideas) {
            const r = el("div", "opt"), st = el("span", "sub", "checking…");
            r.append(el("span", "code", u), st);
            const b = el("button", null, "Use"); b.type = "button"; b.disabled = true;
            b.onclick = () => { set(uin, u); b.textContent = "Filled"; setTimeout(() => (b.textContent = "Use"), 1500); };
            r.append(b); un.append(r);
            get(`/api/admin/ldn-radius/check-username?username=${encodeURIComponent(u)}`).then((j) => {
              const free = j.ok && !j.exists; st.textContent = free ? "free" : j.orphan ? "left over in RADIUS: avoid" : "taken"; st.className = `sub ${free ? "free" : "taken"}`; b.disabled = !free;
            }).catch(() => { st.textContent = "couldn't check"; });
          }
        }
        // the customer's name as the ERP lists it: name + village + STARLITE
        const nm = el("div", "blk"); nm.append(el("h4", null, "Nama Pelanggan"));
        const nin = [...dlg.querySelectorAll("label")].find((l) => l.textContent.trim() === "Nama Pelanggan")?.parentElement?.querySelector("input");
        if (nin && c?.desa) {
          const want = `${String(c.namaPemohon || nin.value).trim()} ${String(c.desa).trim()} STARLITE`.toUpperCase().replace(/\s+/g, " ");
          if (nin.value.trim().toUpperCase() === want) nm.append(el("p", "sub", `${want} (already in the form)`));
          else { const r = el("div", "opt"); r.append(el("span", "code", want), el("span", "sub", `adds the village (${c.desa}${c.kecamatan ? `, Kec. ${c.kecamatan}` : ""}) and STARLITE`));
            const b = el("button", null, "Use"); b.type = "button"; b.onclick = () => { set(nin, want); b.textContent = "Filled"; setTimeout(() => (b.textContent = "Use"), 1500); }; r.append(b); nm.append(r); }
        } else nm.append(el("p", "sub", "No village on record for this customer."));
        // OLT: the form won't activate without one; suggested from the neighbours' modems
        const ob = el("div", "blk"); ob.append(el("h4", null, "OLT"), el("p", "ld", "Looking at the OLTs of the customers around the install point…"));
        const snNow = dlg.querySelector('input[placeholder^="Contoh: ZICG"]')?.value.trim() || "";
        oltGuess(c, here, snNow).then((g) => {
          ob.replaceChildren(el("h4", null, "OLT"));
          const orow = (pid, name, why) => { const r = el("div", "opt"); r.append(el("span", "code", name), el("span", "sub", why));
            const b = el("button", null, "Use"); b.type = "button"; b.title = "Pick this OLT in Pindai Modem di OLT and press its Scan";
            b.onclick = async () => { b.disabled = true; const ok = await useOlt(dlg, pid); b.textContent = ok ? "Scanning" : "Not in the form's list"; setTimeout(() => { b.disabled = false; b.textContent = "Use"; }, 2500); };
            r.append(b); ob.append(r); };
          if (g.sn) return orow(g.sn.pid, g.sn.olt, `modem ${snNow} is already on this OLT's list${g.sn.pon ? `, PON ${g.sn.pon}` : ""}`);
          if (g.noList) return ob.append(el("p", "sub", "Needs the customer list to see the neighbours' OLTs: open LDN Radius → Pelanggan once."));
          if (!g.list.length) return ob.append(el("p", "sub", here || c?.desa ? "No customer near the install point has a modem on an OLT list." : "No install point or village on record to go by."));
          ob.append(el("p", "sub", g.byPlace ? `From the ${g.near} nearest customers with a modem on an OLT list:` : `From ${g.near} customers in ${c.desa} (no install point on record):`));
          for (const v of g.list) { const pon = [...v.pons].sort((a, b) => b[1] - a[1])[0];
            orow(v.pid, v.olt, [`${v.n} of ${g.near}`, Number.isFinite(v.close) && `nearest ${km(Math.round(v.close))}`, pon && `mostly PON ${pon[0]} (${pon[1]})`].filter(Boolean).join(" · ")); }
        }).catch((e) => ob.replaceChildren(el("h4", null, "OLT"), el("p", "warn", `Couldn't read the OLT lists: ${e.message}`)));
        body.append(nm, fat, ob, un);
      } catch (e) { body.replaceChildren(el("p", "warn", `Helper not loaded: ${e.message}`)); }
    }
    // ---- the helper lives in its own Dock-style panel next to the Dock button ----
    let helper = null, shown = false, pane = null;
    const panelEl = () => {
      if (pane) return pane;
      pane = el("div", "erp-akt-pane"); pane.setAttribute("role", "region"); pane.setAttribute("aria-label", "Dock: activation helper");
      // the activation form is a modal: keep its "click outside closes" and focus trap away from this panel
      for (const t of ["pointerdown", "mousedown", "keydown", "focusin"]) pane.addEventListener(t, (e) => { if (t !== "keydown" || e.key === "Escape") e.stopPropagation(); });
      return pane;
    };
    function showHelper(on) {
      shown = on;
      if (!on) { pane?.remove(); return; }
      const dlg = [...document.querySelectorAll("[role=dialog]")].find((d) => /Aktivasi Akun & Provisioning OLT/.test(d.querySelector("h2")?.textContent || "")); if (!dlg) { shown = false; return; }
      const p = panelEl(); document.body.append(p); p.style.pointerEvents = "auto";
      const r = document.querySelector(".erp-dock-fab")?.getBoundingClientRect();
      if (r) { const right = Math.max(16, innerWidth - r.right), below = r.top > innerHeight / 2;
        p.style.right = `${right}px`; p.style.left = "auto";
        if (below) { p.style.bottom = `${innerHeight - r.top + 12}px`; p.style.top = "auto"; } else { p.style.top = `${r.bottom + 12}px`; p.style.bottom = "auto"; }
        p.style.maxHeight = `${Math.max(240, Math.min(760, (below ? r.top : innerHeight - r.bottom) - 28))}px`; }
      if (!helper || helper.dlg !== dlg) { p.replaceChildren(el("p", "erp-akt-wait", "Reading the technician's report and the FAT list…")); build(dlg); }
      else if (!p.contains(helper.card)) p.replaceChildren(helper.card);
    }
    // pressing the Dock button while the activation form is open opens the helper instead of the Dock
    for (const t of ["pointerdown", "mousedown"]) addEventListener(t, (e) => { if (e.target.closest?.(".erp-dock-fab.akt")) e.stopPropagation(); }, true);
    addEventListener("click", (e) => { const f = e.target.closest?.(".erp-dock-fab.akt"); if (!f) return; e.stopPropagation(); e.preventDefault(); showHelper(!(shown && pane?.isConnected)); }, true);
    // focus moving into the helper must not be pulled back into the form
    addEventListener("focusout", (e) => { if (e.relatedTarget?.closest?.(".erp-akt-pane")) e.stopImmediatePropagation(); }, true);
    addEventListener("focusin", (e) => { if (e.target.closest?.(".erp-akt-pane")) e.stopImmediatePropagation(); }, true);
    function tick() {
      if (!location.pathname.startsWith(AQ)) { if (shown) showHelper(false); return; }
      // the queue: days waiting next to each install date
      for (const td of document.querySelectorAll("tr td")) {
        if (td.dataset.dockAge || !/^\d{2} [A-Za-z]{3} \d{4}$/.test(td.textContent.trim())) continue;
        const [d, m, y] = td.textContent.trim().split(" "), mi = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"].indexOf(m.toLowerCase());
        if (mi < 0) continue;
        const days = Math.floor((Date.now() - new Date(+y, mi, +d)) / 864e5); td.dataset.dockAge = "1";
        td.append(el("span", `erp-age${days > 30 ? " old" : ""}`, days <= 0 ? "today" : `${days} d${days > 30 ? " · stale" : ""}`));
      }
      const dlg = [...document.querySelectorAll("[role=dialog]")].find((d) => /Aktivasi Akun & Provisioning OLT/.test(d.querySelector("h2")?.textContent || ""));
      // the form stays as the ERP made it: the Dock button only gets a white dot, and pressing it opens the helper
      const fab = document.querySelector(".erp-dock-fab");
      fab?.classList.toggle("akt", !!dlg);
      if (fab) fab.title = dlg ? "Activation helper: FAT, username and modem for this form" : fab.title.startsWith("Activation helper") ? "" : fab.title;
      if (!dlg) { if (helper || shown) { helper = null; showHelper(false); } return; }
      if (helper && helper.dlg !== dlg) { helper = null; if (shown) build(dlg); }
      const chips = helper?.card.querySelector(".chips"); if (!chips) return;
      const now = needs(dlg), sig = JSON.stringify(now); if (chips.dataset.sig === sig) return; chips.dataset.sig = sig;
      // missing is just "to do"; only a taken username is an error
      chips.replaceChildren(...now.map((n) => el("span", `chip ${n.busy ? "busy" : n.ok === true ? "ok" : n.ok === false && n.k === "Username" ? "bad" : ""}`, n.k)));
    }
    // ---- after Konfirmasi: is it really working? ----
    // Pressing Konfirmasi keeps a note of what was activated. Once the form closes, a card in the corner checks every
    // 20 s for up to 15 minutes: the PPPoE session in RADIUS (online, IP, router) and the modem on its OLT (status,
    // signal). It ends with a verdict and a WhatsApp-ready note; a weak signal (below −27 dBm) is flagged while the
    // technician is still on site. Kept for this tab, so a reload doesn't lose it.
    const CHK = "erpDock.aktChecks";
    const checks = () => { try { return JSON.parse(sessionStorage.getItem(CHK) || "[]"); } catch { return []; } };
    const keep = (list) => { try { sessionStorage.setItem(CHK, JSON.stringify(list.slice(-4))); } catch {} };
    let armed = null; // what the form held when Konfirmasi was pressed
    document.addEventListener("pointerdown", (e) => {
      const b = e.target.closest?.("button"); if (!b || !/^Konfirmasi/.test(b.textContent.trim()) || b.disabled) return;
      const dlg = b.closest("[role=dialog]"); if (!dlg || !/Aktivasi Akun/.test(dlg.textContent)) return;
      const val = (label) => { const l = [...dlg.querySelectorAll("label")].find((x) => x.textContent.trim().startsWith(label)); return l?.parentElement?.querySelector("input")?.value?.trim() || ""; };
      const olt = [...dlg.querySelectorAll("select")].find((x) => /^Semua OLT/.test(x.options[0]?.textContent || ""));
      armed = { at: Date.now(), name: val("Nama Pelanggan"), user: val("Username Radius"), sn: dlg.querySelector('input[placeholder^="Contoh: ZICG"]')?.value.trim() || "",
        fat: dlg.querySelector('[aria-label="Pilih FAT / ODP pelanggan dari database"]')?.textContent.replace(/·.*$/, "").trim() || "",
        port: dlg.querySelector('input[type="number"][placeholder="mis. 4"]')?.value || "", olt: olt?.value ? olt.selectedOptions[0].textContent : "" };
    }, true);
    function confirmWatch() {
      if (!armed) return;
      // the ERP keeps a closed copy of the form in the page (data-state="closed"), so only an open one counts
      const open = [...document.querySelectorAll("[role=dialog]")].some((d) => d.dataset.state !== "closed" && /Aktivasi Akun/.test(d.textContent));
      if (open) { if (Date.now() - armed.at > 180e3) armed = null; return; } // still open long after: it failed, nothing to check
      if (armed.user) {
        const a = { ...armed, start: Date.now() };
        keep([...checks().filter((c) => c.user !== a.user), a]); drawChecks();
        // the technician and the location come from the calon pelanggan record of the same name
        loadQueue().then((rows) => findCustomer(rows, a.name.toUpperCase())).then((r) => {
          if (!r) return;
          const at = installAt(r);
          const ka = kaOf(r.desa);
          keep(checks().map((c) => c.user === a.user ? { ...c, base: r.namaPemohon || "", tech: r.installationData?.teknisi || "", desa: r.desa || "", kec: r.kecamatan || "", ka, maps: at ? `${at.lat.toFixed(6)}, ${at.lng.toFixed(6)}` : /^https?:/.test(r.shareLokasiGmaps || "") ? r.shareLokasiGmaps : "" } : c));
          drawChecks();
          if (!ka) loadKa().then(() => { const k = kaOf(r.desa); if (k) { keep(checks().map((c) => c.user === a.user ? { ...c, ka: k } : c)); drawChecks(); } });
        }).catch(() => {});
      }
      armed = null;
    }
    let sessions = null, ontCache = null;
    async function sessionOf(user) {
      if (!sessions || Date.now() - sessions.at > 15e3) { const j = await get("/api/admin/ldn-radius/panel?view=online"); sessions = { at: Date.now(), by: new Map((j.sessions || []).map((x) => [String(x.username).toLowerCase(), x])) }; }
      return sessions.by.get(user.toLowerCase()) || null;
    }
    // the modem on its OLT: the one named in the form first, the rest only if it isn't there
    async function ontOf(sn, oltName) {
      const want = norm(sn); if (!want) return null;
      if (!ontCache || Date.now() - ontCache.at > 600e3) ontCache = { at: Date.now(), profiles: (await get("/api/olt/profiles")).data || [] };
      const pr = [...ontCache.profiles].sort((a, b) => (b.name === oltName) - (a.name === oltName));
      for (let i = 0; i < pr.length; i += 6) {
        const found = (await Promise.all(pr.slice(i, i + 6).map((p) => get(`/api/olt/profiles/${p.id}/onts?cached=1`).then((j) => {
          const o = (j.data || []).find((x) => norm(x.serialNumber) === want); return o ? { ...o, olt: p.name } : null; }).catch(() => null)))).find(Boolean);
        if (found) return found;
      }
      return null;
    }
    const hm = (t) => new Date(t).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    let box = null, polling = false;
    async function pollChecks() {
      if (polling || document.hidden) return; polling = true;
      try {
        const list = checks(); let changed = false;
        for (const c of list) {
          if (c.done || c.closed) continue;
          try {
            const s = await sessionOf(c.user);
            c.sess = s ? { ip: s.framedipaddress || "", ro: s.router || s.nasipaddress || "", up: Number(s.uptimeSec) || 0 } : null;
            if (c.sn) { const o = await ontOf(c.sn, c.olt); c.ont = o ? { olt: o.olt, pon: [o.frame, o.slot, o.port].filter((x) => x != null).join("/"), id: o.ontId, st: o.status || "", rx: o.rxPower ?? null, at: o.signalPolledAt || o.lastSeenAt || null } : null; }
            c.err = "";
          } catch (e) { c.err = e.message; }
          c.last = Date.now();
          if ((c.sess && (!c.sn || c.ont?.rx != null)) || Date.now() - c.start > 15 * 60e3) c.done = true;
          changed = true;
        }
        if (changed) { keep(list); drawChecks(); }
      } finally { polling = false; }
    }
    function verdict(c) {
      const rx = c.ont?.rx != null && c.ont.rx !== 0 ? Number(c.ont.rx) : null;
      if (c.sess && rx != null && rx < -27) return { cls: "warn", t: `Online, but the signal is weak (${rx.toFixed(1)} dBm): have the technician check the connectors before leaving` };
      if (c.sess) return { cls: "ok", t: rx != null ? `Working: online and the signal is good (${rx.toFixed(1)} dBm)` : "Online: the PPPoE session is up" };
      if (c.done) return { cls: "bad", t: "Not online after 15 minutes: check the activation went through, the modem's PPPoE settings and the cable" };
      return { cls: "wait", t: "Waiting for the modem to log in…" };
    }
    // the KA of a village: the kepala teknis whose wilayahPenempatan lists it (a village name shared by two kecamatan can give two)
    let kas = null;
    const loadKa = () => kas ? Promise.resolve(kas) : get("/api/pg-read/employees?where=role%3Akepala_teknis&fields=name,wilayahPenempatan&limit=100")
      .then((j) => (kas = (j.data || []).map((e) => ({ name: e.name, desa: new Set((e.wilayahPenempatan || []).map((d) => String(d).trim().toLowerCase())) })))).catch(() => (kas = []));
    loadKa();
    const kaOf = (desa) => !kas || !desa ? "" : kas.filter((k) => k.desa.has(String(desa).trim().toLowerCase())).map((k) => k.name).join(" / ");
    // the snippet to paste: modem SN, name (+ village + STARLITE), username, technician, location, KA
    function fields(c) {
      const loc = [c.desa && `Desa ${c.desa}`, c.kec && `Kec. ${c.kec}`].filter(Boolean).join(", ");
      const name = String(c.name || c.base || "").trim().toUpperCase().replace(/\s+/g, " ");
      const full = !name || /STARLITE$/.test(name) || !c.desa ? name : `${name} ${String(c.desa).toUpperCase()} STARLITE`;
      return [["SN Modem", c.sn || "-"], ["Nama", full || "-"], ["Username", c.user], ["Teknisi", c.tech || "-"], ["Lokasi", loc || "-"], ["KA", c.ka || "-"], [/^https?:/.test(c.maps || "") ? "Maps" : "Koordinat", c.maps]].filter((f) => f[1]);
    }
    const note = (c) => fields(c).map(([k, v]) => k === "Maps" ? v : `${k}: ${v}`).join("\n");
    // copy text and say so on the button for a moment
    // (falls back to the old copy command when the clipboard API is refused)
    const oldCopy = (text) => { const t = el("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); if (!ok) throw 0; };
    const copyTo = (b, text) => (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).catch(() => oldCopy(text)).then(() => {
      b.classList.remove("fail"); b.classList.add("did"); if (b.classList.contains("all")) b.textContent = "Copied";
      setTimeout(() => { b.classList.remove("did"); if (b.classList.contains("all")) b.textContent = "Copy all"; }, 1200);
    }).catch(() => { b.classList.add("fail"); if (b.classList.contains("all")) b.textContent = "Couldn't copy: select the text"; });
    function drawChecks() {
      const list = checks().filter((c) => !c.closed);
      if (!list.length) { box?.remove(); box = null; return; }
      if (!box) { box = el("aside", "erp-akt erp-akt-after"); box.setAttribute("aria-label", "After activation"); box.setAttribute("aria-live", "polite"); document.body.append(box); }
      box.replaceChildren(...list.map((c) => {
        const v = verdict(c), it = el("div", "aft");
        const hd = el("div", "hd"); hd.append(el("span", "ey", "After activation"), el("span", "who", c.name || c.user));
        const x = el("button", "x", "×"); x.type = "button"; x.title = "Close"; x.onclick = () => { keep(checks().map((k) => k.user === c.user ? { ...k, closed: true } : k)); drawChecks(); }; hd.append(x);
        const bd = el("div", "bd");
        bd.append(el("p", `verdict ${v.cls}`, v.t));
        const lines = [
          ["PPPoE", c.sess ? `online · ${c.sess.ro}${c.sess.ip ? ` · ${c.sess.ip}` : ""} · up ${Math.round(c.sess.up / 60)} min` : `${c.user} not online yet`],
          ["Modem", !c.sn ? "no SN in the form: authorise the ONT in the OLT module" : c.ont ? `${c.ont.st || "?"} · ${c.ont.olt} PON ${c.ont.pon}:${c.ont.id ?? "?"}${c.ont.rx ? ` · ${Number(c.ont.rx).toFixed(1)} dBm` : ""}${c.ont.at ? ` · read ${when(c.ont.at)}` : ""}` : `${c.sn} not on an OLT list yet`],
          ["FAT", c.fat ? `${c.fat}${c.port ? ` port ${c.port}` : ""}` : "–"]];
        for (const [k, t] of lines) { const r = el("p", "kv"); r.append(el("b", null, k), t); bd.append(r); }
        if (c.err) bd.append(el("p", "warn", c.err));
        bd.append(el("p", "sub", c.done ? `Checked ${hm(c.last)}` : `Checking every 20 s since ${hm(c.start)}${c.last ? ` · last ${hm(c.last)}` : ""}`));
        // each line copies just its value; Copy all still gives the whole snippet
        const snip = el("div", "snip");
        for (const [k, v] of fields(c)) {
          const r = el("button", "ln"); r.type = "button"; r.title = `Copy ${k}`;
          r.append(el("span", "k", k), el("span", "v", v)); r.onclick = () => copyTo(r, v);
          snip.append(r);
        }
        const cp = el("button", "all", "Copy all"); cp.type = "button"; cp.onclick = () => copyTo(cp, note(c));
        bd.append(snip, cp); it.append(hd, bd); return it;
      }));
    }
    const when = (t) => { const m = Math.floor((Date.now() - new Date(t)) / 60000); return m < 1 ? "just now" : m < 120 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    setInterval(() => { tick(); confirmWatch(); }, 600);
    setInterval(pollChecks, 20e3);
    setTimeout(() => { if (checks().some((c) => !c.closed)) { drawChecks(); pollChecks(); } }, 1500);
    const css = el("style"); css.textContent = `
      .erp-akt-pane { position: fixed; z-index: 2147483003; width: min(440px, calc(100vw - 32px)); max-height: min(78vh, 760px); overflow: auto; border-radius: 10px;
        background: var(--card); box-shadow: inset 0 0 0 1px var(--edge), 0 40px 32px rgba(0,0,0,.18), 0 22px 18px rgba(0,0,0,.2), 0 6px 5px rgba(0,0,0,.18);
        animation: erp-akt-in .32s cubic-bezier(.22, 1, .36, 1) both; }
      @keyframes erp-akt-in { from { opacity: 0; transform: translateY(8px); clip-path: inset(100% 0 0 0 round 10px); } to { opacity: 1; transform: none; clip-path: inset(0 0 0 0 round 10px); } }
      .erp-akt-pane > .erp-akt { margin: 0; box-shadow: none; background: none; }
      .erp-akt-pane .x { margin-left: 4px; padding: 0 8px; background: none; color: var(--muted); font-size: 18px; line-height: 1; }
      .erp-akt-pane .x:hover { color: var(--paper); }
      .erp-akt-wait { margin: 0; padding: 16px; color: var(--muted); font: 400 13px Inter, system-ui, sans-serif; }
      .erp-dock-fab.akt { pointer-events: auto; }
      .erp-dock-fab.akt::after { content: ""; position: absolute; top: 6px; left: 6px; width: 9px; height: 9px; border-radius: 50%; background: #fff;
        box-shadow: 0 0 0 2px var(--card), 0 0 0 0 rgba(255,255,255,.6); animation: erp-akt-dot 1.8s ease-out infinite; }
      @keyframes erp-akt-dot { 70% { box-shadow: 0 0 0 2px #090b0c, 0 0 0 8px rgba(255,255,255,0); } 100% { box-shadow: 0 0 0 2px #090b0c, 0 0 0 0 rgba(255,255,255,0); } }
      @media (prefers-reduced-motion: reduce) { .erp-akt-pane, .erp-dock-fab.akt::after { animation: none; } }
      .erp-akt-after { position: fixed; left: 16px; bottom: 16px; z-index: 2147483000; width: min(380px, calc(100vw - 32px)); max-height: 70vh; overflow: auto; margin: 0;
        box-shadow: inset 0 0 0 1px var(--edge), 0 22px 18px rgba(0,0,0,.2), 0 6px 5px rgba(0,0,0,.18); }
      .erp-akt-after .aft + .aft { border-top: 1px solid var(--hair); }
      .erp-akt-after .who { color: var(--paper); font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
      .erp-akt-after .x { margin-left: auto; padding: 0 8px; background: none; color: var(--muted); font-size: 18px; line-height: 1; }
      .erp-akt-after .x:hover { color: var(--paper); }
      .erp-akt-after .verdict { margin: 0; font-weight: 500; }
      .erp-akt-after .verdict.ok { color: var(--green); } .erp-akt-after .verdict.warn { color: var(--amber); } .erp-akt-after .verdict.bad { color: #ff8a7a; } .erp-akt-after .verdict.wait { color: var(--paper); }
      .erp-akt-after .kv { margin: 0; font-size: 12px; } .erp-akt-after .kv b { display: inline-block; width: 52px; font-weight: 500; color: var(--muted); }
      .erp-akt-after .bd > button { justify-self: start; }
      .erp-akt-after .snip { margin: 2px 0 0; padding: 8px 10px; border-radius: 6px; background: var(--raised); box-shadow: inset 0 0 0 1px var(--edge); color: var(--paper);
        font: 12px/1.5 "JetBrains Mono", ui-monospace, monospace; display: grid; padding: 4px; }
      .erp-akt-after .snip .ln { all: unset; box-sizing: border-box; display: grid; grid-template-columns: 64px 1fr auto; gap: 8px; padding: 4px 6px; border-radius: 4px; cursor: copy; }
      .erp-akt-after .snip .ln:hover, .erp-akt-after .snip .ln:focus-visible { background: var(--hair); }
      .erp-akt-after .snip .ln:focus-visible { box-shadow: inset 0 0 0 1px var(--muted); }
      .erp-akt-after .snip .k { color: var(--muted); } .erp-akt-after .snip .v { color: var(--paper); word-break: break-all; }
      .erp-akt-after .snip .ln::after { content: "copy"; color: var(--muted); opacity: 0; transition: opacity .15s; }
      .erp-akt-after .snip .ln:hover::after, .erp-akt-after .snip .ln:focus-visible::after { opacity: 1; }
      .erp-akt-after .snip .ln.did::after { content: "copied"; color: var(--green); opacity: 1; }
      .erp-akt-after .snip .ln.fail::after { content: "couldn't copy"; color: #ff8a7a; opacity: 1; }
      .erp-akt-after .snip .ln, .erp-akt-after .snip .v { user-select: text; }
      .erp-akt-after .all.did { color: var(--green); }
      .erp-akt { ${TOKENS}
        margin: 4px 0 8px; border-radius: 8px; background: #090b0c; box-shadow: inset 0 0 0 1px var(--edge); color: var(--body); font: 400 13px/1.45 Inter, ui-sans-serif, system-ui, sans-serif; }
      .erp-akt .hd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 14px; border-bottom: 1px solid var(--hair); }
      .erp-akt .ey { font-size: 12px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); display: inline-flex; align-items: center; gap: 8px; }
      .erp-akt .ey::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--bone); }
      .erp-akt .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
      .erp-akt .chip { padding: 2px 8px; border-radius: 999px; font-size: 12px; box-shadow: inset 0 0 0 1px var(--edge); color: var(--muted); }
      .erp-akt .chip::before { content: "○ "; } .erp-akt .chip.ok { color: var(--green); } .erp-akt .chip.ok::before { content: "✓ "; }
      .erp-akt .chip.bad { color: #ff8a7a; } .erp-akt .chip.bad::before { content: "✕ "; } .erp-akt .chip.busy { color: var(--paper); } .erp-akt .chip.busy::before { content: "◌ "; }
      .erp-akt .bd { padding: 10px 14px 12px; display: grid; gap: 10px; }
      .erp-akt .facts { margin: 0; color: var(--paper); }
      .erp-akt .blk { display: grid; gap: 4px; }
      .erp-akt h4 { margin: 4px 0 2px; font-size: 12px; font-weight: 500; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); }
      .erp-akt .opt { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 12px; align-items: center; padding: 6px 8px; border-radius: 6px; }
      .erp-akt .opt:hover { background: var(--raised); }
      .erp-akt .paste { width: 100%; box-sizing: border-box; height: 36px; padding: 0 10px; border: 0; border-radius: 6px; background: var(--raised); color: var(--paper);
        box-shadow: inset 0 0 0 1px var(--edge); font: 400 13px Inter, system-ui, sans-serif; }
      .erp-akt .paste:focus { outline: none; box-shadow: inset 0 0 0 1px var(--bone); }
      .erp-akt .sub.free { color: var(--green); } .erp-akt .sub.taken { color: var(--muted); text-decoration: line-through; }
      .erp-akt details.near summary { cursor: pointer; font-size: 12px; color: var(--muted); padding: 4px 0; }
      .erp-akt details.near summary:hover { color: var(--paper); }
      .erp-akt .code { color: var(--paper); font: 500 13px/1.4 "JetBrains Mono", ui-monospace, monospace; }
      .erp-akt .opt .sub { grid-column: 1; }
      .erp-akt .opt button { grid-row: 1 / 3; grid-column: 2; }
      .erp-akt .sub { margin: 0; font-size: 12px; color: var(--muted); }
      .erp-akt .warn { margin: 0; font-size: 12px; color: var(--amber); }
      .erp-akt button { border: 0; border-radius: 6px; padding: 6px 12px; font: 500 12px Inter, system-ui, sans-serif; cursor: pointer; background: var(--bone); color: var(--canvas); }
      .erp-akt button:disabled { opacity: .6; cursor: default; }
      .erp-akt button.wide { justify-self: start; }
      .erp-akt .ld { margin: 0; color: var(--muted); }
      .erp-akt .ld::before { content: ""; display: inline-block; vertical-align: -1px; width: 31px; height: 9px; margin-right: 8px;
        background: radial-gradient(circle, var(--bone) 0 1.2px, transparent 1.7px) 0 0 / 5px 5px; opacity: .6; animation: erp-akt-ld 1.2s ease-in-out infinite; }
      @keyframes erp-akt-ld { 50% { opacity: .2; } }
      .erp-age { display: inline-block; margin-left: 8px; padding: 1px 6px; border-radius: 999px; font-size: 12px; color: #8a8b8a; box-shadow: inset 0 0 0 1px #363738; white-space: nowrap; }
      .erp-age.old { color: #e0b04f; box-shadow: inset 0 0 0 1px rgba(224,176,79,.5); }
      @media (prefers-reduced-motion: reduce) { .erp-akt .ld::before { animation: none; } }`;
    (document.head || document.documentElement).append(css);
  }

  // ---------- ERP updated: reload by itself only when it's safe ----------
  // The "new version" bar is gone (see the top), but a page left open on an old build drifts from the server. Here the
  // build is checked every 2 minutes; once it changes, the Dock button gets a small dot and the page reloads by itself
  // the moment nothing is at stake: no typing on this page for 10 minutes (or since you last moved to another page),
  // no dialog or Dock open, no Dock payment running, and a minute without touching anything.
  {
    let build = null, typed = 0, typedOn = location.pathname;
    for (const t of ["pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(t, (e) => { if (e.isTrusted) touched = Date.now(); }, { capture: true, passive: true });
    // typing into the page's own fields (not the Dock) counts as work in progress
    addEventListener("input", (e) => { if (e.isTrusted && !e.target.closest?.(".erp-dock, .erp-fs")) { typed = Date.now(); typedOn = location.pathname; } }, true);
    const safe = () => payingNow === 0 && !document.querySelector(".erp-dock, [role='dialog'], [role='alertdialog']")
      && Date.now() - touched > 60e3 && !(typed && typedOn === location.pathname && Date.now() - typed < 600e3);
    const mark = () => {
      const fab = document.querySelector(".erp-dock-fab"); if (!fab) return;
      fab.classList.toggle("stale", !!staleSince);
      if (staleSince) fab.title = "The ERP was updated: this page reloads by itself once you're not using it (or press F5)"; else fab.removeAttribute("title");
    };
    async function check() {
      try {
        const j = await (await realFetch("/api/version", { cache: "no-store" })).json(); if (!j?.version) return;
        if (!build) build = j.version;
        else if (j.version !== build && !staleSince) staleSince = Date.now();
      } catch { /* server restarting: next time */ }
      mark();
    }
    check(); setInterval(() => { if (!document.hidden) check(); }, 120e3);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
    setInterval(() => { mark(); if (staleSince && safe()) location.reload(); }, 15e3);
    const css = el("style"); css.textContent = `
      .erp-dock-fab.stale::before { content: ""; position: absolute; bottom: 6px; right: 6px; width: 7px; height: 7px; border-radius: 50%; background: var(--bone);
        box-shadow: 0 0 0 2px var(--card); animation: erp-stale 2.4s ease-in-out infinite; }
      @keyframes erp-stale { 50% { opacity: .35; } }
      @media (prefers-reduced-motion: reduce) { .erp-dock-fab.stale::before { animation: none; } }`;
    (document.head || document.documentElement).append(css);
  }

  // the site moves between pages without reloading: redraw when the address changes
  for (const m of ["pushState", "replaceState"]) {
    const orig = history[m];
    history[m] = function () { const r = orig.apply(this, arguments); setTimeout(draw, 0); return r; };
  }
  addEventListener("popstate", () => setTimeout(draw, 0));
  draw();
})();
