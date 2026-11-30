    // ---- Tiket NOC: the tickets assigned to Tim NOC, in the Dock ----
    // The ERP's Tiket page loads the 500 newest tickets of every team, so older NOC tickets that are still open fall off it.
    // Here: every ticket assigned to "Tim NOC" (the newest 500 of them), the open ones first, with the page's own SLA rule
    // (Terbuka over 24 h or Sedang Diproses over 48 h without an update), search, and each ticket's detail. The actions are
    // the ERP's own: "Sudah Normal (Tutup)", "Eskalasi ke Teknisi" and the auto-close hold are pressed in that ticket's
    // detail window on the Tiket page (opened with its own link, ?cari=…&rekam=…), so the SPK, the team routing and the
    // team leader's notice happen exactly as they do there. Each asks for a second click first.
    const NT_GO = "erpDock.ntGo", NT_ACTIVE = /^(Terbuka|Sedang Diproses)$/;
    let ntData = null, ntLoading = null; // { at, list, err }
    const ntState = { tab: "aktif", q: "", open: null, arms: {}, msg: null };
    const tsMs = (v) => (v?.seconds ? v.seconds * 1000 : typeof v === "string" ? Date.parse(v) || 0 : typeof v === "number" ? v : 0);
    // the page's rule: hours past SLA since the last update, or null when within it (or closed)
    const ntSla = (t) => { const h = (Date.now() - (t.up || t.cr)) / 3600000;
      return t.status === "Terbuka" && h > 24 ? Math.floor(h) : t.status === "Sedang Diproses" && h > 48 ? Math.floor(h) : null; };
    function ntLoad(force) {
      if (!force && ntData && Date.now() - ntData.at < 55000) return Promise.resolve(ntData);
      // the newest 500 (for Terselesaikan / Semua) and every open one however old (where= twice is an AND)
      const q = (extra, n) => api(`/api/pg-read/tickets?where=${encodeURIComponent("assignedTo:Tim NOC")}${extra}&limit=${n}&orderBy=${encodeURIComponent("createdAt:desc")}`).then((j) => j.data || []);
      return (ntLoading ||= Promise.all([q("", 500), q(`&where=${encodeURIComponent("status:Terbuka")}`, 2000), q(`&where=${encodeURIComponent("status:Sedang Diproses")}`, 2000)])
        .then((parts) => { const seen = new Map(); for (const t of parts.flat()) seen.set(t.id, { ...t, cr: tsMs(t.createdAt), up: tsMs(t.updatedAt) });
          return (ntData = { at: Date.now(), list: [...seen.values()].sort((a, b) => b.cr - a.cr) }); })
        .catch((err) => (ntData = { at: Date.now(), list: ntData?.list || [], err: err.message }))
        .finally(() => { ntLoading = null; }));
    }
    const ntAge = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? `${m} mnt` : m < 48 * 60 ? `${Math.round(m / 60)} jam` : `${Math.round(m / 1440)} hari`; };
    const ntWhen = (t) => (t ? new Date(t).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
    function ntView() {
      const out = [], head = el("div", "rhead"), e = el("div", "eyebrow"); e.style.margin = "10px 6px 6px"; e.append("Tiket NOC");
      const tools = el("div", "tools"), erp = el("a", "btn", "Tiket ↗"); erp.href = "/tickets";
      const again = el("button", "btn", ntLoading ? "Reading…" : "Refresh"); again.type = "button"; again.onclick = () => { ntLoad(true).then(() => view.mode === "tickets" && drawBody()); drawBody(); };
      const nu = el("button", "btn", "New ticket"); nu.type = "button"; nu.title = "The ERP's Buat Tiket form"; nu.onclick = () => openTicket(null);
      tools.append(nu, again, erp); head.append(e, tools);
      const back = el("button", "back", "← Back"); back.type = "button"; back.style.marginLeft = "6px"; back.onclick = () => { view.mode = null; drawBody(); };
      out.push(head, back);
      if (ntState.msg) { out.push(el("p", `note ${ntState.msg.bad ? "late" : ""}`, ntState.msg.text)); }
      if (!ntData) { out.push(el("p", "note ld", "Reading Tim NOC's tickets…")); ntLoad().then(() => view.mode === "tickets" && drawBody()); return out; }
      if (ntData.err) out.push(el("p", "note late", `The ERP didn't answer: ${ntData.err}`));
      const all = ntData.list, active = all.filter((t) => NT_ACTIVE.test(t.status)), late = active.filter((t) => ntSla(t) !== null);
      const tabs = el("div", "seg rise"); tabs.style.margin = "4px 6px 8px";
      for (const [k, label, n] of [["aktif", "Aktif", active.length], ["lewat", "Lewat SLA", late.length], ["selesai", "Terselesaikan", all.filter((t) => t.status === "Terselesaikan").length], ["semua", "Semua", all.length]]) {
        const b = el("button", null, `${label} ${n}`); b.type = "button"; b.setAttribute("aria-pressed", String(ntState.tab === k));
        b.onclick = () => { ntState.tab = k; drawBody(); }; tabs.append(b); }
      out.push(tabs);
      const q = el("input", "field"); q.placeholder = "Cari ID / nama / masalah"; q.value = ntState.q; q.style.margin = "0 6px 8px"; q.style.width = "calc(100% - 12px)";
      q.oninput = () => { ntState.q = q.value; const pos = q.selectionStart; drawBody(); const n = document.querySelector(".erp-dock input.nt-q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
      q.classList.add("nt-q"); out.push(q);
      const needle = fold(ntState.q.trim());
      let list = ntState.tab === "aktif" ? active : ntState.tab === "lewat" ? late : ntState.tab === "selesai" ? all.filter((t) => t.status === "Terselesaikan") : all;
      if (needle) list = list.filter((t) => fold(`${t.ticketId} ${t.customerName} ${t.issue} ${t.category}`).includes(needle));
      if (ntState.tab === "aktif" || ntState.tab === "lewat") list = [...list].sort((a, b) => (ntSla(b) ?? -1) - (ntSla(a) ?? -1) || a.cr - b.cr); // longest past SLA first, then oldest
      if (!list.length) out.push(el("p", "note", needle ? "No ticket matches." : ntState.tab === "aktif" ? "Tim NOC has no open tickets." : "Nothing here."));
      out.push(el("p", "note", `Every open ticket of Tim NOC, and the newest 500 of the rest · read ${ntAge(ntData.at)} ago`));
      list.slice(0, 80).forEach((t, i) => out.push(ntItem(t, i)));
      if (list.length > 80) out.push(el("p", "note", `${list.length - 80} more: narrow it with the search.`));
      return out;
    }
    function ntItem(t, i) {
      const wrap = el("div", "near rise"); wrap.style.setProperty("--i", String(Math.min(i, 8))); wrap.style.padding = "0";
      const sla = ntSla(t), open = ntState.open === t.id;
      const b = el("button", "item"); b.type = "button"; b.setAttribute("aria-expanded", String(open));
      b.append(el("span", `dot ${sla !== null ? "down" : NT_ACTIVE.test(t.status) ? "drop" : "ok"}`), el("span", "t", t.customerName || t.ticketId),
        el("span", "r", `${t.ticketId} · ${ntAge(t.cr)}`),
        el("span", "s", `${sla !== null ? `Lewat SLA · ${sla} j tanpa update · ` : ""}${t.status} · ${t.category || "—"} · ${t.priority || "—"} · ${String(t.issue || "").split("\n")[0].slice(0, 90)}`));
      b.onclick = () => { ntState.open = open ? null : t.id; drawBody(); }; wrap.append(b);
      if (!open) return wrap;
      const body = el("div"); body.style.padding = "0 12px 12px";
      const pre = el("div", "pw msg"); pre.textContent = t.issue || ""; body.append(pre);
      const dl = el("dl", "facts");
      for (const [k, v] of [["Tiket", t.ticketId], ["Status", t.status], ["Kategori", t.category], ["Prioritas", t.priority], ["Dibuat", `${ntWhen(t.cr)} (${ntAge(t.cr)} lalu)`], ["Update terakhir", `${ntWhen(t.up)} (${ntAge(t.up)} lalu)`], ["Pelanggan", t.customerName], ["SPK", t.workOrderId]])
        if (v) dl.append(el("dt", null, k), el("dd", null, String(v)));
      body.append(dl);
      const acts = el("div", "actions"), arm = (ntState.arms[t.id] ||= {});
      const act = (key, label, armed, what) => { arm[key] ||= { armed: 0 };
        const x = armButton(arm[key], label, armed, () => { arm[key].armed = 0; ntGo(t, what); }, () => drawBody(), `nt${t.id}${key}`);
        x.classList.remove("wide"); acts.append(x); };
      if (NT_ACTIVE.test(t.status) && t.workOrderId) {
        act("tutup", "Sudah Normal (Tutup)", "Click again: close it as normal again", "tutup");
        act("esk", "Eskalasi ke Teknisi", "Click again: hand it to the field team", "eskalasi");
        const h = el("button", "btn", "Tahan / lepas Auto-Close"); h.type = "button"; h.title = "The ERP's Tahan Auto-Close switch for this ticket"; h.onclick = () => ntGo(t, "tahan"); acts.append(h);
      }
      const d = el("button", "btn", "Detail in ERP ↗"); d.type = "button"; d.title = "This ticket's window on the Tiket page (AI summary, history)"; d.onclick = () => ntGo(t, "lihat"); acts.append(d);
      const c = customers?.find((r) => r.customerDocId && r.customerDocId === t.customerId);
      if (c) { const cc = el("button", "btn", "Customer card"); cc.type = "button"; cc.onclick = () => { view.mode = null; view.card = c; view.sel = 0; remember(c); draw(); }; acts.prepend(cc); }
      const cp = el("button", "btn", "Copy"); cp.type = "button"; cp.onclick = () => copy(`${t.ticketId} · ${t.customerName}\n${t.issue}`, cp); acts.append(cp);
      body.append(acts); wrap.append(body);
      if (!c && t.customerId && t.customerId !== "SYSTEM" && !customers) data().then(() => view.mode === "tickets" && drawBody()).catch(() => {});
      return wrap;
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
    setInterval(() => { if (view.mode === "tickets" && !document.hidden && document.querySelector(".erp-dock")) ntLoad(true).then(() => view.mode === "tickets" && !document.activeElement?.classList.contains("nt-q") && drawBody()); }, 60000);
