import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "./api";

/** Lock-in Box mascot: an original little cardboard box with a padlock. */
export function Mascot({ size = 96, mood = "happy", className = "" }: { size?: number; mood?: "happy" | "focus"; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none" className={className} role="img" aria-label="Mascotte Lock-in Box">
      <path d="M22 72 L10 82" stroke="#20242e" strokeWidth="6" strokeLinecap="round" />
      <path d="M98 72 L110 60" stroke="#20242e" strokeWidth="6" strokeLinecap="round" />
      {mood === "focus" && <path d="M104 48 l8 -8 M112 40 l-2 8 M112 40 l-8 -2" stroke="#ffb020" strokeWidth="4" strokeLinecap="round" />}
      <rect x="24" y="38" width="72" height="66" rx="10" fill="#e8b06f" stroke="#20242e" strokeWidth="4" />
      <path d="M24 58 H96" stroke="#20242e" strokeWidth="4" />
      <path d="M60 38 V58" stroke="#20242e" strokeWidth="4" />
      <path d="M24 48 L60 38 L96 48" stroke="#c98a4b" strokeWidth="5" strokeLinecap="round" />
      <path d="M50 84 v-8 a10 10 0 0 1 20 0 v8" stroke="#20242e" strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="45" y="82" width="30" height="22" rx="5" fill="#ffb020" stroke="#20242e" strokeWidth="4" />
      <circle cx="60" cy="91" r="3.2" fill="#20242e" />
      <rect x="58.4" y="91" width="3.2" height="6" rx="1.6" fill="#20242e" />
      {mood === "focus" ? (
        <>
          <path d="M40 70 l10 4 M80 70 l-10 4" stroke="#20242e" strokeWidth="4" strokeLinecap="round" />
          <circle cx="46" cy="76" r="3.4" fill="#20242e" />
          <circle cx="74" cy="76" r="3.4" fill="#20242e" />
        </>
      ) : (
        <>
          <circle cx="46" cy="72" r="4" fill="#20242e" />
          <circle cx="74" cy="72" r="4" fill="#20242e" />
          <path d="M52 82 q8 7 16 0" stroke="#20242e" strokeWidth="4" strokeLinecap="round" fill="none" />
          <ellipse cx="34" cy="80" rx="5" ry="3.4" fill="#ff9d9d" opacity="0.85" />
          <ellipse cx="86" cy="80" rx="5" ry="3.4" fill="#ff9d9d" opacity="0.85" />
        </>
      )}
    </svg>
  );
}

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    play: <path d="M7 4.5v15l13-7.5-13-7.5z" fill="currentColor" stroke="none" />,
    check: <path d="M4 12.5 9.5 18 20 6" />,
    clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
    gear: (<><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>),
    chat: <path d="M4 5h16v11H9l-5 4V5z" />,
    back: <path d="M15 5l-7 7 7 7" />,
    next: <path d="M9 5l7 7-7 7" />,
    stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
    trash: (<><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" /></>),
    upload: (<><path d="M12 16V4m0 0 4.5 4.5M12 4 7.5 8.5" /><path d="M4 17v2a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2" /></>),
    home: (<><path d="M4 11 12 4l8 7v9H4v-9z" /><path d="M9.5 20v-6h5v6" /></>),
    target: (<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /></>),
    refresh: (<><path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4h-4" /></>),
    lock: (<><rect x="5" y="10.5" width="14" height="9.5" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></>),
    pause: (<><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" /></>),
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? paths.lock}
    </svg>
  );
}

