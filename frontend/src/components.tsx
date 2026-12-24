import { useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Lock-in Box mascot: an original little cardboard box with a padlock. */
export function Mascot({ size = 96, mood = "happy", className = "" }: { size?: number; mood?: "happy" | "focus"; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" fill="none" className={className} role="img" aria-label="Mascotte Lock-in Box">
      {/* arms */}
      <path d="M22 72 L10 82" stroke="#20242e" strokeWidth="6" strokeLinecap="round" />
      <path d="M98 72 L110 60" stroke="#20242e" strokeWidth="6" strokeLinecap="round" />
      {mood === "focus" && <path d="M104 48 l8 -8 M112 40 l-2 8 M112 40 l-8 -2" stroke="#ffb020" strokeWidth="4" strokeLinecap="round" />}
      {/* box */}
      <rect x="24" y="38" width="72" height="66" rx="10" fill="#e8b06f" stroke="#20242e" strokeWidth="4" />
      <path d="M24 58 H96" stroke="#20242e" strokeWidth="4" />
      <path d="M60 38 V58" stroke="#20242e" strokeWidth="4" />
      <path d="M24 48 L60 38 L96 48" stroke="#c98a4b" strokeWidth="5" strokeLinecap="round" />
      {/* padlock */}
      <path d="M50 84 v-8 a10 10 0 0 1 20 0 v8" stroke="#20242e" strokeWidth="5" fill="none" strokeLinecap="round" />
      <rect x="45" y="82" width="30" height="22" rx="5" fill="#ffb020" stroke="#20242e" strokeWidth="4" />
      <circle cx="60" cy="91" r="3.2" fill="#20242e" />
      <rect x="58.4" y="91" width="3.2" height="6" rx="1.6" fill="#20242e" />
      {/* face */}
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
  const paths: Record<string, React.ReactNode> = {
    play: <path d="M7 4.5v15l13-7.5-13-7.5z" fill="currentColor" stroke="none" />,
    check: <path d="M4 12.5 9.5 18 20 6" />,
    clock: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
    gear: (<><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>),
    chat: <path d="M4 5h16v11H9l-5 4V5z" />,
    back: <path d="M15 5l-7 7 7 7" />,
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

export function PomodoroTimer({ courseId, lessonId }: { courseId?: string; lessonId?: string }) {
  const durations = [15, 25, 50];
  const [preset, setPreset] = useState(25);
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!running) return;
    timerRef.current = window.setInterval(() => {
      setLeft((v) => {
        if (v <= 1) {
          setRunning(false);
          setFinished(true);
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [running]);

  const reset = (mins: number) => {
    setRunning(false);
    setFinished(false);
    setPreset(mins);
    setLeft(mins * 60);
  };

  const record = async (completed: boolean) => {
    try {
      await api.recordPomodoro({ course_id: courseId, lesson_id: lessonId, minutes: preset, completed });
    } catch {
      /* le compteur reste utilisable même si l'enregistrement échoue */
    }
    if (completed) {
      setRunning(false);
      setFinished(false);
      setLeft(preset * 60);
    }
  };

  const total = preset * 60;
  const pct = total > 0 ? 1 - left / total : 0;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <div className="card p-5">
      <div className="flex items-center gap-3">
        <Mascot size={52} mood={running ? "focus" : "happy"} />
        <div>
          <p className="font-display text-lg font-extrabold leading-tight">Session focus</p>
          <p className="text-sm text-ink/60">Lock-in : une chose à la fois.</p>
        </div>
      </div>
      <div className="mt-4 flex items-center justify-center gap-2">
        {durations.map((d) => (
          <button key={d} onClick={() => reset(d)} className={d === preset ? "btn-green !min-h-[40px] !px-3 !py-1.5 text-sm" : "btn-white !min-h-[40px] !px-3 !py-1.5 text-sm"}>
            {d} min
          </button>
        ))}
      </div>
      <div className="relative mx-auto mt-4 h-40 w-40">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
          <circle cx="60" cy="60" r="52" stroke="#20242e" strokeOpacity="0.08" strokeWidth="10" fill="none" />
          <circle cx="60" cy="60" r="52" stroke="#41b883" strokeWidth="10" fill="none" strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 52} strokeDashoffset={(1 - pct) * 2 * Math.PI * 52} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-4xl font-black tabular-nums">{mm}:{ss}</span>
          <span className="text-xs font-bold uppercase tracking-widest text-ink/50">{finished ? "Terminé" : running ? "En focus" : "Prêt"}</span>
        </div>
      </div>
      {finished ? (
        <div className="mt-4 space-y-2">
          <p className="rounded-2xl bg-cream p-3 text-center font-display font-bold">Session terminée. Belle régularité — enregistre-la pour garder ta trace.</p>
          <button className="btn-green w-full" onClick={() => record(true)}>
            <Icon name="check" /> Enregistrer la session
          </button>
          <button className="btn-white w-full" onClick={() => reset(preset)}>Recommencer</button>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <button className="btn-green flex-1" onClick={() => setRunning((r) => !r)}>
            {running ? <Icon name="pause" /> : <Icon name="play" />}
            {running ? "Pause" : "Démarrer"}
          </button>
          <button className="btn-white" onClick={() => record(left < total)}>Terminer</button>
        </div>
      )}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="pop-in mb-5 rounded-2xl border-2 border-berry/40 bg-berry/10 px-4 py-3 font-semibold text-ink" role="alert">
      {message}
    </div>
  );
}

export function StatusChip({ status }: { status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    created: { label: "À traiter", cls: "bg-ink/10 text-ink/70" },
    processing: { label: "Traitement…", cls: "bg-sun/25 text-ink" },
    ready: { label: "Prêt", cls: "bg-lock/20 text-lock-deep" },
    partial: { label: "Partiel", cls: "bg-sun/25 text-ink" },
    failed: { label: "Échec", cls: "bg-berry/20 text-ink" },
    pending: { label: "En attente", cls: "bg-ink/10 text-ink/70" },
  };
  const item = map[status] ?? { label: status, cls: "bg-ink/10 text-ink/70" };
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-wide ${item.cls}`}>{item.label}</span>;
}
