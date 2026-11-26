import { randomUUID } from "node:crypto";
import { CopilotClient, type SessionConfig, type SessionEvent } from "@github/copilot-sdk";
import { assignment, specialists } from "./definitions.js";
import { Journal } from "./journal.js";
import { projectReadOnly } from "./permissions.js";

type InputHandler = NonNullable<SessionConfig["onUserInputRequest"]>;
type UserInputRequest = Parameters<InputHandler>[0];
export type UserInputResponse = Awaited<ReturnType<InputHandler>>;

export interface CoordinatorOptions {
  source: "terminal" | "browser";
  onEvent: (event: SessionEvent) => void;
  ask: (request: UserInputRequest & { requestId: string }) => Promise<UserInputResponse>;
  onJournal?: (path: string) => void;
  signal?: AbortSignal;
}

export async function runInvestigation(options: CoordinatorOptions): Promise<void> {
  const journal = new Journal();
  options.onJournal?.(journal.path);
  const client = new CopilotClient();
  const startedAgents = new Set<string>();
  const completedAgents = new Set<string>();
  const failedAgents = new Set<string>();
  let answeredQuestions = 0;
  let inputFailure: unknown;
  let sessionFailure: string | null = null;

  try {
    const session = await client.createSession({
      model: "auto",
      workingDirectory: process.cwd(),
      streaming: true,
      customAgents: specialists,
      availableTools: ["task", "read_agent", "sql", "view", "glob", "grep", "ask_user"],
      onPermissionRequest: projectReadOnly(process.cwd()),
      onUserInputRequest: async (request) => {
        const requestId = request.requestId ?? randomUUID();
        journal.recordInput("question", requestId, request.question, request.choices, options.source);
        try {
          const response = await options.ask({ ...request, requestId });
          journal.recordInput("answer", requestId, response.answer, undefined, options.source);
          answeredQuestions++;
          return response;
        } catch (error) {
          inputFailure = error;
          throw error;
        }
      },
    });

    session.on((event) => {
      journal.recordEvent(event);
      if (event.type === "subagent.started") startedAgents.add(event.data.agentName);
      if (event.type === "subagent.completed") completedAgents.add(event.data.agentName);
      if (event.type === "subagent.failed") failedAgents.add(event.data.agentName);
      if (event.type === "session.error") sessionFailure = event.data.message;
      options.onEvent(event);
    });

    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout>;
    let abort = () => {};
    const idle = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("調査が時間内に完了しませんでした。")), 15 * 60 * 1000);
      unsubscribe = session.on("session.idle", () => resolve());
      abort = () => reject(new Error("調査が中断されました。"));
      if (options.signal?.aborted) abort();
      else options.signal?.addEventListener("abort", abort, { once: true });
    });
    try {
      const started = await session.rpc.fleet.start({ prompt: assignment });
      if (!started.started) throw new Error("Fleet モードを開始できませんでした。");
      await idle;
      if (sessionFailure) throw new Error(`セッションエラー: ${sessionFailure}`);
      const missing = specialists.filter((agent) => !startedAgents.has(agent.name));
      if (missing.length) throw new Error(`起動を確認できなかった担当: ${missing.map((agent) => agent.displayName).join("、")}`);
      const incomplete = specialists.filter((agent) => failedAgents.has(agent.name) || !completedAgents.has(agent.name));
      if (incomplete.length) throw new Error(`完了を確認できなかった担当: ${incomplete.map((agent) => agent.displayName).join("、")}`);
      if (inputFailure) throw new Error("質問への回答を受け付けられませんでした。", { cause: inputFailure });
      if (answeredQuestions === 0) throw new Error("人への質問と回答を確認できませんでした。活動記録を確認してください。");
    } finally {
      clearTimeout(timer!);
      unsubscribe();
      options.signal?.removeEventListener("abort", abort);
    }
  } finally {
    const errors = await client.stop();
    for (const error of errors) console.error("SDK停止エラー:", error);
  }
}
