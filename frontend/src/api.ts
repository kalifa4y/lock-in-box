export type CourseStatus = "created" | "processing" | "ready" | "partial" | "failed";
export type PartStatus = "pending" | "processing" | "ready" | "failed";
export type LessonKind = "lesson" | "remediation";
export type RoleKey = "structuring" | "synthesis" | "tutor" | "vision";
export type SimplifyMode = "simple" | "detailed" | "example";

export interface Course {
  id: string;
  kind: "youtube" | "pdf";
  title: string;
  source_url?: string | null;
  source_file?: string | null;
  language: string;
  target_days?: number | null;
  daily_minutes?: number | null;
  status: CourseStatus;
  outline?: string | null;
  total_minutes: number;
  error?: string | null;
  created_at: string;
  lessons_total: number;
  lessons_done: number;
  parts_total: number;
  parts_ready: number;
}

export interface Part {
  id: string;
  course_id: string;
  idx: number;
  title: string;
  start_sec: number;
  end_sec: number;
  status: PartStatus;
  error?: string | null;
}

export interface LessonStep {
  instruction: string;
  expected?: string;
}

export interface QuizItem {
  question: string;
  choices: string[];
  answer_index: number;
  explanation?: string;
}

export interface GlossaryItem {
  term: string;
  meaning: string;
}

export interface MediaFrame {
  path?: string;
  name: string;
  at_sec: number;
  url: string;
  page?: number;
  description?: string;
  description_source?: string;
}

export interface MediaClip {
  path?: string;
  name: string;
  at_sec: number;
  url: string;
}

export interface Lesson {
  id: string;
  course_id: string;
  part_id?: string | null;
  part_idx?: number | null;
  idx: number;
  kind: LessonKind;
  title: string;
  objective?: string | null;
  content?: string | null;
  steps: LessonStep[];
  quiz: QuizItem[];
  glossary: GlossaryItem[];
  frames: MediaFrame[];
  clips: MediaClip[];
  source_refs: string[];
  minutes: number;
  created_at: string;
  done_steps: number[];
  completed_at?: string | null;
  quiz_attempts: number;
  best_score: number;
  day_number?: number | null;
}

export interface JobLog {
  id?: number;
  course_id?: string | null;
  part_id?: string | null;
  level: "info" | "warn" | "error";
  message: string;
  created_at: string;
}

export interface CourseDetail extends Course {
  parts: Part[];
  lessons: Lesson[];
  plan_days: Record<string, number>;
  logs: JobLog[];
}

export interface TodayPayload {
  day_number: number | null;
  days_needed: number;
  daily_budget: number;
  total_minutes: number;
  lessons: Lesson[];
}

export interface PlanPayload {
  days: Record<string, number>;
  daily_budget: number;
  days_needed: number;
  total_minutes: number;
  days_detail: Record<string, Array<{ id: string; title: string }>>;
}

export interface YoutubePreview {
  title?: string | null;
  uploader?: string | null;
  duration?: number | null;
  parts: Array<{ idx: number; title: string; start: number; end: number }>;
  captions?: { language: string; automatic: boolean } | null;
}

export interface ChatTurn {
  role: "user" | "tutor";
  text: string;
}

export interface QuizAttemptResult {
  attempts: number;
  best_score: number;
  needs_remediation: boolean;
}

export interface ProviderEndpoint {
  id: string;
  name: string;
  base_url: string;
  api_key: string;
  api_key_env?: string;
  api_key_hint?: string;
  model: string;
}

export interface ProviderConfig {
  endpoints: ProviderEndpoint[];
  roles: Record<RoleKey, string>;
}

export interface ProviderStatus {
  id: string;
  ok: boolean;
  latency_ms: number;
  models: string[];
  message?: string;
}

export interface WhisperDownloadState {
  state: "idle" | "downloading" | "ready" | "failed";
  model: string | null;
  message: string | null;
}

