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
