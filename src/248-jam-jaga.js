    // ---- Jam jaga: the two NOC & CS sanctions (from 1 Dec 2026), watched ----
    // 1. A customer's WhatsApp left over 30 minutes without a reply: the chats where the customer wrote last (the Inbox WA's
    //    own "belum dibalas" filter) from the last 12 hours, longest waiting first, with a timer: amber from 15 minutes,
    //    red from 25. The Dock's button shows how many wait and the longest wait, and one soft chime per chat at 20 minutes
    //    (one tab chimes). Only the chat list is read: no chat is opened, nothing is marked read.
    // 2. A disturbance handled without a ticket: today's customers who wrote on WhatsApp, and those the Dock did something
    //    for (Putus sesi, reboot, WiFi…), that have no ticket from the last 24 hours and none open. Each gets "Open ticket"
    //    (the ERP's form, filled) or "Not a disturbance" (hidden for today).
    const JG_SKIP = "erpDock.jgSkip", JG_CHIMED = "erpDock.jgChimed";
    const jg = { wa: null, waAt: 0, waErr: "", all: null, tix: new Map(), tixAt: 0, cand: null, loading: false };
    const jgName = (c) => c.nama_terdaftar || c.nama_kontak || c.wa_id || "?";
    const jgMin = (t) => Math.max(0, Math.floor((Date.now() - t) / 60000));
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
      jgBadge(); jgChime();
      if (view.mode === "jaga") drawBody();
    }
    // the Dock's button: how many wait, and the longest wait in minutes
    function jgBadge() {
      const f = document.querySelector(".erp-dock-fab"); if (!f) return;
      let b = f.querySelector(".jgb"); const w = jg.wa || [];
      if (!w.length) { b?.remove(); return; }
      if (!b) { b = el("span", "jgb"); f.append(b); }
      const m = jgMin(w[0].at); b.textContent = `${w.length} · ${m}m`; b.className = `jgb${m >= 25 ? " red" : m >= 15 ? " amber" : ""}`;
      b.title = `${w.length} WhatsApp chat${w.length > 1 ? "s" : ""} waiting for a reply; the longest ${m} min (the limit is 30)`;
    }
    function jgChime() {
      const due = (jg.wa || []).filter((c) => jgMin(c.at) >= 20 && jgMin(c.at) < 30); if (!due.length || !rawConnect) return;
      let kept = {}; try { kept = JSON.parse(localStorage.getItem(JG_CHIMED)) || {}; } catch {}
      for (const k in kept) if (Date.now() - kept[k] > 12 * 3600000) delete kept[k];
      const fresh = due.filter((c) => !kept[`${c.id}:${c.at}`]); if (!fresh.length) return;
      for (const c of fresh) kept[`${c.id}:${c.at}`] = Date.now(); try { localStorage.setItem(JG_CHIMED, JSON.stringify(kept)); } catch {}
      try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume().catch(() => {});
        [[740, 0], [740, 0.22]].forEach(([hz, at]) => { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
          o.type = "sine"; o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
          rawConnect.call(o, g); rawConnect.call(g, ctx.destination); o.start(t); o.stop(t + 0.35); });
        setTimeout(() => ctx.close().catch(() => {}), 1000);
      } catch {}
    }
    // who may need a ticket: WA today from a linked customer, and the Dock's own actions on a customer today
    async function jgCandidates() {
      if (jg.loading) return; jg.loading = true;
      try {
        await data().catch(() => {});
        const today = new Date(); today.setHours(0, 0, 0, 0); const t0 = today.getTime();
        const byDoc = new Map((customers || []).filter((r) => r.customerDocId).map((r) => [r.customerDocId, r]));
        const byUser = new Map((customers || []).map((r) => [String(r.username).toLowerCase(), r]));
        const cand = new Map(), add = (doc, r, why, at) => { if (!doc) return; const c = cand.get(doc) || { doc, r, why: [], at }; c.why.push(why); c.at = Math.max(c.at, at); cand.set(doc, c); };
        for (const c of jg.all || []) { const at = Date.parse(c.pesan_terakhir_pada) || 0; if (at < t0 || !c.customer_fs_id) continue;
          add(c.customer_fs_id, byDoc.get(c.customer_fs_id) || { nama: jgName(c), username: "", customerDocId: c.customer_fs_id }, `WA ${hhmm(at)}`, at); cand.get(c.customer_fs_id).chat = c.id; }
        for (const x of (await idbGet("shiftlog").catch(() => null)) || []) { if (x.t < t0 || !x.rujukan) continue;
          const r = byUser.get(String(x.rujukan).toLowerCase()); if (r?.customerDocId) add(r.customerDocId, r, `${x.teks.split(" ").slice(0, 3).join(" ")} ${hhmm(x.t)}`, x.t); }
        // their tickets (5 minutes kept): a ticket from the last 24 hours, or any still open, covers them
        if (Date.now() - jg.tixAt > 5 * 60000) { jg.tix.clear(); jg.tixAt = Date.now(); }
        const need = [...cand.keys()].filter((d) => !jg.tix.has(d)).slice(0, 40);
        for (let i = 0; i < need.length; i += 6) await Promise.all(need.slice(i, i + 6).map((d) =>
          api(`/api/pg-read/tickets?where=${encodeURIComponent(`customerId:${d}`)}&limit=5&orderBy=${encodeURIComponent("createdAt:desc")}`)
            .then((j) => jg.tix.set(d, (j.data || []).some((t) => /^(Terbuka|Sedang Diproses)$/.test(t.status) || Date.now() - tsMs(t.createdAt) < 24 * 3600000)))
            .catch(() => {})));
        const skip = ls.get(JG_SKIP, {}), day = new Date().toDateString();
        jg.cand = [...cand.values()].filter((c) => jg.tix.get(c.doc) === false && skip[c.doc] !== day).sort((a, b) => b.at - a.at);
      } finally { jg.loading = false; }
      if (view.mode === "jaga") drawBody();
    }
    function jagaView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Jam jaga");
      const tools = el("div", "tools"), inbox = el("a", "btn", "Inbox WA ↗"); inbox.href = "/wa/inbox";
      const again = el("button", "btn", "Refresh"); again.type = "button"; again.onclick = () => { jg.tixAt = 0; jgWa().then(jgCandidates); };
      tools.append(again, inbox); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      // 1. waiting for a reply
      const s1 = el("div", "near"), h1 = el("div", "eyebrow"); h1.style.margin = "0 0 6px"; h1.append("WhatsApp waiting for a reply", el("b", null, " · limit 30 min"));
      s1.append(h1);
      if (!jg.wa) { s1.append(el("p", "note ld", jg.waErr ? `Inbox WA didn't answer: ${jg.waErr}` : "Reading the Inbox WA…")); if (!jg.waAt) jgWa(); }
      else if (!jg.wa.length) s1.append(el("p", "note", "Nothing waiting: every customer chat from the last 12 hours has a reply."));
      else for (const c of jg.wa) {
        const m = jgMin(c.at), row = el("button", "item"); row.type = "button"; row.title = "Open the chat here (this marks it read)"; row.onclick = () => chatOpen(c.id, c.name);
        row.append(el("span", `dot ${m >= 25 ? "down" : m >= 15 ? "drop" : "ok"}`), el("span", "t", c.name), el("span", "r", m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} m`),
          el("span", "s", [c.wa, c.desa, c.status === "selesai" ? "new message on a closed chat, not read yet" : c.status].filter(Boolean).join(" · ")));
        s1.append(row); }
      out.push(s1);
      // 2. disturbances without a ticket
      const s2 = el("div", "near"), h2 = el("div", "eyebrow"); h2.style.margin = "0 0 6px"; h2.append("Today, no ticket yet");
      s2.append(h2, el("p", "note", "Customers who wrote on WhatsApp today, or that the Dock did something for, with no ticket from the last 24 hours and none open. A disturbance needs a ticket; anything else, mark it."));
      if (!jg.cand) { s2.append(el("p", "note ld", "Checking their tickets…")); if (jg.wa && !jg.loading) jgCandidates(); }
      else if (!jg.cand.length) s2.append(el("p", "note", "All covered."));
      else for (const c of jg.cand.slice(0, 40)) {
        const r = c.r, box = el("div"); box.style.padding = "6px 0"; box.style.borderTop = "1px solid var(--hair)";
        const s = live?.by.get(String(r.username || "").toLowerCase()), state = !r.username ? "" : s ? "online" : "offline now";
        box.append(el("div", null, `${r.nama || r.username}`), el("div", "note", [r.username, r.desa, state, c.why.join(" · ")].filter(Boolean).join(" · ")));
        const acts = el("div", "actions");
        const tk = el("button", "btn primary", "Open ticket"); tk.type = "button";
        tk.onclick = () => openTicket(r, `Gangguan pelanggan ${r.nama || r.username}${r.username ? ` (${r.username})` : ""}: `);
        const no = el("button", "btn", "Not a disturbance"); no.type = "button"; no.title = "Hide them for today";
        no.onclick = () => { const k = ls.get(JG_SKIP, {}), day = new Date().toDateString(); for (const x in k) if (k[x] !== day) delete k[x]; k[c.doc] = day; ls.set(JG_SKIP, k); jg.cand = jg.cand.filter((x) => x !== c); drawBody(); };
        if (r.username) { const card = el("button", "btn", "Card"); card.type = "button"; card.onclick = () => { view.mode = null; view.card = r; view.sel = 0; remember(r); draw(); }; acts.append(card); }
        if (c.chat != null) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.onclick = () => chatOpen(c.chat, r.nama || r.username); acts.append(ch); }
        else if (r.phone) { const ch = el("button", "btn", "Chat"); ch.type = "button"; ch.onclick = () => chatWith(r.nama || r.username, r.phone, ch); acts.append(ch); }
        acts.prepend(tk); acts.append(no); box.append(acts); s2.append(box); }
      out.push(s2);
      return out;
    }
    function jagaItem(i) {
      const b = el("button", "item rise"); b.type = "button"; b.style.setProperty("--i", String(i));
      const w = jg.wa || [], m = w.length ? jgMin(w[0].at) : 0, n = jg.cand?.length || 0;
      b.append(el("span", `dot ${m >= 25 ? "down" : m >= 15 || n ? "drop" : jg.wa ? "ok" : ""}`), el("span", "t", "Jam jaga"),
        el("span", "r", jg.wa ? `${w.length} waiting${w.length ? ` · ${m}m` : ""}${jg.cand ? ` · ${n} no ticket` : ""}` : "WA + tickets"),
        el("span", "s", "WhatsApp waiting for a reply (30 min) and today's disturbances with no ticket"));
      b.onclick = () => { view.mode = "jaga"; view.card = null; drawBody(); jgCandidates(); };
      return b;
    }
    setTimeout(jgWa, 8000); setInterval(jgWa, 60000);
    setInterval(jgBadge, 30000); // the button's timer ticks between readings
    { const css = document.createElement("style"); css.id = "erp-jg"; css.textContent = `
      .erp-dock-fab .jgb { position: absolute; top: -8px; right: -10px; min-width: 18px; padding: 1px 6px; border-radius: 9px; font: 600 10.5px/16px system-ui, sans-serif; white-space: nowrap;
        background: #2a2d30; color: #e9e1dc; box-shadow: 0 0 0 2px #07090b; pointer-events: none; }
      .erp-dock-fab .jgb.amber { background: #e0b252; color: #1a1305; } .erp-dock-fab .jgb.red { background: #e5484d; color: #fff; }`;
      (document.head || document.documentElement).append(css); }
