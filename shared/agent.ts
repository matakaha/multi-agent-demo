export type RunStatus = "idle" | "running" | "waiting" | "completed" | "failed";
export type SpecialistStatus = "waiting" | "running" | "completed" | "failed";

export interface SpecialistState {
  id: string;
  name: string;
  status: SpecialistStatus;
}

export interface AgentActivity {
  id: string;
  timestamp: string;
  kind: "start" | "finish" | "failure" | "handoff" | "message" | "question" | "answer";
  actor: string;
  text: string;
}

export interface AgentQuestion {
  id: string;
  text: string;
  choices: string[];
  allowFreeform: boolean;
}

export interface AgentRun {
  id: string | null;
  status: RunStatus;
  agents: SpecialistState[];
  activities: AgentActivity[];
  question: AgentQuestion | null;
  error: string | null;
}
