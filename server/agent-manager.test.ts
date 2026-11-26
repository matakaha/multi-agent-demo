import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { SessionEvent } from "@github/copilot-sdk";
import { AgentConflict, AgentManager } from "./agent-manager.js";
import { createApp } from "./app.js";
import { TaskDatabase } from "./database.js";

const started: SessionEvent = {
  type: "subagent.started",
  id: "event-1",
  parentId: null,
  timestamp: "2026-11-26T00:00:00Z",
  agentId: "agent-1",
  data: { agentName: "impact-investigator", agentDisplayName: "影響調査担当", agentDescription: "調査", toolCallId: "call-1" },
};

test("run state follows real events and rejects stale or invalid answers", async () => {
  let received = "";
  const manager = new AgentManager(async ({ onEvent, ask }) => {
    onEvent(started);
    onEvent({
      type: "tool.execution_start", id: "read-start", parentId: "event-1", timestamp: "2026-11-26T00:00:01Z",
      data: { toolCallId: "read-1", toolName: "read_agent", arguments: { agent_id: "agent-1" } },
    });
    onEvent({
      type: "tool.execution_complete", id: "read-end", parentId: "read-start", timestamp: "2026-11-26T00:00:02Z",
      data: { toolCallId: "read-1", success: true, causalDependencies: ["message-1"] },
    });
    onEvent({
      type: "tool.execution_start", id: "poll-start", parentId: "read-end", timestamp: "2026-11-26T00:00:03Z",
      data: { toolCallId: "poll-1", toolName: "read_agent", arguments: { agent_id: "agent-1" } },
    });
    onEvent({
      type: "tool.execution_complete", id: "poll-end", parentId: "poll-start", timestamp: "2026-11-26T00:00:04Z",
      data: { toolCallId: "poll-1", success: true, causalDependencies: [] },
    });
    const response = await ask({ requestId: "q1", question: "どちらですか？", choices: ["A", "B"], allowFreeform: false });
    received = response.answer;
  });
  const updates: string[] = [];
  const unsubscribe = manager.subscribe((state) => updates.push(state.status));
  const run = manager.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(manager.snapshot().agents[0].status, "running");
  assert.equal(manager.snapshot().status, "waiting");
  assert.throws(() => manager.start(), AgentConflict);
  assert.throws(() => manager.answer("stale", "q1", "A"), AgentConflict);
  assert.throws(() => manager.answer(run.id!, "q1", "invalid"), AgentConflict);
  assert.equal(manager.snapshot().status, "waiting");
  manager.answer(run.id!, "q1", "A");
  assert.throws(() => manager.answer(run.id!, "q1", "B"), AgentConflict);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(received, "A");
  assert.equal(manager.snapshot().status, "completed");
  assert.deepEqual(manager.snapshot().activities.map((item) => item.kind), ["start", "handoff", "question", "answer"]);
  assert.equal(manager.snapshot().activities[1].actor, "影響調査担当 → 進行役");
  assert.ok(updates.includes("waiting"));
  unsubscribe();
  manager.close();
});

test("failed runs show errors and can be restarted", async () => {
  let attempts = 0;
  const manager = new AgentManager(async () => { attempts++; throw new Error("SDK failure"); });
  manager.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(manager.snapshot().status, "failed");
  assert.equal(manager.snapshot().error, "SDK failure");
  manager.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(attempts, 2);
  manager.close();
});

test("SSE reconnect receives current question and answer endpoint validates request identity", async () => {
  const db = new TaskDatabase(":memory:");
  const manager = new AgentManager(async ({ ask }) => {
    await ask({ requestId: "q1", question: "方式は？", choices: ["A", "B"], allowFreeform: false });
  });
  const server = createApp(db, manager);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = (body: object): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    const response = await fetch(`${base}/api/agents/start`, json({}));
    assert.equal(response.status, 202);
    const run = await response.json() as { id: string };
    await new Promise((resolve) => setImmediate(resolve));
    const stream = await fetch(`${base}/api/agents/events`);
    const reader = stream.body!.getReader();
    const chunk = await reader.read();
    const state = JSON.parse(new TextDecoder().decode(chunk.value).trim().slice("data: ".length));
    assert.equal(state.question.id, "q1");
    assert.equal(state.status, "waiting");
    await reader.cancel();
    const bad = await fetch(`${base}/api/agents/answer`, json({ runId: run.id, questionId: "old", answer: "A" }));
    assert.equal(bad.status, 409);
    const ok = await fetch(`${base}/api/agents/answer`, json({ runId: run.id, questionId: "q1", answer: "A" }));
    assert.equal(ok.status, 200);
  } finally {
    manager.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
