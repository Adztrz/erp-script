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
    const ntDueText = (d) => { const h = Math.abs(d), v = h < 1 ? `${Math.max(1, Math.round(h * 60))} mnt` : h < 48 ? `${Math.floor(h)} j` : `${Math.floor(h / 24)} hari`;
      return d < 0 ? `lewat ${v}` : `sisa ${v}`; };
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
    const ntAge = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m} mnt` : m < 48 * 60 ? `${Math.round(m / 60)} jam` : `${Math.round(m / 1440)} hari`; };
    const ntWhen = (t) => (t ? new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
    // Auto-close lives at the foot of the list, folded: it closes real tickets from this browser, so it shows whether it's on,
    // what it would close and what it closed, and switching it on takes a second click
    function ntAutoBox() {
      const on = ntAutoOn(), ap = ntState.autoPicks, done = ls.get(NT_AUTO_LOG, []).filter((x) => Date.now() - x.at < 24 * 3600000);
      if (!ap || Date.now() - ap.at > 5 * 60000) { if (!ntAutoBusy) ntAutoRound(); }
      const box = el("details", "note nt-auto"); box.open = !!ntState.autoOpen; box.ontoggle = () => { ntState.autoOpen = box.open; };
      const n = ap?.list.length || 0;
      box.append(el("summary", null, `Auto-close: ${on ? "nyala" : "mati"}${n ? ` · ${on ? "ditutup di putaran berikut" : "akan ditutup bila nyala"}: ${n}` : ""}${done.length ? ` · 24 jam terakhir: ${done.length}` : ""}`));
      box.append(el("p", null, "Tiap 5 menit, tiket \"internet mati / offline\" yang masih terbuka ditutup begitu pelanggannya online lagi 15 menit (login sesudah laporan, masih tersambung). Tiket internet lambat dan lainnya tetap terbuka; tiket yang ditahan (Tahan Auto-Close) tidak disentuh. Berjalan dari browser ini, dengan akun Anda."));
      if (on) { const b = el("button", "btn", "Matikan Auto-close"); b.type = "button"; b.onclick = () => { ls.set(NT_AUTO, false); drawBody(); }; box.append(b); }
      else { ntState.autoArm ||= { armed: 0 };
        const b = armButton(ntState.autoArm, "Nyalakan Auto-close", "Klik lagi: tiket ditutup otomatis dari browser ini", () => { ntState.autoArm.armed = 0; ls.set(NT_AUTO, true); drawBody(); }, () => drawBody(), "ntauto", true);
        b.classList.remove("wide"); box.append(b); }
      if (n) { box.append(el("div", "eyebrow", on ? "Ditutup di putaran berikut" : "Akan ditutup bila nyala")); for (const x of ap.list) box.append(el("div", null, `${x.tid} · ${x.name} · ${x.why}`)); }
      if (done.length) { box.append(el("div", "eyebrow", "Ditutup otomatis, 24 jam terakhir")); for (const x of done.slice(0, 30)) box.append(el("div", null, `${hhmm(x.at)} · ${x.tid} · ${x.name} · ${x.why}`)); }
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
      for (const [k, label, n] of [["aktif", "Aktif", active.length], ["lewat", "Lewat SLA", late.length], ["selesai", "Terselesaikan", all.filter((t) => t.status === "Terselesaikan").length], ["semua", "Semua", all.length]]) {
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
      out.push(el("p", "note", `Every open ticket of Tim NOC, and the newest 500 of the rest · read ${ntAge(ntData.at)} ago`));
      list.slice(0, 80).forEach((t, i, a) => {
        if (bySla && old(t) && (i === 0 || !old(a[i - 1]))) out.push(el("p", "note nt-split", `Sebelum 1 Des, tidak dinilai KPI · ${list.filter(old).length}`));
        const w = ntItem(t, i); if (calm) w.classList.remove("rise"); out.push(w); });
      if (list.length > 80) out.push(el("p", "note", `${list.length - 80} lagi: persempit dengan pencarian di atas.`));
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
      const right = el("span", `r${due !== null && due < 0 ? " late" : ""}`, due !== null ? ntDueText(due) : `${t.status === "Terselesaikan" ? "selesai" : t.status} · ${ntAge(t.cr)}`);
      right.title = due !== null ? `${t.status}, update terakhir ${ntAge(t.up || t.cr)} lalu (batas ${t.status === "Terbuka" ? 24 : 48} jam)` : `${t.ticketId}, dibuat ${ntAge(t.cr)} lalu`;
      const sub = el("span", "s", `${back ? `Online lagi sejak ${ntWhen(back.start)} · ` : ""}${problem} · ${t.status}${t.priority ? ` · ${t.priority}` : ""}`); sub.title = String(t.issue || "");
      b.append(el("span", `dot ${back || !NT_ACTIVE.test(t.status) ? "ok" : sla !== null ? "down" : "drop"}`), name, right, sub);
      b.onclick = () => { ntState.open = open ? null : t.id; drawBody(); }; wrap.append(b);
      if (!open) return wrap;
      const body = el("div"); body.style.padding = "0 12px 12px";
      const pre = el("div", "pw msg"); pre.textContent = t.issue || ""; body.append(pre);
      const dl = el("dl", "facts");
      for (const [k, v] of [["Tiket", t.ticketId], ["Status", t.status], ["Kategori", t.category], ["Prioritas", t.priority], ["Dibuat", `${ntWhen(t.cr)} (${ntAge(t.cr)} lalu)`], ["Update terakhir", `${ntWhen(t.up)} (${ntAge(t.up)} lalu)`], ["Pelanggan", t.customerName], ["SPK", t.workOrderId]])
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
        const x = armButton(arm.nospk, "Tutup (tanpa SPK)", "Click again: close it, as the ERP's Sudah Normal does", () => { arm.nospk.armed = 0; ntCloseNoSpk(t); }, () => drawBody(), `nt${t.id}nospk`);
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
