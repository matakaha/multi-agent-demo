import { randomUUID } from "node:crypto";
import type { SessionEvent } from "@github/copilot-sdk";
import { runInvestigation, type CoordinatorOptions, type UserInputResponse } from "../agents/coordinator.js";
import { specialists } from "../agents/definitions.js";
import type { AgentActivity, AgentRun } from "../shared/agent.js";

export class AgentConflict extends Error {}

type Runner = (options: CoordinatorOptions) => Promise<void>;
type Listener = (state: AgentRun) => void;

function initialState(id: string | null = null): AgentRun {
  return {
    id,
    status: id ? "running" : "idle",
    agents: specialists.map((agent) => ({ id: agent.name, name: agent.displayName ?? agent.name, status: "waiting" })),
    activities: [],
    question: null,
    error: null,
  };
}

export class AgentManager {
  private state = initialState();
  private listeners = new Set<Listener>();
  private agentIds = new Map<string, string>();
  private reads = new Map<string, string>();
  private pending: { id: string; resolve: (response: UserInputResponse) => void; reject: (error: Error) => void } | null = null;
  private abort: AbortController | null = null;
  private closed = false;

  constructor(private readonly runner: Runner = runInvestigation) {}

  snapshot(): AgentRun {
    return structuredClone(this.state);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  start(): AgentRun {
    if (this.closed) throw new AgentConflict("サーバーは停止中です。");
    if (this.state.status === "running" || this.state.status === "waiting") throw new AgentConflict("調査は既に実行中です。");
    this.state = initialState(randomUUID());
    const runId = this.state.id;
    this.agentIds.clear();
    this.reads.clear();
    const abort = new AbortController();
    this.abort = abort;
    this.publish();
    void Promise.resolve().then(() => this.runner({
      source: "browser",
      signal: abort.signal,
      onEvent: (event) => {
        if (this.state.id === runId && (this.state.status === "running" || this.state.status === "waiting")) this.onEvent(event);
      },
      ask: (request) => new Promise((resolve, reject) => {
        if (this.closed || abort.signal.aborted || this.state.id !== runId) {
          reject(new Error("調査が中断されました。"));
          return;
        }
        if (this.pending) {
          reject(new Error("別の質問への回答を待っています。"));
          return;
        }
        this.pending = { id: request.requestId, resolve, reject };
        this.state.question = { id: request.requestId, text: request.question, choices: request.choices ?? [], allowFreeform: request.allowFreeform !== false };
        this.state.status = "waiting";
        this.addActivity("question", "進行役", request.question);
      }),
    })).then(() => {
      this.state.status = "completed";
      this.state.question = null;
      this.publish();
    }).catch((error: unknown) => {
      console.error("Agent run failed:", error);
      this.state.status = "failed";
      this.state.error = error instanceof Error ? error.message : "エージェントの実行に失敗しました。";
      this.state.question = null;
      this.pending?.reject(new Error(this.state.error));
      this.pending = null;
      this.publish();
    }).finally(() => {
      if (this.abort === abort) this.abort = null;
    });
    return this.snapshot();
  }

  answer(runId: string, questionId: string, answer: string): void {
    const question = this.state.question;
    if (this.state.id !== runId || this.state.status !== "waiting" || !question || !this.pending || this.pending.id !== questionId) {
      throw new AgentConflict("質問が変更されたか、すでに回答されています。");
    }
    const value = answer.trim();
    if (!value || value.length > 4000) throw new AgentConflict("回答は1〜4000文字で入力してください。");
    const isChoice = question.choices.includes(value);
    if (!question.allowFreeform && !isChoice) throw new AgentConflict("表示された選択肢から回答してください。");
    const pending = this.pending;
    this.pending = null;
    this.state.question = null;
    this.state.status = "running";
    this.addActivity("answer", "あなた", value);
    pending.resolve({ answer: value, wasFreeform: !isChoice });
  }

  close(): void {
    this.closed = true;
    this.abort?.abort();
    this.pending?.reject(new Error("サーバーが停止しました。"));
    this.pending = null;
    this.listeners.clear();
  }

  private onEvent(event: SessionEvent): void {
    if (event.type === "subagent.started" || event.type === "subagent.completed" || event.type === "subagent.failed") {
      const agent = this.state.agents.find((item) => item.id === event.data.agentName);
      const actor = agent?.name ?? event.data.agentDisplayName;
      if (event.type === "subagent.started") {
        if (event.agentId) this.agentIds.set(event.agentId, actor);
        this.agentIds.set(event.data.toolCallId, actor);
        if (agent) agent.status = "running";
        this.addActivity("start", actor, "調査を開始しました。", event.id, event.timestamp);
      } else if (event.type === "subagent.completed") {
        if (agent) agent.status = "completed";
        this.addActivity("finish", actor, "調査の実行が終了しました。", event.id, event.timestamp);
      } else {
        if (agent) agent.status = "failed";
        this.addActivity("failure", actor, event.data.error, event.id, event.timestamp);
      }
    } else if (event.type === "tool.execution_start" && !event.agentId && event.data.toolName === "read_agent") {
      const args = event.data.arguments;
      if (typeof args === "object" && args !== null && !Array.isArray(args) && typeof args.agent_id === "string") {
        this.reads.set(event.data.toolCallId, args.agent_id);
      }
    } else if (event.type === "tool.execution_complete" && !event.agentId) {
      const agentId = this.reads.get(event.data.toolCallId);
      this.reads.delete(event.data.toolCallId);
      const actor = agentId ? this.agentIds.get(agentId) : undefined;
      if (actor && event.data.success && event.data.causalDependencies?.length) {
        this.addActivity("handoff", `${actor} → 進行役`, "担当のメッセージを進行役が受け取りました。", event.id, event.timestamp);
      }
    } else if (event.type === "assistant.message" && event.data.content?.trim()) {
      const actor = event.agentId ? this.agentIds.get(event.agentId) ?? "担当エージェント" : "進行役";
      this.addActivity("message", actor, event.data.content, event.id, event.timestamp);
    } else if (event.type === "session.error") {
      this.addActivity("failure", "進行役", event.data.message, event.id, event.timestamp);
    }
  }

  private addActivity(kind: AgentActivity["kind"], actor: string, text: string, id: string = randomUUID(), timestamp = new Date().toISOString()): void {
    this.state.activities.push({ id, timestamp, kind, actor, text });
    if (this.state.activities.length > 200) this.state.activities.shift();
    this.publish();
  }

  private publish(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
