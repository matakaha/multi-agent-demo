import { DatabaseSync } from "node:sqlite";
import type { CreateTask, Task } from "../shared/task.js";

type TaskRow = { id: number; title: string; due_date: string | null; completed: number };

function toTask(row: TaskRow): Task {
  return { id: row.id, title: row.title, dueDate: row.due_date, completed: row.completed === 1 };
}

function dateOffset(now: Date, days: number): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export class TaskDatabase {
  private readonly db: DatabaseSync;

  constructor(path: string, now = new Date()) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        due_date TEXT,
        completed INTEGER NOT NULL DEFAULT 0 CHECK(completed IN (0, 1))
      );
      CREATE TABLE IF NOT EXISTS app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    if (!this.db.prepare("SELECT value FROM app_metadata WHERE key = ?").get("initialized")) {
      this.reset(now);
    }
  }

  list(): Task[] {
    return (this.db.prepare("SELECT * FROM tasks ORDER BY id").all() as TaskRow[]).map(toTask);
  }

  create(input: CreateTask): Task {
    const result = this.db.prepare("INSERT INTO tasks (title, due_date) VALUES (?, ?)").run(input.title, input.dueDate);
    return this.get(Number(result.lastInsertRowid))!;
  }

  get(id: number): Task | undefined {
    const row = this.db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as TaskRow | undefined;
    return row && toTask(row);
  }

  setCompleted(id: number, completed: boolean): Task | undefined {
    this.db.prepare("UPDATE tasks SET completed = ? WHERE id = ?").run(Number(completed), id);
    return this.get(id);
  }

  reset(now = new Date()): Task[] {
    const samples = [
      { title: "企画書のレビューを依頼する", dueDate: dateOffset(now, -3), completed: false },
      { title: "チームミーティングの準備", dueDate: dateOffset(now, 0), completed: false },
      { title: "プロジェクトの進捗をまとめる", dueDate: dateOffset(now, 3), completed: false },
      { title: "アイデアを整理する", dueDate: null, completed: false },
      { title: "キックオフの議事録を共有", dueDate: dateOffset(now, -1), completed: true },
    ];
    this.db.exec("BEGIN");
    try {
      this.db.exec("DELETE FROM tasks");
      const insert = this.db.prepare("INSERT INTO tasks (title, due_date, completed) VALUES (?, ?, ?)");
      for (const task of samples) insert.run(task.title, task.dueDate, Number(task.completed));
      this.db.prepare("INSERT OR REPLACE INTO app_metadata (key, value) VALUES (?, ?)").run("initialized", "1");
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return this.list();
  }

  close(): void {
    this.db.close();
  }
}
