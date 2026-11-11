import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

// isolated data dir for the test database and keys
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "revaik-audit-"));
const audit = await import("../src/engine/audit.js");
const { db } = await import("../src/store.js");

test("hash chain verifies, and tampering is detected", () => {
  const id = "f_test";
  audit.log(id, "engine", "file.received", { after: { name: "x.pdf" } });
  audit.log(id, "engine", "field.extracted", { target: "invoice", after: { values: { a: 1 } } });
  audit.log(id, "Aniz B N", "field.corrected", { target: "invoice.header.a", before: { value: 1 }, after: { value: 2 }, reason: "typo" });
  const ok = audit.verify(id);
  assert.equal(ok.ok, true);
  assert.equal(ok.count, 3);

  // the table refuses edits
  assert.throws(() => db.prepare(`UPDATE audit SET reason = 'x' WHERE file_id = ?`).run(id), /append-only/);

  // simulate someone bypassing the trigger
  db.exec(`DROP TRIGGER audit_no_update`);
  db.prepare(`UPDATE audit SET after = ? WHERE file_id = ? AND seq = 3`).run(JSON.stringify({ value: 3 }), id);
  const bad = audit.verify(id);
  assert.equal(bad.ok, false);
  assert.equal(bad.problems[0].seq, 3);
});

test("canonical JSON sorts keys", () => {
  assert.equal(audit.canonical({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
});
