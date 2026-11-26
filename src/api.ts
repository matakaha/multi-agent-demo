import type { CreateTask, Task } from "../shared/task";

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error : "リクエストに失敗しました。";
    throw new Error(message);
  }
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function listTasks(): Promise<Task[]> {
  return (await request<{ tasks: Task[] }>("/api/tasks")).tasks;
}

export async function createTask(task: CreateTask): Promise<Task> {
  return (await request<{ task: Task }>("/api/tasks", json("POST", task))).task;
}

export async function setCompleted(id: number, completed: boolean): Promise<Task> {
  return (await request<{ task: Task }>(`/api/tasks/${id}`, json("PATCH", { completed }))).task;
}

export async function resetTasks(): Promise<Task[]> {
  return (await request<{ tasks: Task[] }>("/api/demo/reset", json("POST", {}))).tasks;
}