/** Minimal safe inline Markdown renderer (bold, inline code, bullet lists, paragraphs). */
export function SafeMarkdown({ text, className = "" }: { text: string; className?: string }) {
  const renderInline = (line: string, keyPrefix: string): ReactNode[] => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, i) => {
      if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
        return <strong key={`${keyPrefix}-b-${i}`} className="font-extrabold">{tok.slice(2, -2)}</strong>;
      }
      if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
        return (
          <code key={`${keyPrefix}-c-${i}`} className="rounded bg-ink/10 px-1.5 py-0.5 font-mono text-[0.9em]">
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <span key={`${keyPrefix}-t-${i}`}>{tok}</span>;
    });
  };

  const blocks: ReactNode[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let listItems: string[] = [];
  const flushList = (idx: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${idx}`} className="list-disc space-y-1 pl-6">
        {listItems.map((item, j) => (
          <li key={`li-${idx}-${j}`}>{renderInline(item, `li-${idx}-${j}`)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList(i);
      return;
    }
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    flushList(i);
    blocks.push(<p key={`p-${i}`}>{renderInline(trimmed, `p-${i}`)}</p>);
  });
  flushList(lines.length);

  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
}

export function PomodoroTimer({ courseId, lessonId }: { courseId?: string; lessonId?: string }) {
  const toast = useToast();
  const durations = [15, 25, 50];
  const [preset, setPreset] = useState(25);
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const endAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) return;
    if (endAtRef.current === null) {
      endAtRef.current = Date.now() + left * 1000;
    }
    const tick = () => {
      if (endAtRef.current === null) return;
      const remaining = Math.max(0, Math.ceil((endAtRef.current - Date.now()) / 1000));
      setLeft(remaining);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  useEffect(() => {
    if (running && left === 0) {
      endAtRef.current = null;
      setRunning(false);
      setFinished(true);
    }
  }, [running, left]);

  const toggleRun = () => {
    if (running) {
      endAtRef.current = null;
      setRunning(false);
    } else {
      endAtRef.current = Date.now() + left * 1000;
      setRunning(true);
    }
  };

  const reset = (mins: number) => {
    endAtRef.current = null;
    setRunning(false);
    setFinished(false);
    setPreset(mins);
    setLeft(mins * 60);
  };

  const total = preset * 60;
  const elapsedMinutes = Math.max(1, Math.round((total - left) / 60));

  const record = async (completed: boolean) => {
    const minutesToSave = completed && finished ? preset : elapsedMinutes;
    try {
      await api.recordPomodoro({ course_id: courseId, lesson_id: lessonId, minutes: minutesToSave, completed });
      toast.success(completed ? "Session enregistrée." : "Pause enregistrée.");
    } catch {
      toast.error("Session non enregistrée (serveur injoignable).");
    }
    reset(preset);
  };

  const pct = total > 0 ? 1 - left / total : 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="card p-5">
      <div className="flex items-center gap-3">
        <Mascot size={52} mood={running ? "focus" : "happy"} />
        <div>
          <p className="font-display text-lg font-extrabold leading-tight">Session focus</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-center gap-2">
        {durations.map((d) => (
          <button
            key={d}
            onClick={() => reset(d)}
            className={d === preset ? "btn-green !min-h-[44px] !px-3 !py-1.5 text-sm" : "btn-white !min-h-[44px] !px-3 !py-1.5 text-sm"}
          >
            {d} min
          </button>
        ))}
      </div>
      <div className="relative mx-auto mt-4 h-40 w-40">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="60" cy="60" r="52" stroke="#20242e" strokeOpacity="0.1" strokeWidth="10" fill="none" />
          <circle
            cx="60"
            cy="60"
            r="52"
            stroke="#1f7a54"
            strokeWidth="10"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 52}
            strokeDashoffset={(1 - pct) * 2 * Math.PI * 52}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-4xl font-black tabular-nums">{mm}:{ss}</span>
          <span className="text-xs font-bold uppercase tracking-widest text-ink/70">{finished ? "Terminé" : running ? "En focus" : "Prêt"}</span>
        </div>
      </div>
      {finished ? (
        <div className="mt-4 space-y-2">
          <p className="rounded-2xl bg-cream p-3 text-center font-display font-bold">Session terminée.</p>
          <button className="btn-green w-full" onClick={() => record(true)}>
            <Icon name="check" /> Enregistrer
          </button>
          <button className="btn-white w-full" onClick={() => reset(preset)}>Recommencer</button>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <button className="btn-green flex-1" onClick={toggleRun}>
            {running ? <Icon name="pause" /> : <Icon name="play" />}
            {running ? "Pause" : "Démarrer"}
          </button>
          <button className="btn-white" disabled={left === total} onClick={() => record(left < total / 2)}>Terminer</button>
        </div>
      )}
    </div>
  );
}

export function Spinner({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0 animate-spin" aria-label="Chargement">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

type ToastKind = "success" | "error" | "info";
type ToastItem = { id: number; kind: ToastKind; message: string };
const ToastCtx = createContext<{ push: (kind: ToastKind, message: string) => void; success: (m: string) => void; error: (m: string) => void; info: (m: string) => void }>({
  push: () => {},
  success: () => {},
  error: () => {},
  info: () => {},
});

export const useToast = () => useContext(ToastCtx);

/** Turn technical error text into a plain sentence a non-technical user understands. */
export function friendlyMessage(message: string): string {
  const m = (message || "").trim();
  if (!m) return "";
  if (/json|delimiter|expecting|line \d+ column|char \d+|traceback|syntaxerror|typeerror|\.py\b/i.test(m)) {
    return "La rédaction de cette partie n’a pas abouti. Tu peux relancer le traitement pour réessayer.";
  }
  if (/\b401\b|\b403\b|unauthorized|forbidden|api[_ ]?key|clé api|authent/i.test(m)) {
    return "Connexion refusée par le service utilisé. Vérifie tes réglages, puis réessaie.";
  }
  if (/youtube|youtu\.be|could not resolve host|\bdns\b|curl|unable to download|transporterror/i.test(m)) {
    return "Impossible de récupérer la vidéo pour le moment — vérifie ta connexion internet, puis relance le traitement.";
  }
  if (/ffmpeg|playlist|manifest/i.test(m)) {
    return "La récupération des images de cette partie a échoué. Tu peux relancer le traitement.";
  }
  if (/connect|timed?\s?out|délai|unreachable|econn|network|réseau|\b502\b|\b503\b|\b504\b/i.test(m)) {
    return "Le service n’a pas répondu. Vérifie qu’il est bien démarré, puis réessaie.";
  }
  if (/whisper|transcription audio|transcrire|téléchargement audio/i.test(m)) {
    return "L’écoute de la vidéo a échoué pour cette partie. Tu peux relancer le traitement.";
  }
  if (/aucune leçon|n’a produit aucune|pas de leçon/i.test(m)) {
    return "Aucune leçon n’a pu être créée pour cette partie. Tu peux relancer le traitement.";
  }
  if (/ERROR:|https?:\/\/|\.py\b/.test(m) || m.length > 180) {
    return "Cette partie n’a pas pu être traitée. Tu peux relancer le traitement pour réessayer.";
  }
  return m.replace(/^Échec\s*:\s*/i, "");
}

/** Top-center toasts with WCAG AA contrast and timer cleanup. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, []);

  const push = useCallback((kind: ToastKind, message: string) => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, kind, message: kind === "error" ? friendlyMessage(message) : message }]);
    const timer = window.setTimeout(() => {
      setToasts((t) => t.filter((x) => x.id !== id));
      timersRef.current = timersRef.current.filter((x) => x !== timer);
    }, 5000);
    timersRef.current.push(timer);
  }, []);

  const value = {
    push,
    success: (m: string) => push("success", m),
    error: (m: string) => push("error", m),
    info: (m: string) => push("info", m),
  };

  const styles: Record<ToastKind, { cls: string; icon: ReactNode }> = {
    success: { cls: "border-lock bg-lock-deep text-white", icon: <Icon name="check" size={18} /> },
    error: { cls: "border-berry bg-berry-dark text-white", icon: <span className="font-display text-lg font-black leading-none">!</span> },
    info: { cls: "border-ink/20 bg-sun text-ink", icon: <Icon name="clock" size={18} /> },
  };

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`pop-in pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-2xl border-b-4 px-4 py-3 shadow-card ${styles[toast.kind].cls}`} role="status">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">{styles[toast.kind].icon}</span>
            <p className="min-w-0 flex-1 whitespace-pre-line font-display font-extrabold leading-snug">{toast.message}</p>
            <button className="min-h-[36px] min-w-[36px] shrink-0 rounded-lg font-black opacity-90 hover:opacity-100" onClick={() => setToasts((t) => t.filter((x) => x.id !== toast.id))} aria-label="Fermer la notification">×</button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message && ref.current) {
      ref.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [message]);
  if (!message) return null;
  return (
    <div ref={ref} className="pop-in mb-5 rounded-2xl border-2 border-berry-dark/40 bg-berry/15 px-4 py-3 font-semibold text-ink" role="alert">
      {friendlyMessage(message)}
    </div>
  );
}

export function StatusChip({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    created: { label: "À traiter", cls: "bg-ink/10 text-ink/80" },
    processing: { label: "En cours", cls: "bg-sun/30 text-ink" },
    ready: { label: "Prêt", cls: "bg-lock/20 text-lock-deep" },
    partial: { label: "Presque prêt", cls: "bg-sun/30 text-ink" },
    failed: { label: "À réessayer", cls: "bg-berry/25 text-berry-dark" },
    pending: { label: "En attente", cls: "bg-ink/10 text-ink/80" },
  };
  const item = map[status] ?? { label: status, cls: "bg-ink/10 text-ink/80" };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${item.cls}`}>{item.label}</span>;
}
