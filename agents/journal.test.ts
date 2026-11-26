import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { SessionEvent } from "@github/copilot-sdk";
import { Journal } from "./journal.js";

test("journal preserves actual subagent activity and associates questions with answers", () => {
  const directory = mkdtempSync(join(tmpdir(), "agent-journal-"));
  try {
    const journal = new Journal(directory);
    const event: SessionEvent = {
      type: "subagent.started",
      id: "event-1",
      parentId: null,
      timestamp: "2026-11-26T00:00:00Z",
      agentId: "agent-1",
      data: { agentName: "impact-investigator", agentDisplayName: "影響調査担当", agentDescription: "調査", toolCallId: "call-1" },
    };
    journal.recordEvent(event);
    journal.recordInput("question", "request-1", "絞り込み方式は？", ["キャッシュ", "再検索"]);
    journal.recordInput("answer", "request-1", "キャッシュ");
    const records = readFileSync(journal.path, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    assert.equal(records.length, 3);
    assert.equal(records[0].id, "event-1");
    assert.equal(records[0].data.toolCallId, "call-1");
    assert.equal(records[1].requestId, records[2].requestId);
    assert.deepEqual(records[1].choices, ["キャッシュ", "再検索"]);
    assert.equal(records[2].content, "キャッシュ");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
