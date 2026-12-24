import { createContext, useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { api } from "./api";

export function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    play: <path d="M6 4.5v15l13-7.5-13-7.5z" fill="currentColor" stroke="none" />,
    check: <path d="M4 12.5 9.5 18 20 6" />,
    clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
    gear: (<><path d="M21 4h-7" /><path d="M10 4H3" /><path d="M21 12h-9" /><path d="M8 12H3" /><path d="M21 20h-5" /><path d="M12 20H3" /><path d="M14 2v4" /><path d="M8 10v4" /><path d="M16 18v4" /></>),
    chat: <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />,
    back: <path d="m15 18-6-6 6-6" />,
    next: <path d="m9 18 6-6-6-6" />,
    chevronDown: <path d="m6 9 6 6 6-6" />,
    arrowRight: (<><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></>),
    stop: <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />,
    trash: (<><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M10 11v6" /><path d="M14 11v6" /></>),
    upload: (<><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5" /><path d="M12 3v12" /></>),
    home: (<><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></>),
    target: (<><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /></>),
    refresh: (<><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></>),
    lock: (<><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></>),
    pause: (<><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" /><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none" /></>),
    sun: (<><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.9 4.9 1.4 1.4" /><path d="m17.7 17.7 1.4 1.4" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.3 17.7-1.4 1.4" /><path d="m19.1 4.9-1.4 1.4" /></>),
    moon: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name] ?? paths.lock}
    </svg>
  );
}

/** Minimal safe inline Markdown renderer (bold, inline code, lists, headings, paragraphs). */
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
  const flushAll = (idx: number) => {
    flushList(idx);
  };

  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) {
      flushAll(i);
      return;
    }
    const heading = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      flushAll(i);
      blocks.push(
        <p key={`h-${i}`} className="font-display text-lg font-extrabold">
          {renderInline(heading[1], `h-${i}`)}
        </p>,
      );
      return;
    }
    const bullet = trimmed.match(/^[-*•]\s+(.+)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      return;
    }
    const numbered = trimmed.match(/^(\d+)[.)]\s+(.+)$/);
    if (numbered) {
      flushAll(i);
      blocks.push(
        <p key={`n-${i}`}>
          <span className="font-display font-extrabold text-lock-deep">{numbered[1]}.</span>{" "}
          {renderInline(numbered[2], `n-${i}`)}
        </p>,
      );
      return;
    }
    flushAll(i);
    blocks.push(<p key={`p-${i}`}>{renderInline(trimmed, `p-${i}`)}</p>);
  });
  flushAll(lines.length);

  return <div className={`space-y-3 ${className}`}>{blocks}</div>;
}

export interface SelectOption {
  value: string;
  label: string;
}

/** Modern custom dropdown — the native <select> popup cannot be themed. */
export function Select({ id, value, onChange, options, ariaLabel, className = "", disabled = false }: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    setActive(selectedIndex);
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open, selectedIndex]);

  const choose = (idx: number) => {
    const opt = options[idx];
    if (opt) onChange(opt.value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
        onKeyDown={onKeyDown}
        className="field flex w-full items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <span className={`shrink-0 text-ink/60 transition-transform ${open ? "rotate-180" : ""}`}>
          <Icon name="chevronDown" size={18} />
        </span>
      </button>
      {open && options.length > 0 && (
        <ul role="listbox" aria-labelledby={id} className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 max-h-64 overflow-auto rounded-xl border-2 border-ink/15 bg-cream p-1.5 shadow-card">
          {options.map((opt, i) => (
            <li key={opt.value} role="option" aria-selected={opt.value === value}>
              <button
                type="button"
                tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(i)}
                className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[15px] ${i === active ? "bg-lock/15" : ""} ${opt.value === value ? "font-extrabold text-ink" : "font-semibold text-ink/85"}`}
              >
                <span className="truncate">{opt.label}</span>
                {opt.value === value && (
                  <span className="shrink-0 text-lock-deep">
                    <Icon name="check" size={17} />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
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
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-lock-deep/15 text-lock-deep">
          <Icon name="clock" size={20} />
        </span>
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
    success: { cls: "border-ink bg-ink text-paper", icon: <Icon name="check" size={18} /> },
    error: { cls: "border-[#FF0421] bg-[#FF0421] text-white", icon: <span className="font-display text-lg font-black leading-none">!</span> },
    info: { cls: "border-ink/15 bg-cream text-ink", icon: <Icon name="clock" size={18} /> },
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
    processing: { label: "En cours", cls: "bg-lock/20 text-lock-deep" },
    ready: { label: "Prêt", cls: "bg-ink text-paper" },
    partial: { label: "Presque prêt", cls: "bg-ink/10 text-ink" },
    failed: { label: "À réessayer", cls: "bg-berry/25 text-berry-dark" },
    pending: { label: "En attente", cls: "bg-ink/10 text-ink/80" },
  };
  const item = map[status] ?? { label: status, cls: "bg-ink/10 text-ink/80" };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${item.cls}`}>{item.label}</span>;
}
