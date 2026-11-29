    // ---- Technicians on the map: where the field team is now ----
    // The ERP's app reports each employee's position (liveEmployeeLocations in Firestore: name, position, a GeoPoint and
    // when it was last seen). The technical staff (Teknisi Lapangan, Kepala/Anggota Regu, KorCam Teknis, Kepala Teknis,
    // Feeder Backbone) seen in the last 12 hours show on the card's map and the area maps as small blue diamonds: solid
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
          .filter((t) => t.p && Number.isFinite(t.p.lat) && Math.abs(t.p.lat) > 0.1 && TECH_ROLE.test(t.role) && !/logistik/i.test(t.role));
        tekAt = Date.now(); return tekList;
      })().finally(() => { tekLoading = null; }));
    }
    const techAge = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 1 ? "baru saja" : m < 60 ? `${m} mnt lalu` : `${Math.round(m / 60)} jam lalu`; };
    const far = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
    // the layer: `at` places a {lat,lng} in the map's pixels, `from` (optional) is the customer, `tip` the map's tooltip
    function techLayer(box, at, w, h, tip, from) {
      const layer = el("div", "tekList"); layer.hidden = !techOn();
      const fill = (list) => {
        const out = [];
        for (const t of list) { const [x, y] = at(t.p); if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
          const age = Date.now() - t.seen, d = el("span", `tech${age < 15 * 60000 ? " live" : age < 2 * 3600000 ? " recent" : " old"}`);
          d.style.left = `${x}px`; d.style.top = `${y}px`;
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
