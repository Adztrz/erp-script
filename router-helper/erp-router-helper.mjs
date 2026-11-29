#!/usr/bin/env node
// ERP router helper: lets the router bridge (and so the Dock's Remote) open a customer's modem page through the RO
// itself, over the NOC WireGuard, using the RouterOS API (port 8728) with an existing RouterOS login. A browser can't
// speak that protocol, so this small program does it on this PC and the bridge asks it on 127.0.0.1 only.
//
//   node erp-router-helper.mjs setup   ask the login (typed here, kept in ~/.config/erp-router-helper/config.json,
//                                      readable only by you), find every RO on the WireGuard, print the bridge key
//   node erp-router-helper.mjs find    find the ROs again (after an RO is added or renamed)
//   node erp-router-helper.mjs serve   run it (keep it running while you work; `--port` to change 8737)
//
// What it does on a router, only when the bridge asks: a dst-nat port for your WireGuard address only, to the modem's
// port 80, a matching forward accept when the router needs one, and a one-shot scheduler that removes all of it after
// 30 minutes (5-60). Nothing else. Requests need the bridge key, so other web pages can't use it.
import net from "node:net";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import readline from "node:readline";

const DIR = path.join(os.homedir(), ".config", "erp-router-helper"), CONF = path.join(DIR, "config.json");
const NET = "10.99.98", API_PORT = 8728;
const load = () => { try { return JSON.parse(fs.readFileSync(CONF, "utf8")); } catch { return {}; } };
const store = (c) => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(CONF, JSON.stringify(c, null, 1), { mode: 0o600 }); fs.chmodSync(CONF, 0o600); };

