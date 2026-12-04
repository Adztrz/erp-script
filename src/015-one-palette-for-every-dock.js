  // ---------- one palette for every Dock surface ----------
  // The Dock, its switch, the LDN fast search, the aktivasi card, the chat and the Jam jaga pill all draw from these. CSS
  // reads them as custom properties (TOKENS, set on each surface's root); canvas and SVG code reads INK directly, since a
  // canvas can't read a CSS variable. red is for fills and dots; red-ink is the lighter red for small text on the dark
  // panels (≈6.4:1 where red is ≈4.6:1).
  const INK = Object.freeze({ canvas: "#07090b", card: "#090b0c", raised: "#1a1d1e", edge: "#363738", hair: "#262727", bone: "#e9e1dc",
    paper: "#efefed", body: "#b3b0af", muted: "#8a8b8a", green: "#55bc82", red: "#f12614", redInk: "#ff6a5c", amber: "#e0b252", blue: "#3e7edf" });
  const TOKENS = Object.entries(INK).map(([k, v]) => `--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${v};`).join(" ");
