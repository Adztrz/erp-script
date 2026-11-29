// The PC helper's RouterOS API words, its schedule time and its address check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { encLen, decLen, encSentence, later, privateIp } from "../router-helper/erp-router-helper.mjs";

test("word lengths round-trip at every size boundary", () => {
  for (const n of [0, 1, 0x7f, 0x80, 0x3fff, 0x4000, 0x1fffff, 0x200000, 0xfffffff, 0x10000000]) {
    const b = encLen(n), d = decLen(b, 0);
    assert.deepEqual(d, [n, b.length], `length ${n}`);
  }
  assert.equal(decLen(Buffer.from([0x81]), 0), null, "a cut-off length waits for more bytes");
});

test("a sentence is its words, each with its length, then an empty word", () => {
  const s = encSentence(["/login", "=name=noc"]);
  assert.deepEqual([...s], [6, ...Buffer.from("/login"), 9, ...Buffer.from("=name=noc"), 0]);
});

test("the removal time is counted in the router's own clock format", () => {
  assert.deepEqual(later({ date: "2026-11-29", time: "23:50:00" }, 30), { date: "2026-11-30", time: "00:20:00" });
  assert.deepEqual(later({ date: "nov/29/2026", time: "10:00:00" }, 30), { date: "nov/29/2026", time: "10:30:00" });
});

test("only customer (private) addresses can be forwarded to", () => {
  for (const ip of ["172.16.113.217", "172.24.124.244", "10.1.2.3", "192.168.1.1", "100.64.0.9"]) assert.ok(privateIp(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "103.186.193.137", "1.2.3", "300.1.1.1"]) assert.ok(!privateIp(ip), ip);
});
