    // ---- Chat: an Inbox WA conversation in a floating panel, opened from the Dock ----
    // Jam jaga's waiting chats, the customer card ("Chat") and Tiket NOC open the conversation here, without leaving the
    // page: the last messages (text, photos, shared locations), a reply box with the quick replies, and Send. It uses the
    // Inbox WA's own calls: the messages (read only), "dibaca" when the panel is opened (as opening the chat in Inbox WA
    // does), and "balas" to send as you, with the ERP's own greeting and signature unless "Tanpa salam" is ticked.
    // Up to three panels side by side; "–" folds one into a bubble. Outside WhatsApp's 24-hour window a reply needs a
    // paid template, so the panel says so and links to Inbox WA instead of sending.
    const chats = new Map(); // id → { id, el, msgs, last, info, min, timer, busy, err }
    const chatTime = (t) => { const d = new Date(t); return d.toDateString() === new Date().toDateString() ? hhmm(d) : d.toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
    async function chatFor(phone) { // a customer's chat id from their number (the Inbox WA's own search)
      const d = String(phone || "").replace(/\D/g, "").replace(/^0/, "62"); if (d.length < 9) return null;
      const j = await api(`/api/wa/inbox?cari=${encodeURIComponent(d)}&limit=5`).catch(() => null);
      return (j?.percakapan || []).find((c) => String(c.wa_id).replace(/\D/g, "") === d)?.id ?? null;
    }
    function chatOpen(id, title) {
      if (id == null) return;
      close(); // the Dock makes way, as it does when it takes you somewhere
      let c = chats.get(id);
      if (c) { c.min = false; c.el.classList.remove("min"); chatDraw(c); chatRead(c); return; }
      if (chats.size >= 3) { const oldest = [...chats.values()][0]; chatClose(oldest); }
      c = { id, el: el("section", "erp-chat"), msgs: [], last: 0, info: null, min: false, title: title || "Chat", err: "", draft: "", noGreet: false };
      c.el.setAttribute("aria-label", `WhatsApp chat ${c.title}`);
      chats.set(id, c); document.body.append(c.el); chatPlace(); chatDraw(c);
      chatLoad(c, true).then(() => chatRead(c));
      c.timer = setInterval(() => { if (!document.hidden && (!c.min || Date.now() % 20000 < 5000)) chatLoad(c); }, 5000);
    }
    function chatClose(c) { clearInterval(c.timer); c.el.remove(); chats.delete(c.id); chatPlace(); }
    function chatPlace() { let x = 84; for (const c of chats.values()) { c.el.style.right = `${x}px`; x += (c.min ? 196 : 372) + 10; } }
    async function chatLoad(c, first) {
      try {
        const [d, m] = await Promise.all([api(`/api/wa/inbox/${c.id}/detail`), api(`/api/wa/inbox/${c.id}${!first && c.last ? `?since=${c.last}` : "?limit=40"}`)]);
        c.info = d.percakapan || c.info; c.err = "";
        const fresh = m.pesan || [];
        if (first || m.resync) c.msgs = fresh; else { const have = new Set(c.msgs.map((x) => x.id)); for (const x of fresh) if (!have.has(x.id)) c.msgs.push(x); }
        c.msgs = c.msgs.slice(-80); const newIn = !first && fresh.some((x) => x.arah === "masuk");
        c.last = c.msgs.reduce((a, x) => Math.max(a, x.id), c.last);
        if (first || fresh.length || m.resync) { chatDraw(c); if (newIn && !c.min) chatRead(c); }
        else chatHead(c);
      } catch (err) { c.err = err.message; chatDraw(c); }
    }
    const chatRead = (c) => { if (!c.min) api(`/api/wa/inbox/${c.id}/dibaca`, {}).then(() => { if (typeof jgWa === "function") jgWa(); }).catch(() => {}); };
    const chatOpenWindow = (c) => { const t = Date.parse(c.info?.jendela_sampai_pada || ""); return t ? t > Date.now() : true; };
    function chatHead(c) {
      const h = c.el.querySelector(".ch-sub"); if (!h) return;
      const t = Date.parse(c.info?.jendela_sampai_pada || ""), left = t - Date.now();
      h.textContent = [c.info?.wa_id, c.info?.status, t ? (left > 0 ? `window ${Math.floor(left / 3600000)} j ${Math.floor((left % 3600000) / 60000)} m left` : "24-hour window closed") : ""].filter(Boolean).join(" · ");
    }
    function chatBubble(x, cid) {
      const out = x.arah === "keluar", b = el("div", `ch-msg ${out ? "out" : "in"}${x.status === "gagal" ? " fail" : ""}`);
      if (out) b.append(el("span", "ch-who", x.pengirim === "ai" ? "AI" : "CS"));
      const loc = x.tipe === "location" && x.meta?.lokasi;
      if (loc) { const a = el("a", null, `📍 ${loc.nama || "Lokasi dibagikan"}${loc.alamat ? ` · ${loc.alamat}` : ""}`); a.href = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`; a.target = "_blank"; a.rel = "noreferrer"; b.append(a); }
      else if (/^(image|sticker)$/.test(x.tipe) && (x.media_id || x.media_url)) {
        const img = el("img"); img.alt = x.body || "foto"; img.loading = "lazy"; b.append(img);
        token().then((auth) => realFetch(`/api/wa/inbox/media/${x.id}`, { headers: { authorization: auth } })).then((r) => (r.ok ? r.blob() : null)).then((bl) => { if (bl) img.src = URL.createObjectURL(bl); else img.replaceWith(el("em", null, "[foto tidak bisa dimuat]")); }).catch(() => {});
        if (x.body) b.append(el("div", null, x.body));
      } else if (/^(video|audio|document)$/.test(x.tipe)) { // opened from Inbox WA (its own player and download)
        const a = el("a", null, `${x.tipe === "video" ? "🎞 Video" : x.tipe === "audio" ? "🎙 Pesan suara" : `📄 ${x.media_nama || "Dokumen"}`} · open in Inbox WA`); a.href = `/wa/inbox?c=${cid}`; b.append(a);
        if (x.body) b.append(el("div", null, x.body));
      } else if (x.body) b.append(el("div", null, x.body));
      else b.append(el("em", null, `[${x.tipe || "pesan"}]`));
      b.append(el("span", "ch-time", `${chatTime(x.dibuat_pada)}${out && x.status ? ` · ${x.status}` : ""}`));
      return b;
    }
    function chatDraw(c) {
      const head = el("header", "ch-head"), name = el("button", "ch-name"); name.type = "button";
      name.append(el("b", null, c.info ? (c.info.nama_terdaftar || c.info.nama_kontak || c.title) : c.title), el("span", "ch-sub", ""));
      name.onclick = () => { c.min = !c.min; c.el.classList.toggle("min", c.min); chatPlace(); if (!c.min) { chatDraw(c); chatRead(c); } };
      const tools = el("span", "ch-tools");
      const erp = el("a", null, "↗"); erp.href = `/wa/inbox?c=${c.id}`; erp.title = "Open in Inbox WA";
      const mn = el("button", null, "–"); mn.type = "button"; mn.title = "Fold"; mn.onclick = () => { c.min = !c.min; c.el.classList.toggle("min", c.min); chatPlace(); if (!c.min) chatDraw(c); };
      const x = el("button", null, "×"); x.type = "button"; x.title = "Close"; x.onclick = () => chatClose(c);
      tools.append(erp, mn, x); head.append(name, tools);
      if (c.min) { c.el.replaceChildren(head); chatHead(c); return; }
      const body = el("div", "ch-body");
      if (c.err) body.append(el("p", "ch-note", `Inbox WA didn't answer: ${c.err}`));
      else if (!c.info) body.append(el("p", "ch-note", "Loading the chat…"));
      let day = "";
      for (const m of c.msgs) { const d = new Date(m.dibuat_pada).toDateString(); if (d !== day) { day = d; body.append(el("div", "ch-day", d === new Date().toDateString() ? "Hari ini" : new Date(m.dibuat_pada).toLocaleDateString("id-ID", { day: "numeric", month: "short" }))); } body.append(chatBubble(m, c.id)); }
      const foot = el("footer", "ch-foot");
      if (c.info && !chatOpenWindow(c)) {
        const p = el("p", "ch-note"); const a = el("a", null, "Inbox WA"); a.href = `/wa/inbox?c=${c.id}`;
        p.append("The 24-hour window is closed: WhatsApp only allows a paid template now. Send it from ", a, "."); foot.append(p);
      } else {
        const quick = el("div", "ch-quick"); let own = []; try { own = JSON.parse(localStorage.getItem(QUICK)) || []; } catch {}
        for (const [l, t] of [...QUICK_START, ...own]) { const q = el("button", null, l); q.type = "button"; q.title = t; q.onclick = () => { ta.value = t; c.draft = t; ta.focus(); }; quick.append(q); }
        const ta = el("textarea"); ta.rows = 2; ta.placeholder = "Tulis balasan… (Enter kirim, Shift+Enter baris baru)"; ta.value = c.draft; ta.oninput = () => { c.draft = ta.value; };
        const row = el("div", "ch-row"), ng = el("label"), cb = el("input"); cb.type = "checkbox"; cb.checked = c.noGreet; cb.onchange = () => { c.noGreet = cb.checked; }; ng.append(cb, " Tanpa salam");
        const send = el("button", "btn primary", "Kirim"); send.type = "button";
        const go = async () => {
          const text = ta.value.trim(); if (!text || c.busy) return;
          c.busy = true; send.disabled = true; send.textContent = "Mengirim…";
          try { await api(`/api/wa/inbox/${c.id}/balas`, { text, tanpaSalam: c.noGreet, tanpaTtd: false }); c.draft = ""; await chatLoad(c); if (typeof jgWa === "function") jgWa(); }
          catch (err) { c.err = ""; send.textContent = "Kirim"; alert(`Not sent: ${err.message}`); }
          finally { c.busy = false; send.disabled = false; send.textContent = "Kirim"; }
        };
        send.onclick = go; ta.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); } };
        row.append(ng, send); foot.append(quick, ta, row);
        setTimeout(() => ta.isConnected && document.activeElement === document.body && ta.focus(), 0);
      }
      const keepFocus = c.el.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA";
      c.el.replaceChildren(head, body, foot); chatHead(c);
      body.scrollTop = body.scrollHeight;
      if (keepFocus) { const t = c.el.querySelector("textarea"); t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); }
    }
    // the card's and Tiket NOC's "Chat": find their chat by number, then open it
    async function chatWith(name, phone, btn) {
      if (btn) { btn.disabled = true; btn.textContent = "Finding the chat…"; }
      const id = await chatFor(phone);
      if (btn) { btn.disabled = false; btn.textContent = id == null ? "No WA chat" : "Chat"; }
      if (id != null) chatOpen(id, name);
    }
    { const css = document.createElement("style"); css.id = "erp-chat"; css.textContent = `
      .erp-chat { position: fixed; bottom: 16px; z-index: 2147483001; width: 372px; height: min(560px, calc(100vh - 32px)); display: flex; flex-direction: column;
        background: #0b0e10; color: #e9e1dc; border: 1px solid #262727; border-radius: 12px; box-shadow: 0 12px 40px rgba(0,0,0,.45); font: 13px/1.4 system-ui, sans-serif; overflow: hidden; }
      .erp-chat.min { width: 196px; height: auto; }
      .erp-chat .ch-head { display: flex; align-items: center; gap: 6px; padding: 8px 8px 8px 12px; border-bottom: 1px solid #262727; background: #101416; }
      .erp-chat .ch-name { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; background: none; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 0; }
      .erp-chat .ch-name b { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
      .erp-chat .ch-sub { font-size: 11px; color: #8a8b8a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
      .erp-chat .ch-tools { display: flex; gap: 2px; } .erp-chat .ch-tools > * { width: 26px; height: 26px; display: grid; place-items: center; border: 0; border-radius: 6px; background: none; color: #b3b0af; font-size: 15px; cursor: pointer; text-decoration: none; }
      .erp-chat .ch-tools > *:hover { background: #1a1d1e; color: #efefed; }
      .erp-chat .ch-body { flex: 1; overflow-y: auto; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
      .erp-chat .ch-day { align-self: center; font-size: 11px; color: #8a8b8a; background: #15191b; padding: 1px 8px; border-radius: 6px; margin: 6px 0 2px; }
      .erp-chat .ch-msg { max-width: 82%; padding: 6px 9px; border-radius: 9px; white-space: pre-wrap; overflow-wrap: anywhere; display: flex; flex-direction: column; gap: 2px; }
      .erp-chat .ch-msg.in { align-self: flex-start; background: #1b2124; border-top-left-radius: 2px; }
      .erp-chat .ch-msg.out { align-self: flex-end; background: #1f3a33; border-top-right-radius: 2px; } .erp-chat .ch-msg.fail { box-shadow: 0 0 0 1px #e5484d; }
      .erp-chat .ch-msg img { max-width: 100%; max-height: 220px; border-radius: 6px; } .erp-chat .ch-msg a { color: #9fd3ff; }
      .erp-chat .ch-who { font-size: 10.5px; color: #8fc9b5; font-weight: 600; } .erp-chat .ch-time { align-self: flex-end; font-size: 10.5px; color: #8a8b8a; }
      .erp-chat .ch-note { color: #b3b0af; font-size: 12px; margin: 6px 2px; } .erp-chat .ch-note a { color: #e9e1dc; }
      .erp-chat .ch-foot { border-top: 1px solid #262727; padding: 8px; display: flex; flex-direction: column; gap: 6px; }
      .erp-chat .ch-quick { display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none; } .erp-chat .ch-quick button { flex: none; border: 1px solid #363738; background: none; color: #b3b0af; border-radius: 999px; padding: 2px 9px; font: inherit; font-size: 11.5px; cursor: pointer; }
      .erp-chat .ch-quick button:hover { color: #efefed; border-color: #8a8b8a; }
      .erp-chat textarea { resize: none; width: 100%; box-sizing: border-box; background: #07090b; color: #efefed; border: 1px solid #363738; border-radius: 8px; padding: 7px 9px; font: inherit; }
      .erp-chat textarea:focus { outline: none; border-color: #e9e1dc; }
      .erp-chat .ch-row { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #b3b0af; }
      .erp-chat .ch-row .btn { border: 0; border-radius: 8px; padding: 6px 14px; background: #e9e1dc; color: #07090b; font: inherit; font-weight: 600; cursor: pointer; } .erp-chat .ch-row .btn:disabled { opacity: .6; }
      @media (prefers-reduced-motion: no-preference) { .erp-chat { animation: erp-chat-in .18s ease-out; } @keyframes erp-chat-in { from { opacity: 0; transform: translateY(8px); } } }`;
      (document.head || document.documentElement).append(css); }
