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
