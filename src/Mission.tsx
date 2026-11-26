import { useEffect, useState, type FormEvent } from "react";
import type { AgentActivity, AgentRun, SpecialistStatus } from "../shared/agent";

const descriptions: Record<string, { number: string; caption: string; color: string }> = {
  "impact-investigator": { number: "01", caption: "画面・データ・API", color: "coral" },
  "ui-spec-designer": { number: "02", caption: "操作・画面・選択肢", color: "blue" },
  "test-analyst": { number: "03", caption: "境界値・検証観点", color: "mint" },
};

const agentStatus: Record<SpecialistStatus, string> = {
  waiting: "待機中",
  running: "調査中",
  completed: "実行終了",
  failed: "実行失敗",
};

const runStatus: Record<AgentRun["status"], string> = {
  idle: "開始前",
  running: "調査中",
  waiting: "あなたの回答待ち",
  completed: "調査終了",
  failed: "エラー",
};

async function post(path: string, value: object): Promise<void> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value),
  });
  if (!response.ok) {
    const body: unknown = await response.json();
    throw new Error(typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : "操作に失敗しました。");
  }
}

function activityLabel(item: AgentActivity): string {
  switch (item.kind) {
    case "start": return "STARTED";
    case "finish": return "FINISHED";
    case "failure": return "ERROR";
    case "handoff": return "HANDOFF";
    case "question": return "QUESTION";
    case "answer": return "ANSWER";
    case "message": return "MESSAGE";
  }
}

