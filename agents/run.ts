import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { runInvestigation } from "./coordinator.js";

async function main(): Promise<void> {
  const input = createInterface({ input: stdin, output: stdout });
  try {
    await runInvestigation({
      source: "terminal",
      onJournal: (path) => console.log(`活動記録: ${path}`),
      onEvent: (event) => {
        if (event.type === "subagent.started") console.log(`\n[開始] ${event.data.agentDisplayName}`);
        else if (event.type === "subagent.completed") console.log(`\n[完了] ${event.data.agentDisplayName}`);
        else if (event.type === "subagent.failed") console.error(`\n[失敗] ${event.data.agentDisplayName}: ${event.data.error}`);
        else if (event.type === "assistant.message" && !event.agentId && event.data.content) console.log(`\n【進行役】\n${event.data.content}`);
        else if (event.type === "session.error") console.error(`\n[エラー] ${event.data.message}`);
      },
      ask: async (request) => {
        console.log(`\n【進行役からの質問】\n${request.question}`);
        if (request.choices?.length) console.log(`選択肢: ${request.choices.join(" / ")}`);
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
          return { answer, wasFreeform: !isChoice };
        }
      },
    });
  } finally {
    input.close();
  }
}

main().catch((error: unknown) => {
  console.error("エージェントの実行に失敗しました:", error);
  process.exitCode = 1;
});
