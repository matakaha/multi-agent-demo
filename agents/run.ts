import { createInterface } from "node:readline/promises";
import { randomUUID } from "node:crypto";
import { stdin, stdout } from "node:process";
import { CopilotClient } from "@github/copilot-sdk";
import { assignment, specialists } from "./definitions.js";
import { Journal } from "./journal.js";
import { projectReadOnly } from "./permissions.js";

async function main(): Promise<void> {
  const journal = new Journal();
  const input = createInterface({ input: stdin, output: stdout });
  const client = new CopilotClient();
  const startedAgents = new Set<string>();
  const completedAgents = new Set<string>();
  const failedAgents = new Set<string>();
  let answeredQuestions = 0;
  let inputFailure: unknown;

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
        journal.recordInput("question", requestId, request.question, request.choices);
        console.log(`\n【進行役からの質問】\n${request.question}`);
        if (request.choices?.length) console.log(`選択肢: ${request.choices.join(" / ")}`);
        try {
          while (true) {
            const answer = (await input.question("回答: ")).trim();
            if (!answer) {
              console.log("回答を入力してください。");
              continue;
            }
            const isChoice = request.choices?.includes(answer) ?? false;
            if (request.allowFreeform === false && !isChoice) {
              console.log("表示された選択肢から回答してください。");
              continue;
            }
            journal.recordInput("answer", requestId, answer);
            answeredQuestions++;
            return { answer, wasFreeform: !isChoice };
          }
        } catch (error) {
          inputFailure = error;
          throw error;
        }
      },
    });

    console.log(`活動記録: ${journal.path}`);
    session.on((event) => {
      journal.recordEvent(event);
      if (event.type === "subagent.started") {
        startedAgents.add(event.data.agentName);
        console.log(`\n[開始] ${event.data.agentDisplayName}`);
      } else if (event.type === "subagent.completed") {
        completedAgents.add(event.data.agentName);
        console.log(`\n[完了] ${event.data.agentDisplayName}`);
      } else if (event.type === "subagent.failed") {
        failedAgents.add(event.data.agentName);
        console.error(`\n[失敗] ${event.data.agentDisplayName}: ${event.data.error}`);
      } else if (event.type === "assistant.message" && !event.agentId && event.data.content) {
        console.log(`\n【進行役】\n${event.data.content}`);
      } else if (event.type === "session.error") {
        console.error(`\n[エラー] ${event.data.message}`);
      }
    });

    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout>;
    const idle = new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error("調査が時間内に完了しませんでした。")), 15 * 60 * 1000);
      unsubscribe = session.on("session.idle", () => resolve());
    });
    try {
      const started = await session.rpc.fleet.start({ prompt: assignment });
      if (!started.started) throw new Error("Fleet モードを開始できませんでした。");
      await idle;
      const missing = specialists.filter((agent) => !startedAgents.has(agent.name));
      if (missing.length) throw new Error(`起動を確認できなかった担当: ${missing.map((agent) => agent.displayName).join("、")}`);
      const incomplete = specialists.filter((agent) => failedAgents.has(agent.name) || !completedAgents.has(agent.name));
      if (incomplete.length) throw new Error(`完了を確認できなかった担当: ${incomplete.map((agent) => agent.displayName).join("、")}`);
      if (inputFailure) throw new Error("質問への回答を受け付けられませんでした。", { cause: inputFailure });
      if (answeredQuestions === 0) throw new Error("人への質問と回答を確認できませんでした。活動記録を確認してください。");
    } finally {
      clearTimeout(timer!);
      unsubscribe();
    }
  } finally {
    input.close();
    const errors = await client.stop();
    for (const error of errors) console.error("SDK停止エラー:", error);
  }
}

main().catch((error: unknown) => {
  console.error("エージェントの実行に失敗しました:", error);
  process.exitCode = 1;
});