export interface ModelsStatus {
  providers: ProviderStatus[];
  transcription: {
    ready: boolean;
    tools_ok: boolean;
    model_cached: boolean;
    configured_model: string;
    crisper: { available: boolean; model?: string; size_gb?: number };
    faster_local: Array<{ repo: string; size_gb: number }>;
  };
  whisper_download: WhisperDownloadState;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  latency_ms: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    headers: init?.body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    ...init,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const detail = (data as { detail?: unknown })?.detail ?? `Erreur ${resp.status}`;
    throw new Error(typeof detail === "string" ? detail : "Erreur inconnue");
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  listCourses: () => request<Course[]>("/api/courses"),
  previewYoutube: (url: string) => post<YoutubePreview>("/api/preview/youtube", { url }),
  createYoutube: (body: { url: string; target_days: number | null; language: string; auto_process: boolean }) =>
    post<Course>("/api/courses/youtube", body),
  createPdf: (file: File, targetDays?: number, language = "fr") => {
    const fd = new FormData();
    fd.append("file", file);
    if (targetDays) fd.append("target_days", String(targetDays));
    fd.append("language", language);
    return request<Course>("/api/courses/pdf", { method: "POST", body: fd });
  },
  getCourse: (id: string) => request<CourseDetail>(`/api/courses/${id}`),
  deleteCourse: (id: string) => request<{ ok: boolean }>(`/api/courses/${id}`, { method: "DELETE" }),
  processCourse: (id: string) => post<{ ok: boolean; restarted: boolean }>(`/api/courses/${id}/process`),
  cancelCourse: (id: string) => post<{ ok: boolean; cancelled: boolean }>(`/api/courses/${id}/cancel`),
  getToday: (id: string) => request<TodayPayload>(`/api/courses/${id}/today`),
  updatePlan: (id: string, body: { target_days: number | null; daily_minutes: number | null }) =>
    request<PlanPayload>(`/api/courses/${id}/plan`, { method: "PUT", body: JSON.stringify(body) }),
  getLesson: (id: string) => request<Lesson>(`/api/lessons/${id}`),
  updateStep: (id: string, index: number, done: boolean) => post<Lesson>(`/api/lessons/${id}/steps/${index}`, { done }),
  completeLesson: (id: string) => post<Lesson>(`/api/lessons/${id}/complete`),
  quizAttempt: (id: string, score_percent: number) => post<QuizAttemptResult>(`/api/lessons/${id}/quiz`, { score_percent }),
  chat: (id: string, message: string, history: ChatTurn[]) =>
    post<{ answer: string }>(`/api/lessons/${id}/chat`, { message, history }),
  simplify: (id: string, mode: SimplifyMode) =>
    post<{ text: string; mode: SimplifyMode }>(`/api/lessons/${id}/simplify`, { mode }),
  remediate: (id: string) => post<Lesson>(`/api/lessons/${id}/remediate`),
  remediateText: (id: string, title: string, content: string) =>
    post<Lesson>(`/api/lessons/${id}/remediate-text`, { title, content }),
  recordPomodoro: (body: { course_id?: string; lesson_id?: string; minutes: number; completed: boolean }) =>
    post<{ ok: boolean; id: string }>("/api/pomodoros", body),
  getProviders: () => request<ProviderConfig>("/api/settings/providers"),
  putProviders: (body: ProviderConfig) =>
    request<ProviderConfig>("/api/settings/providers", { method: "PUT", body: JSON.stringify(body) }),
  testProvider: (endpoint_id: string) => post<ProviderTestResult>("/api/settings/providers/test", { endpoint_id }),
  modelsStatus: () => request<ModelsStatus>("/api/models/status"),
  whisperDownload: (model: string) => post<WhisperDownloadState>("/api/models/whisper/download", { model }),
  whisperDownloadStatus: () => request<WhisperDownloadState>("/api/models/whisper/download/status"),
};

export function isValidYoutubeUrl(input: string): boolean {
  try {
    const parsed = new URL(input.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"].includes(host)
    );
  } catch {
    return false;
  }
}

export function fmtDuration(sec?: number | null): string {
  if (!sec) return "—";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  if (m > 0) return `${m}:${String(ss).padStart(2, "0")}`;
  return `${ss} s`;
}

export function fmtTimestamp(sec?: number | null): string {
  if (sec === null || sec === undefined) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}
