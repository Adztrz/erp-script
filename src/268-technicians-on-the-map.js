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
        const head = el("div", "eyebrow"); head.style.margin = "10px 0 6px"; head.append("Terdekat sekarang", el("b", null, recent.length ? " · terlihat 2 jam terakhir" : " · tidak ada yang terlihat 2 jam terakhir, posisi terakhir"));
        box.replaceChildren(head, ...pick.map(({ t, d, age }) => { const row = el("div", "team");
          row.append(el("span", `tag k-tech${age < 15 * 60000 ? " live" : ""}`, far(d)), el("b", null, titleCase(t.name)), el("span", "sub", `${t.role} · ${techAge(age)}`)); return row; }));
      };
      if (tekList) draw(tekList); techList().then(draw).catch(() => {});
    }
    const techAge = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? "baru saja" : m < 60 ? `${m} mnt lalu` : `${Math.round(m / 60)} jam lalu`; };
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
