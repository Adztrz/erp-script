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
