import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { SessionEvent } from "@github/copilot-sdk";

export class Journal {
  readonly path: string;

  constructor(directory = join("data", "agent-runs")) {
    mkdirSync(directory, { recursive: true });
    this.path = join(directory, `${new Date().toISOString().replaceAll(":", "-")}-${randomUUID()}.jsonl`);
    writeFileSync(this.path, "", { flag: "wx" });
  }

  recordEvent(event: SessionEvent): void {
    if (event.type === "subagent.started" || event.type === "subagent.completed" ||
        event.type === "subagent.failed" || event.type === "assistant.message" ||
        event.type === "tool.execution_start" || event.type === "tool.execution_complete" ||
        event.type === "session.error") {
      this.write({ source: "sdk", id: event.id, parentId: event.parentId, timestamp: event.timestamp, type: event.type, agentId: event.agentId, data: event.data });
    }
  }

  recordInput(kind: "question" | "answer", requestId: string, content: string, choices?: string[], source: "terminal" | "browser" = "terminal"): void {
    this.write({ source, id: randomUUID(), timestamp: new Date().toISOString(), type: `user.${kind}`, requestId, content, choices });
  }

  private write(record: object): void {
    appendFileSync(this.path, `${JSON.stringify(record)}\n`, "utf8");
  }
}
