export interface Task {
  id: number;
  title: string;
  dueDate: string | null;
  completed: boolean;
}

export interface CreateTask {
  title: string;
  dueDate: string | null;
}
