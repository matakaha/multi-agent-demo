import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { createApp } from "./app.js";
import { TaskDatabase } from "./database.js";
import type { Task } from "../shared/task.js";

test("API supports task creation, updates, persistence, and demo reset", async () => {
  const directory = mkdtempSync(join(tmpdir(), "todo-demo-"));
  const path = join(directory, "tasks.sqlite");
  let database = new TaskDatabase(path, new Date(2026, 10, 26, 12));
  const server = createApp(database);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const json = (method: string, value: unknown): RequestInit => ({
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
  try {
    let response = await fetch(`${base}/api/tasks`);
    const initial = await response.json() as { tasks: Task[] };
    assert.equal(initial.tasks.length, 5);
    assert.deepEqual(initial.tasks.map((task) => task.dueDate), ["2026-11-23", "2026-11-26", "2026-11-29", null, "2026-11-25"]);
    assert.equal(initial.tasks[4].completed, true);

    response = await fetch(`${base}/api/tasks`, json("POST", { title: "  新しいタスク  ", dueDate: "2026-12-01" }));
    assert.equal(response.status, 201);
    const created = (await response.json() as { task: Task }).task;
    assert.equal(created.title, "新しいタスク");
    response = await fetch(`${base}/api/tasks/${created.id}`, json("PATCH", { completed: true }));
    assert.equal((await response.json() as { task: Task }).task.completed, true);
    response = await fetch(`${base}/api/tasks/99999`, json("PATCH", { completed: true }));
    assert.equal(response.status, 404);
    response = await fetch(`${base}/api/tasks`, json("POST", { title: "", dueDate: null }));
    assert.equal(response.status, 400);
    response = await fetch(`${base}/api/tasks`, json("POST", { title: "無効な日付", dueDate: "2026-02-30" }));
    assert.equal(response.status, 400);
    response = await fetch(`${base}/api/demo/reset`, { method: "POST" });
    assert.equal(response.status, 415);

    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    database.close();
    database = new TaskDatabase(path);
    assert.equal(database.get(created.id)?.completed, true);
    assert.equal(database.list().length, 6);
    const reset = database.reset(new Date(2026, 10, 26, 12));
    assert.equal(reset.length, 5);
    assert.ok(!reset.some((task) => task.title === created.title));
  } finally {
    if (server.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
