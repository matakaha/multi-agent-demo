import { useEffect, useState, type FormEvent } from "react";
import type { Task } from "../shared/task";
import * as api from "./api";

function formatDate(value: string | null): string {
  if (!value) return "期限なし";
  const [year, month, day] = value.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "操作に失敗しました。";
}

export function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.listTasks().then((items) => {
      if (active) setTasks(items);
    }).catch((reason: unknown) => {
      if (active) setError(`タスクを取得できませんでした。${errorMessage(reason)}`);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function addTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const task = await api.createTask({ title: title.trim(), dueDate: dueDate || null });
      setTasks((current) => [...current, task]);
      setTitle("");
      setDueDate("");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function toggleTask(task: Task) {
    setBusy(true);
    setError("");
    try {
      const updated = await api.setCompleted(task.id, !task.completed);
      setTasks((current) => current.map((item) => item.id === updated.id ? updated : item));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!window.confirm("追加・変更したタスクを消去し、デモ用の初期データに戻します。よろしいですか？")) return;
    setBusy(true);
    setError("");
    try {
      setTasks(await api.resetTasks());
      setTitle("");
      setDueDate("");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  const completed = tasks.filter((task) => task.completed).length;
  const count = String(tasks.length).padStart(2, "0");

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark">✓</span><span>taskboard<span className="brand-dot">.</span></span></div>
        <div className="topbar-right"><a className="mission-link" href="/mission">エージェントの活動を見る →</a><span className="workspace-dot" /> MY WORKSPACE <span className="avatar">T</span></div>
      </header>

      <main className="layout">
        <section className="intro">
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR PERSONAL WORKSPACE</div>
          <h1>今日も、ひとつずつ。</h1>
          <p>やることを整理して、気持ちよく進めましょう。</p>
        </section>

        <div className="dashboard">
          <section className="task-panel" aria-labelledby="task-heading">
            <div className="panel-heading">
              <div><div className="section-label">YOUR TASKS</div><h2 id="task-heading">タスク一覧 <span>{count}</span></h2></div>
              <span className="panel-badge">すべてのタスク</span>
            </div>
            <div className="list-heading"><span>タスク</span><span>期限</span></div>
            {loading ? <p className="empty">タスクを読み込み中です...</p> :
              tasks.length === 0 ? <p className="empty">タスクがありません。右側から追加できます。</p> :
              <ul className="task-list">
                {tasks.map((task) => (
                  <li className="task-row" key={task.id}>
                    <label className="task-name">
                      <input type="checkbox" checked={task.completed} disabled={busy} onChange={() => void toggleTask(task)} />
                      <span className={task.completed ? "completed" : ""}>{task.title}</span>
                    </label>
                    <span className="due-date"><span aria-hidden="true">◷</span> {formatDate(task.dueDate)}</span>
                  </li>
                ))}
              </ul>}
            <div className="panel-footer"><span>小さな一歩を積み重ねよう <span aria-hidden="true">✦</span></span><span>{completed} / {tasks.length} 完了</span></div>
          </section>

          <aside className="sidebar">
            <section className="add-panel">
              <div className="section-label">MAKE A PLAN</div>
              <h2>タスクを追加</h2>
              <p>頭の中の「やること」を、<br />ここに書き出しましょう。</p>
              <form onSubmit={addTask}>
                <label htmlFor="title">タスク名 <span>必須</span></label>
                <input id="title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="例：資料を確認する" maxLength={120} required disabled={busy || loading} />
                <label htmlFor="dueDate">期限 <span className="optional">任意</span></label>
                <input id="dueDate" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} disabled={busy || loading} />
                <button className="add-button" type="submit" disabled={busy || loading || !title.trim()}><span>＋</span> タスクを追加</button>
              </form>
            </section>
            <section className="summary-panel">
              <div className="section-label">YOUR PROGRESS</div>
              <div className="summary-heading"><h2>いまの進捗</h2><span>✳</span></div>
              <div className="summary-stats">
                <div><strong>{String(tasks.length - completed).padStart(2, "0")}</strong><span>未完了</span></div>
                <div><strong>{String(completed).padStart(2, "0")}</strong><span>完了</span></div>
              </div>
              <div className="progress" role="progressbar" aria-label="タスクの完了状況" aria-valuemin={0} aria-valuemax={Math.max(1, tasks.length)} aria-valuenow={completed}><div style={{ width: tasks.length ? `${completed / tasks.length * 100}%` : "0%" }} /></div>
              <p>自分のペースで進めましょう。</p>
            </section>
          </aside>
        </div>
        {error && <div role="alert" className="error">{error}</div>}
        <footer><span>MADE FOR A LITTLE MORE CLARITY.</span><button className="reset-button" type="button" onClick={() => void reset()} disabled={busy || loading}>↺ デモデータを初期化</button></footer>
      </main>
    </div>
  );
}
