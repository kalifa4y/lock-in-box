export type AnyDict = Record<string, any>;

async function request<T = any>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    headers: init?.body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    ...init,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const detail = (data as AnyDict)?.detail ?? `Erreur ${resp.status}`;
    throw new Error(typeof detail === "string" ? detail : "Erreur inconnue");
  }
  return data as T;
}

const post = (path: string, body?: unknown) =>
  request(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  health: () => request("/api/health"),
  listCourses: () => request<any[]>("/api/courses"),
  previewYoutube: (url: string) => post("/api/preview/youtube", { url }),
  createYoutube: (body: AnyDict) => post("/api/courses/youtube", body),
  createPdf: (file: File, targetDays?: number, language = "fr") => {
    const fd = new FormData();
    fd.append("file", file);
    if (targetDays) fd.append("target_days", String(targetDays));
    fd.append("language", language);
    return request("/api/courses/pdf", { method: "POST", body: fd });
  },
  getCourse: (id: string) => request<any>(`/api/courses/${id}`),
  deleteCourse: (id: string) => request(`/api/courses/${id}`, { method: "DELETE" }),
  processCourse: (id: string) => post(`/api/courses/${id}/process`),
  getToday: (id: string) => request<any>(`/api/courses/${id}/today`),
  updatePlan: (id: string, body: AnyDict) => request(`/api/courses/${id}/plan`, { method: "PUT", body: JSON.stringify(body) }),
  getLesson: (id: string) => request<any>(`/api/lessons/${id}`),
  updateStep: (id: string, index: number, done: boolean) => post(`/api/lessons/${id}/steps/${index}`, { done }),
  completeLesson: (id: string) => post(`/api/lessons/${id}/complete`),
  quizAttempt: (id: string, score_percent: number) => post(`/api/lessons/${id}/quiz`, { score_percent }),
  chat: (id: string, message: string) => post(`/api/lessons/${id}/chat`, { message }),
  simplify: (id: string, mode: string) => post(`/api/lessons/${id}/simplify`, { mode }),
  remediate: (id: string) => post(`/api/lessons/${id}/remediate`),
  remediateText: (id: string, title: string, content: string) => post(`/api/lessons/${id}/remediate-text`, { title, content }),
  recordPomodoro: (body: AnyDict) => post(`/api/pomodoros`, body),
  getProviders: () => request<any>("/api/settings/providers"),
  putProviders: (body: AnyDict) => request("/api/settings/providers", { method: "PUT", body: JSON.stringify(body) }),
  testProvider: (endpoint_id: string) => post("/api/settings/providers/test", { endpoint_id }),
  modelsStatus: () => request<any>("/api/models/status"),
  whisperDownload: (model: string) => post("/api/models/whisper/download", { model }),
  whisperDownloadStatus: () => request<any>("/api/models/whisper/download/status"),
};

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