function timestamp(value: string): string {
  return new Date(value).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function preview(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length > 100 ? `${text.slice(0, 100)}…` : text;
}

export function Mission() {
  const [run, setRun] = useState<AgentRun | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");

  useEffect(() => {
    const stream = new EventSource("/api/agents/events");
    stream.onopen = () => setConnected(true);
    stream.onmessage = (event) => {
      try {
        setRun(JSON.parse(event.data) as AgentRun);
        setConnected(true);
      } catch {
        setConnected(false);
        setError("活動データを読み取れませんでした。");
      }
    };
    stream.onerror = () => setConnected(false);
    return () => stream.close();
  }, []);

  useEffect(() => setAnswer(""), [run?.question?.id]);

  async function start() {
    setBusy(true);
    setError("");
    try {
      await post("/api/agents/start", {});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "調査を開始できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  async function submitAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!run?.id || !run.question || !answer.trim()) return;
    setBusy(true);
    setError("");
    try {
      await post("/api/agents/answer", { runId: run.id, questionId: run.question.id, answer: answer.trim() });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "回答を送信できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  const canStart = connected && !busy && run && (run.status === "idle" || run.status === "completed" || run.status === "failed");
  const agentsRunning = run?.agents.filter((agent) => agent.status === "running").length ?? 0;
  const agentsFinished = run?.agents.filter((agent) => agent.status === "completed").length ?? 0;

  return (
    <div className="mission">
      <header className="mission-topbar">
        <a className="mission-brand" href="/"><span>✓</span> taskboard <b>/</b> <strong>mission control</strong></a>
        <div className="mission-top-actions"><a href="/" target="_blank" rel="noreferrer">ToDo アプリを開く ↗</a><span className={connected ? "connection online" : "connection"}><i />{connected ? "LIVE CONNECTED" : "再接続中"}</span></div>
      </header>

      <main className="mission-content">
        <div className="mission-intro">
          <div>
            <div className="mission-kicker"><span /> MULTI-AGENT WORKSPACE <span className="kicker-divider">/</span> LIVE INVESTIGATION</div>
            <h1>チームの思考を、<br /><em>ひとつの画面に。</em></h1>
            <p>３つの視点から調査し、進行役があなたと一緒に方針を決めます。</p>
          </div>
          <button type="button" className="start-run" disabled={!canStart} onClick={() => void start()}>
            <span>▶</span> {run?.status === "completed" || run?.status === "failed" ? "もう一度調査する" : "調査を開始する"}
          </button>
        </div>

        <section className="mission-brief" aria-labelledby="brief-heading">
          <div className="brief-icon">✳</div>
          <div className="brief-copy"><div className="mission-label">THE MISSION <span> / 追加要件</span></div><h2 id="brief-heading">期限切れタスクを強調し、絞り込む</h2><p>調査・仕様検討・テスト観点を集め、実装前に必要な判断を確認します。</p></div>
          <div className={`run-state ${run?.status ?? "idle"}`}><i />{run ? runStatus[run.status] : "接続中"}</div>
        </section>

        {(error || run?.error || !connected) && <div className="mission-error" role="alert">{error || run?.error || "サーバーとの接続が切れました。再接続を待っています。"}</div>}

        <section className="team-section" aria-labelledby="team-heading">
          <div className="section-top"><div><div className="mission-label">YOUR AGENT TEAM</div><h2 id="team-heading">それぞれの視点から、同時に。</h2></div><div className="section-meta"><b>{String(agentsRunning).padStart(2, "0")}</b> 稼働中 <span>/</span> <b>{String(agentsFinished).padStart(2, "0")}</b> 実行終了</div></div>
          <div className="team-flow">
            <div className={`orchestrator ${run?.status === "running" || run?.status === "waiting" ? "active" : ""}`}>
              <span className="orchestrator-symbol">✦</span><div><span className="tiny-label">ORCHESTRATOR</span><strong>進行役</strong></div><span className="orchestrator-state">{run ? runStatus[run.status] : "接続中"}</span>
            </div>
            <div className="flow-lines" aria-hidden="true"><span /><span /><span /></div>
            <div className="agent-grid">
              {(run?.agents ?? []).map((agent) => {
                const meta = descriptions[agent.id];
                return <article className={`agent-card ${meta?.color ?? ""} ${agent.status}`} key={agent.id}>
                  <div className="agent-card-top"><span className="agent-symbol">{meta?.number}</span><span className={`agent-state ${agent.status}`}><i />{agentStatus[agent.status]}</span></div>
                  <div className="agent-role">SPECIALIST {meta?.number}</div>
                  <h3>{agent.name}</h3>
                  <p>{meta?.caption}</p>
                  <div className="agent-card-bottom"><span>実際の SDK イベント</span><span>↗</span></div>
                </article>;
              })}
            </div>
          </div>
          <p className="team-note">「実行終了」は担当の処理終了を示します。報告内容や成功の判断は、活動ログで確認できます。</p>
        </section>

        <div className="mission-lower">
          <section className="activity-panel" aria-labelledby="activity-heading">
            <div className="panel-title"><div><div className="mission-label">LIVE ACTIVITY</div><h2 id="activity-heading">活動タイムライン</h2></div><span className="live-tag"><i /> {connected ? "LIVE" : "OFFLINE"}</span></div>
            <p className="panel-caption">実際のセッションイベント、報告の受け渡し、質問・回答を表示しています。</p>
            {run?.activities.length ? <ol className="activity-list">
              {[...run.activities].reverse().map((item) => <li className={`activity-item ${item.kind}`} key={item.id}>
                <span className="activity-dot" aria-hidden="true" /><div className="activity-content"><div className="activity-meta"><strong>{item.actor}</strong><span>{activityLabel(item)}</span><time dateTime={item.timestamp}>{timestamp(item.timestamp)}</time></div>
                  {item.kind === "message" || item.kind === "question" ? <details><summary>{preview(item.text)}</summary><p>{item.text}</p></details> : <p>{item.text}</p>}
                </div>
              </li>)}
            </ol> : <div className="activity-empty"><span>⌁</span><strong>まだ活動はありません</strong><p>調査を開始すると、ここに実際の動きが表示されます。</p></div>}
            <div className="activity-footnote">表示は最新200件です。ページを再読み込みしても実行中の状態を再取得します。</div>
          </section>

          <aside className="decision-panel" aria-labelledby="decision-heading">
            <div className="panel-title"><div><div className="mission-label">HUMAN IN THE LOOP</div><h2 id="decision-heading">あなたの判断</h2></div><span className="decision-icon">✧</span></div>
            {run?.question ? <form className="question-form" onSubmit={(event) => void submitAnswer(event)}>
              <div className="question-tag"><i /> 回答を待っています</div>
              <p className="question-text">{run.question.text}</p>
              {run.question.choices.length > 0 && <fieldset><legend>選択肢</legend>{run.question.choices.map((choice) =>
                <label className="choice" key={choice}><input type="radio" name="answer" value={choice} checked={answer === choice} onChange={() => setAnswer(choice)} /><span>{choice}</span></label>
              )}</fieldset>}
              {run.question.allowFreeform && <label className="free-answer">自由に回答する<textarea value={run.question.choices.includes(answer) ? "" : answer} onChange={(event) => setAnswer(event.target.value)} maxLength={4000} placeholder="回答を入力してください" rows={3} /></label>}
              <button type="submit" className="answer-button" disabled={!connected || busy || !answer.trim()}>回答を送信する <span>→</span></button>
              <p className="decision-note">回答は進行役に渡され、活動記録に保存されます。</p>
            </form> : <div className="decision-empty"><div className="decision-empty-icon">◇</div><strong>{run?.status === "completed" ? "確認が完了しました" : "確認事項を待っています"}</strong><p>{run?.status === "completed" ? "進行役のまとめをタイムラインで確認できます。" : "３担当の報告を受けて、進行役から質問が届きます。"}</p></div>}
            <div className="decision-footer"><span>YOUR ROLE</span><p>エージェントの提案を確認し、<br />必要な判断を行います。</p></div>
          </aside>
        </div>
        <footer className="mission-footer"><span>POWERED BY GITHUB COPILOT SDK</span><span>実行には Copilot の認証と利用枠が必要です</span></footer>
      </main>
    </div>
  );
}
