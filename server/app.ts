import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { TaskDatabase } from "./database.js";
import { AgentConflict, type AgentManager } from "./agent-manager.js";

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  let body = "";
  for await (const chunk of request) {
    body += chunk.toString();
    if (Buffer.byteLength(body) > 16_384) throw new Error("リクエストが大きすぎます。");
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new Error("JSONの形式が正しくありません。");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function createApp(database: TaskDatabase, agents?: AgentManager) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if ((request.method === "POST" || request.method === "PATCH") &&
        !/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] ?? "")) {
        return send(response, 415, { error: "Content-Typeにapplication/jsonを指定してください。" });
      }
      if (agents && request.method === "GET" && url.pathname === "/api/agents/events") {
        response.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Connection": "keep-alive",
        });
        const unsubscribe = agents.subscribe((state) => response.write(`data: ${JSON.stringify(state)}\n\n`));
        response.on("close", unsubscribe);
        return;
      }
      if (agents && request.method === "POST" && url.pathname === "/api/agents/start") {
        return send(response, 202, agents.start());
      }
      if (agents && request.method === "POST" && url.pathname === "/api/agents/answer") {
        const body = await readJson(request);
        if (!isRecord(body) || typeof body.runId !== "string" || typeof body.questionId !== "string" || typeof body.answer !== "string") {
          return send(response, 400, { error: "実行ID、質問ID、回答を指定してください。" });
        }
        agents.answer(body.runId, body.questionId, body.answer);
        return send(response, 200, agents.snapshot());
      }
      if (request.method === "GET" && url.pathname === "/api/tasks") {
        return send(response, 200, { tasks: database.list() });
      }
      if (request.method === "POST" && url.pathname === "/api/tasks") {
        const body = await readJson(request);
        if (!isRecord(body) || typeof body.title !== "string" || !body.title.trim() ||
          body.title.trim().length > 120 || !(body.dueDate === null || (typeof body.dueDate === "string" && isDate(body.dueDate)))) {
          return send(response, 400, { error: "タスク名は1〜120文字、期限は有効な日付で入力してください。" });
        }
        return send(response, 201, { task: database.create({ title: body.title.trim(), dueDate: body.dueDate }) });
      }
      const taskMatch = /^\/api\/tasks\/([1-9]\d*)$/.exec(url.pathname);
      if (request.method === "PATCH" && taskMatch) {
        const body = await readJson(request);
        if (!isRecord(body) || typeof body.completed !== "boolean") {
          return send(response, 400, { error: "完了状態は真偽値で指定してください。" });
        }
        const task = database.setCompleted(Number(taskMatch[1]), body.completed);
        return task ? send(response, 200, { task }) : send(response, 404, { error: "タスクが見つかりません。" });
      }
      if (request.method === "POST" && url.pathname === "/api/demo/reset") {
        return send(response, 200, { tasks: database.reset() });
      }
      return send(response, 404, { error: "指定されたAPIが見つかりません。" });
    } catch (error) {
      if (error instanceof AgentConflict) return send(response, 409, { error: error.message });
      if (error instanceof Error && (error.message === "JSONの形式が正しくありません。" || error.message === "リクエストが大きすぎます。")) {
        return send(response, 400, { error: error.message });
      }
      console.error("API error:", error);
      return send(response, 500, { error: "サーバーエラーが発生しました。" });
    }
  });
}
