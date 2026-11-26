import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { projectReadOnly } from "./permissions.js";

test("permissions allow only project reads without managed approval or sandbox bypass", async () => {
  const directory = mkdtempSync(join(tmpdir(), "agent-permissions-"));
  const path = join(directory, "example.txt");
  writeFileSync(path, "example");
  const check = projectReadOnly(directory);
  const invocation = { sessionId: "test" };
  try {
    assert.equal((await check({ kind: "read", path, intention: "test" }, invocation)).kind, "approve-once");
    assert.equal((await check({ kind: "read", path: tmpdir(), intention: "test" }, invocation)).kind, "denied-by-rules");
    assert.equal((await check({ kind: "read", path, intention: "test", managedApprovalRequired: true }, invocation)).kind, "denied-by-rules");
    assert.equal((await check({ kind: "read", path, intention: "test", requestSandboxBypass: true }, invocation)).kind, "denied-by-rules");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