// ---- RouterOS API (plain, port 8728): length-prefixed words, a sentence ends with an empty word ----
export function encLen(n) {
  if (n < 0x80) return Buffer.from([n]);
  if (n < 0x4000) return Buffer.from([(n >> 8) | 0x80, n & 0xff]);
  if (n < 0x200000) return Buffer.from([(n >> 16) | 0xc0, (n >> 8) & 0xff, n & 0xff]);
  if (n < 0x10000000) return Buffer.from([(n >> 24) | 0xe0, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
  return Buffer.from([0xf0, (n >> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]);
}
export function decLen(b, i) { // → [length, bytes used] or null when more bytes are needed
  if (i >= b.length) return null; const c = b[i];
  const need = c < 0x80 ? 1 : c < 0xc0 ? 2 : c < 0xe0 ? 3 : c < 0xf0 ? 4 : 5; if (i + need > b.length) return null;
  if (need === 1) return [c, 1];
  if (need === 2) return [((c & 0x3f) << 8) | b[i + 1], 2];
  if (need === 3) return [((c & 0x1f) << 16) | (b[i + 1] << 8) | b[i + 2], 3];
  if (need === 4) return [(((c & 0x0f) << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0, 4];
  return [((b[i + 1] << 24) | (b[i + 2] << 16) | (b[i + 3] << 8) | b[i + 4]) >>> 0, 5];
}
export const encSentence = (words) => Buffer.concat([...words.flatMap((w) => { const x = Buffer.from(w, "utf8"); return [encLen(x.length), x]; }), Buffer.from([0])]);

class Api {
  constructor(host) { this.host = host; this.buf = Buffer.alloc(0); this.words = []; this.wait = []; }
  connect(ms = 2500) {
    return new Promise((ok, no) => {
      const s = (this.s = net.connect({ host: this.host, port: API_PORT }));
      const t = setTimeout(() => { s.destroy(); no(new Error(`${this.host}: no answer on ${API_PORT}`)); }, ms);
      s.once("connect", () => { clearTimeout(t); s.setTimeout(15000, () => s.destroy(new Error(`${this.host}: no answer in 15 s`))); ok(); });
      s.once("error", (e) => { clearTimeout(t); no(e); this.fail(e); });
      s.on("close", () => this.fail(new Error(`${this.host}: connection closed`)));
      s.on("data", (d) => this.read(d));
    });
  }
  read(d) {
    this.buf = Buffer.concat([this.buf, d]); let i = 0;
    for (;;) { const l = decLen(this.buf, i); if (!l || i + l[1] + l[0] > this.buf.length) break;
      const w = this.buf.subarray(i + l[1], i + l[1] + l[0]).toString("utf8"); i += l[1] + l[0];
      if (w === "") { const sent = this.words; this.words = []; this.sentence(sent); } else this.words.push(w); }
    this.buf = this.buf.subarray(i);
  }
  sentence(s) {
    const w = this.wait[0]; if (!w) return; const kind = s[0], attrs = {};
    for (const x of s.slice(1)) { const m = /^=([^=]*)=(.*)$/s.exec(x); if (m) attrs[m[1]] = m[2]; }
    if (kind === "!re") w.rows.push(attrs);
    else if (kind === "!trap") w.err = attrs.message || "refused";
    else if (kind === "!fatal") { w.err = s.slice(1).join(" ") || "fatal"; }
    if (kind === "!done" || kind === "!fatal") { this.wait.shift(); w.err ? w.no(new Error(`${this.host}: ${w.err}`)) : w.ok({ rows: w.rows, ret: attrs.ret }); }
  }
  fail(e) { for (const w of this.wait.splice(0)) w.no(e); }
  cmd(...words) { return new Promise((ok, no) => { this.wait.push({ ok, no, rows: [], err: null }); this.s.write(encSentence(words)); }); }
  close() { try { this.s?.end(); } catch { /* gone */ } }
}
export async function session(host, user, pass, fn) {
  const a = new Api(host); await a.connect();
  try { await a.cmd("/login", `=name=${user}`, `=password=${pass}`); return await fn(a); } finally { a.close(); }
}

// ---- find the ROs on the WireGuard: each address that takes the login answers with its name ----
async function find(c) {
  const found = [], refused = [], hosts = Array.from({ length: 254 }, (_, i) => `${NET}.${i + 1}`); let next = 0;
  await Promise.all(Array.from({ length: 32 }, async () => { while (next < hosts.length) { const h = hosts[next++];
    try { const name = await session(h, c.user, c.pass, async (a) => (await a.cmd("/system/identity/print")).rows[0]?.name); if (name) found.push({ name: name.trim(), host: h }); }
    catch (e) { if (/login|password|invalid user|not allowed/i.test(e.message)) refused.push(h); } } }));
  return { found: found.sort((a, b) => a.name.localeCompare(b.name)), refused };
}

// ---- open and close, the same steps as the bridge's REST version ----
const fold = (x) => String(x || "").toUpperCase().replace(/^RO[\s-]+/, "").trim().split(/[\s-]/)[0];
export const privateIp = (ip) => { const o = String(ip).split(".").map(Number); if (o.length !== 4 || o.some((x) => !(x >= 0 && x <= 255))) return false;
  return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168) || (o[0] === 100 && o[1] >= 64 && o[1] <= 127); };
const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function later(clock, minutes) {
  let y, mo, d, iso = true, m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clock.date);
  if (m) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; } else { m = /^([a-z]{3})\/(\d{2})\/(\d{4})$/i.exec(clock.date); if (!m) throw new Error(`router date "${clock.date}" not understood`); iso = false; mo = MON.indexOf(m[1].toLowerCase()); d = +m[2]; y = +m[3]; }
  const [hh, mi, ss] = clock.time.split(":").map(Number), x = new Date(Date.UTC(y, mo, d, hh, mi, ss) + minutes * 60000), p = (n) => String(n).padStart(2, "0");
  return { date: iso ? `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())}` : `${MON[x.getUTCMonth()]}/${p(x.getUTCDate())}/${x.getUTCFullYear()}`, time: `${p(x.getUTCHours())}:${p(x.getUTCMinutes())}:${p(x.getUTCSeconds())}` };
}
const roOf = (c, ro) => (c.ros || []).find((r) => fold(r.name) === fold(ro));

async function open(c, { ro, modemIp, minutes, tag }) {
  if (!privateIp(modemIp)) throw new Error(`${modemIp} isn't a customer modem address`);
  const r = roOf(c, ro); if (!r) throw Object.assign(new Error(`${ro} isn't on the helper's list (run: node erp-router-helper.mjs find)`), { code: "noro" });
  const mins = Math.max(5, Math.min(60, Number(minutes) || 30)), id = crypto.randomBytes(3).toString("hex");
  const label = `erpdock-remote ${String(tag || "").replace(/[^\w.-]/g, "")} ${id}`, sched = `erpdock-${id}`;
  return session(r.host, c.user, c.pass, async (a) => {
    const me = (await a.cmd("/user/active/print", `?name=${c.user}`)).rows.filter((x) => x.address).pop()?.address;
    if (!me) throw new Error(`${r.name}: couldn't see your address on the router`);
    let port = 0; for (let i = 0; i < 8 && !port; i++) { const p = 42000 + crypto.randomInt(1000); if (!(await a.cmd("/ip/firewall/nat/print", `?dst-port=${p}`)).rows.length) port = p; }
    if (!port) throw new Error(`${r.name}: no free port found`);
    const added = { nat: [], filter: [] };
    try {
      const first = (await a.cmd("/ip/firewall/nat/print", "?chain=dstnat", "=.proplist=.id")).rows[0]?.[".id"];
      const nat = await a.cmd("/ip/firewall/nat/add", "=chain=dstnat", "=action=dst-nat", "=protocol=tcp", "=dst-address-type=local", `=dst-port=${port}`,
        `=src-address=${me}`, `=to-addresses=${modemIp}`, "=to-ports=80", `=comment=${label}`, ...(first ? [`=place-before=${first}`] : []));
      added.nat.push(nat.ret);
      const fwd = (await a.cmd("/ip/firewall/filter/print", "?chain=forward", "=.proplist=.id,action,connection-nat-state,disabled")).rows;
      if (fwd.length && !fwd.some((x) => x.action === "accept" && /dstnat/.test(x["connection-nat-state"] || "") && x.disabled !== "true")) {
        const f = await a.cmd("/ip/firewall/filter/add", "=chain=forward", "=action=accept", "=protocol=tcp", `=src-address=${me}`, `=dst-address=${modemIp}`, "=dst-port=80", `=comment=${label}`, `=place-before=${fwd[0][".id"]}`);
        added.filter.push(f.ret);
      }
      const at = later((await a.cmd("/system/clock/print")).rows[0], mins);
      await a.cmd("/system/scheduler/add", `=name=${sched}`, `=start-date=${at.date}`, `=start-time=${at.time}`, "=interval=0s", "=policy=read,write", `=comment=${label}`,
        `=on-event=/ip firewall nat remove [find comment="${label}"]; /ip firewall filter remove [find comment="${label}"]; /system scheduler remove [find name="${sched}"]`);
    } catch (err) {
      for (const x of added.nat) await a.cmd("/ip/firewall/nat/remove", `=.id=${x}`).catch(() => {});
      for (const x of added.filter) await a.cmd("/ip/firewall/filter/remove", `=.id=${x}`).catch(() => {});
      throw err;
    }
    return { url: `http://${r.host}:${port}/`, until: Date.now() + mins * 60000, ro: r.name, me, handle: { ro: r.name, label, sched } };
  });
}
async function close(c, { handle }) {
  const r = roOf(c, handle?.ro); if (!r) throw new Error("that RO isn't on the helper's list any more");
  return session(r.host, c.user, c.pass, async (a) => {
    for (const p of ["/ip/firewall/nat", "/ip/firewall/filter", "/system/scheduler"])
      for (const x of (await a.cmd(`${p}/print`, `?comment=${handle.label}`, "=.proplist=.id")).rows) await a.cmd(`${p}/remove`, `=.id=${x[".id"]}`);
    return true;
  });
}

// ---- on 127.0.0.1 only, and only with the bridge key ----
function serve(port) {
  const c = load(); if (!c.user || !c.token) { console.error("Run setup first: node erp-router-helper.mjs setup"); process.exit(1); }
  http.createServer((req, res) => {
    const send = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
    const key = String(req.headers["x-helper-key"] || "");
    if (key.length !== c.token.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(c.token))) return send(403, { ok: false, error: "wrong helper key" });
    let body = ""; req.on("data", (d) => { body += d; if (body.length > 1e5) req.destroy(); });
    req.on("end", async () => {
      try {
        const q = body ? JSON.parse(body) : {}, cur = load();
        if (req.url === "/status") return send(200, { ok: true, data: { version: 1, ros: (cur.ros || []).map((r) => ({ name: r.name, nas: "", wg: true })) } });
        if (req.url === "/open") return send(200, { ok: true, data: await open(cur, q) });
        if (req.url === "/close") return send(200, { ok: true, data: await close(cur, q) });
        if (req.url === "/find") { const f = await find(cur); store({ ...cur, ros: f.found }); return send(200, { ok: true, data: { found: f.found.map((r) => `${r.name} (${r.host})`), refused: f.refused } }); }
        send(404, { ok: false, error: "unknown request" });
      } catch (err) { send(200, { ok: false, error: err.message, code: err.code }); }
    });
  }).listen(port, "127.0.0.1", () => console.log(`ERP router helper on http://127.0.0.1:${port} · ${(c.ros || []).length} ROs · Ctrl+C to stop`));
}

// ---- setup in the terminal: the password is typed here and never shown ----
function ask(q, hidden) {
  return new Promise((ok) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write("\n"); ok(a); });
  });
}
async function main() {
  const [cmd = "serve", ...rest] = process.argv.slice(2), port = Number(rest[rest.indexOf("--port") + 1]) || 8737;
  if (cmd === "setup") {
    const c = load();
    const user = (await ask(`RouterOS user on the ROs${c.user ? ` [${c.user}]` : ""}: `)) || c.user; if (!user) process.exit(1);
    const pass = await ask(`Password for ${user} (not shown): `, true);
    const next = { ...c, user, pass, token: c.token || crypto.randomBytes(18).toString("base64url") };
    console.log(`Looking for ROs on ${NET}.1-254 (port ${API_PORT})…`);
    const f = await find(next); store({ ...next, ros: f.found });
    console.log(f.found.length ? `Found ${f.found.length}:\n  ${f.found.map((r) => `${r.name}  ${r.host}`).join("\n  ")}` : "Found none: is this PC on the NOC WireGuard?");
    if (f.refused.length) console.log(`Login refused on: ${f.refused.join(", ")}`);
    console.log(`\nBridge key (Tampermonkey menu → "Router bridge: use the PC helper", paste once):\n  ${next.token}\n\nThen run: node ${path.basename(process.argv[1])} serve`);
  } else if (cmd === "find") {
    const c = load(); const f = await find(c); store({ ...c, ros: f.found });
    console.log(`Found ${f.found.length}:\n  ${f.found.map((r) => `${r.name}  ${r.host}`).join("\n  ")}`); if (f.refused.length) console.log(`Login refused on: ${f.refused.join(", ")}`);
  } else if (cmd === "serve") serve(port);
  else { console.log("node erp-router-helper.mjs setup | find | serve [--port 8737]"); process.exit(1); }
}
if (import.meta.url === `file://${process.argv[1]}`) main();
