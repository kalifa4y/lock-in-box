import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtDuration } from "./api";
import { ErrorBanner, Icon, Mascot, StatusChip } from "./components";
import LessonView from "./LessonView";

type View =
  | { name: "home" }
  | { name: "course"; id: string }
  | { name: "lesson"; courseId: string; lessonId: string; sourceUrl?: string | null }
  | { name: "settings" };

const LANGS = [
  { code: "fr", label: "Français" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "de", label: "Deutsch" },
];

export default function App() {
  const [view, setView] = useState<View>({ name: "home" });

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b-2 border-ink/10 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:px-6">
          <button className="flex items-center gap-2.5" onClick={() => setView({ name: "home" })} aria-label="Lock-in Box — accueil">
            <Mascot size={42} />
            <span className="font-display text-2xl font-black tracking-tight">
              Lock-in <span className="text-lock-deep">Box</span>
            </span>
          </button>
          <nav className="ml-auto flex items-center gap-1.5" aria-label="Navigation principale">
            <button className={view.name === "home" || view.name === "course" || view.name === "lesson" ? "btn-green !min-h-[44px] !px-4 !py-2 text-sm" : "btn-ghost"} onClick={() => setView({ name: "home" })}>
              <Icon name="home" size={18} /> <span className="hidden sm:inline">Mes cours</span>
            </button>
            <button className={view.name === "settings" ? "btn-green !min-h-[44px] !px-4 !py-2 text-sm" : "btn-ghost"} onClick={() => setView({ name: "settings" })}>
              <Icon name="gear" size={18} /> <span className="hidden sm:inline">Réglages</span>
            </button>
          </nav>
        </div>
      </header>

      <main>
        {view.name === "home" && (
          <HomeView onOpenCourse={(id) => setView({ name: "course", id })} />
        )}
        {view.name === "course" && (
          <CourseView
            courseId={view.id}
            onBack={() => setView({ name: "home" })}
            onOpenLesson={(lessonId, sourceUrl) => setView({ name: "lesson", courseId: view.id, lessonId, sourceUrl })}
          />
        )}
        {view.name === "lesson" && (
          <LessonView
            lessonId={view.lessonId}
            courseId={view.courseId}
            sourceUrl={view.sourceUrl}
            onBack={() => setView({ name: "course", id: view.courseId })}
            onOpenLesson={(lessonId) => setView({ name: "lesson", courseId: view.courseId, lessonId, sourceUrl: view.sourceUrl })}
          />
        )}
        {view.name === "settings" && <SettingsView />}
      </main>

      <footer className="border-t-2 border-ink/10 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 text-sm font-semibold text-ink/55 sm:px-6">
          <Mascot size={34} />
          <p>Lock-in Box tourne en local sur ton PC. Tes vidéos, tes PDFs et tes clés API ne quittent pas ta machine (sauf si tu branches un fournisseur externe toi-même).</p>
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ Home */

function HomeView({ onOpenCourse }: { onOpenCourse: (id: string) => void }) {
  const [courses, setCourses] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [days, setDays] = useState("30");
  const [language, setLanguage] = useState("fr");
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setCourses(await api.listCourses());
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doPreview = async () => {
    setBusy("preview");
    setError("");
    setPreview(null);
    try {
      setPreview(await api.previewYoutube(url.trim()));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const createFromYoutube = async (autoProcess: boolean) => {
    setBusy("create");
    setError("");
    try {
      const course = await api.createYoutube({
        url: url.trim(),
        target_days: days ? Number(days) : null,
        language,
        auto_process: autoProcess,
      });
      onOpenCourse(course.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const createFromPdf = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Choisis d’abord un fichier PDF.");
      return;
    }
    setBusy("pdf");
    setError("");
    try {
      const course = await api.createPdf(file, days ? Number(days) : undefined, language);
      onOpenCourse(course.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <ErrorBanner message={error} />

      <section className="pop-in grid items-center gap-8 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-sun/25 px-4 py-1.5 font-display text-sm font-extrabold uppercase tracking-wide">
            <Icon name="lock" size={16} /> Regarde moins. Refais. Apprends.
          </p>
          <h1 className="mt-4 font-display text-5xl font-black leading-[1.05] sm:text-6xl">
            Colle une longue vidéo.<br />
            <span className="text-lock-deep">Repars avec un cours à faire.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink/70">
            Une formation YouTube de 12 h, un cours en anglais, un PDF indigeste : Lock-in Box les transforme en leçons
            simples en français, avec captures de l’écran, extraits vidéo, exercice guidé pas à pas et tuteur intégré.
            Tu travailles par petites parties quotidiennes jusqu’au bout du projet.
          </p>
          <div className="mt-6 flex items-end gap-4">
            <Mascot size={110} className="mascot-bob shrink-0" mood="focus" />
            <div className="rounded-3xl rounded-bl-md bg-cream p-4 font-semibold leading-relaxed text-ink/80">
              « On lock in » : tu donnes ton objectif en jours, je découpe le travail jour après jour, et on avance ensemble jusqu’à la fin de la formation.
            </div>
          </div>
        </div>

        <div className="card p-6 sm:p-7">
          <h2 className="font-display text-2xl font-extrabold">Transformer une vidéo YouTube</h2>
          <label className="mt-4 block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="yt-url">Lien de la vidéo</label>
          <input
            id="yt-url"
            className="field mt-1.5"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            inputMode="url"
          />
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="yt-days">Objectif (jours)</label>
              <input id="yt-days" className="field mt-1.5" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="yt-lang">Langue du cours</label>
              <select id="yt-lang" className="field mt-1.5" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </div>
          </div>
          <p className="mt-2 text-sm text-ink/55">L’objectif en jours sert à calculer ta charge quotidienne. Tu pourras la modifier plus tard.</p>

          {preview && (
            <div className="pop-in mt-4 rounded-2xl bg-cream p-4 text-sm leading-relaxed">
              <p className="font-display text-base font-extrabold">{preview.title}</p>
              <p className="text-ink/65">
                {preview.uploader ? `${preview.uploader} · ` : ""}{fmtDuration(preview.duration)} · {(preview.chapters || []).length} chapitres · {(preview.parts || []).length} partie(s) d’environ 90 min
              </p>
              <p className="text-ink/65">
                {preview.captions
                  ? `Sous-titres détectés : ${preview.captions.language} (${preview.captions.automatic ? "automatiques YouTube, seront vérifiés avec Whisper" : "fournis par le créateur"})`
                  : "Aucun sous-titre détecté : transcription Whisper complète."}
              </p>
            </div>
          )}

          <div className="mt-5 flex flex-wrap gap-2.5">
            <button className="btn-white flex-1" disabled={!url.trim() || busy !== ""} onClick={doPreview}>
              {busy === "preview" ? "Lecture…" : "Vérifier d’abord"}
            </button>
            <button className="btn-green flex-1" disabled={!url.trim() || busy !== ""} onClick={() => createFromYoutube(true)}>
              <Icon name="play" size={18} /> Transformer maintenant
            </button>
          </div>
          <button className="btn-ghost mt-1 w-full" disabled={!url.trim() || busy !== ""} onClick={() => createFromYoutube(false)}>
            Créer le cours sans lancer le traitement
          </button>

          <div className="my-6 flex items-center gap-3 text-xs font-extrabold uppercase tracking-widest text-ink/40">
            <span className="h-0.5 flex-1 rounded bg-ink/10" /> ou un PDF <span className="h-0.5 flex-1 rounded bg-ink/10" />
          </div>

          <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="pdf-file">Fichier PDF (cours ou livre)</label>
          <input id="pdf-file" ref={fileRef} type="file" accept="application/pdf" className="field mt-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-lock file:px-3 file:py-1.5 file:font-display file:font-bold file:text-white" />
          <button className="btn-sun mt-3 w-full" disabled={busy !== ""} onClick={createFromPdf}>
            <Icon name="upload" size={18} /> {busy === "pdf" ? "Lecture du PDF…" : "Transformer ce PDF en cours"}
          </button>
        </div>
      </section>

      <section className="mt-14" aria-label="Mes cours">
        <div className="flex items-end justify-between gap-4">
          <h2 className="font-display text-3xl font-black">Mes cours</h2>
          <button className="btn-ghost" onClick={load}><Icon name="refresh" size={16} /> Actualiser</button>
        </div>
        {courses.length === 0 ? (
          <div className="card mt-5 flex flex-col items-center gap-3 p-10 text-center">
            <Mascot size={92} />
            <p className="max-w-md text-lg font-semibold text-ink/65">
              Aucun cours pour le moment. Colle le lien de cette formation que tu n’as jamais terminée — on s’y met ensemble, partie par partie.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course) => {
              const pct = course.lessons_total ? Math.round((course.lessons_done / course.lessons_total) * 100) : 0;
              return (
                <article key={course.id} className="card pop-in flex flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <StatusChip status={course.status} />
                    <span className="rounded-full bg-ink/10 px-2.5 py-1 text-xs font-extrabold uppercase">{course.kind === "pdf" ? "PDF" : "YouTube"}</span>
                  </div>
                  <h3 className="mt-3 line-clamp-2 font-display text-xl font-extrabold leading-snug">{course.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-ink/55">
                    {course.parts_ready}/{course.parts_total} partie(s) prête(s) · {course.lessons_done}/{course.lessons_total} leçon(s) terminée(s)
                    {course.total_minutes ? ` · ~${Math.round(course.total_minutes / 60 * 10) / 10} h de travail` : ""}
                  </p>
                  <div className="mt-3 h-3.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progression du cours">
                    <div className="h-full rounded-full bg-lock transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <button className="btn-green mt-5 w-full" onClick={() => onOpenCourse(course.id)}>
                    Ouvrir le cours
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

/* ----------------------------------------------------------------- Course */

function CourseView({
  courseId,
  onBack,
  onOpenLesson,
}: {
  courseId: string;
  onBack: () => void;
  onOpenLesson: (lessonId: string, sourceUrl?: string | null) => void;
}) {
  const [course, setCourse] = useState<any>(null);
  const [today, setToday] = useState<any>(null);
  const [error, setError] = useState("");
  const [targetDays, setTargetDays] = useState("");
  const [dailyMinutes, setDailyMinutes] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([api.getCourse(courseId), api.getToday(courseId).catch(() => null)]);
      setCourse(c);
      setToday(t);
      if (c && !targetDays) setTargetDays(c.target_days ? String(c.target_days) : "");
      if (c && !dailyMinutes) setDailyMinutes(c.daily_minutes ? String(c.daily_minutes) : "");
    } catch (e: any) {
      setError(e.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (course?.status !== "processing") return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [course?.status, load]);

  const launch = async () => {
    setError("");
    try {
      await api.processCourse(courseId);
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const savePlan = async () => {
    setError("");
    setSaveMsg("");
    try {
      await api.updatePlan(courseId, {
        target_days: targetDays ? Number(targetDays) : null,
        daily_minutes: dailyMinutes ? Number(dailyMinutes) : null,
      });
      setSaveMsg("Planning recalculé.");
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };

  const remove = async () => {
    if (!window.confirm("Supprimer définitivement ce cours, ses transcriptions et ses captures ? Cette action est irréversible.")) return;
    try {
      await api.deleteCourse(courseId);
      onBack();
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (!course) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="font-display text-xl font-bold text-ink/60">Chargement du cours…</p>}
        <button className="btn-white mt-6" onClick={onBack}><Icon name="back" /> Retour</button>
      </div>
    );
  }

  const lessons: any[] = course.lessons || [];
  const parts: any[] = course.parts || [];
  const planDays: Record<string, number> = course.plan_days || {};
  const byDay = new Map<number, any[]>();
  for (const lesson of lessons) {
    const day = planDays[lesson.id] ?? lesson.day_number ?? 1;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(lesson);
  }
  const doneCount = lessons.filter((l) => l.completed_at).length;
  const pct = lessons.length ? Math.round((doneCount / lessons.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <button className="btn-ghost -ml-4" onClick={onBack}><Icon name="back" /> Tous les cours</button>
      <ErrorBanner message={error} />

      <div className="pop-in flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={course.status} />
            <span className="rounded-full bg-ink/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wide">{course.kind === "pdf" ? "Cours PDF" : "Formation YouTube"}</span>
            {course.target_days && <span className="rounded-full bg-grape/15 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-grape">Objectif : {course.target_days} jours</span>}
          </div>
          <h1 className="mt-3 font-display text-4xl font-black leading-tight">{course.title}</h1>
          {course.source_url && (
            <a className="mt-1 inline-block font-bold text-lock-deep underline decoration-2 underline-offset-4" href={course.source_url} target="_blank" rel="noreferrer">
              Voir la vidéo d’origine
            </a>
          )}
          {course.error && <p className="mt-3 rounded-2xl bg-berry/10 p-4 font-semibold">{course.error}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          <Mascot size={84} mood={course.status === "processing" ? "focus" : "happy"} className="mascot-bob" />
          <button className="btn-ghost !text-berry" onClick={remove}><Icon name="trash" size={16} /> Supprimer</button>
        </div>
      </div>

      <div className="card mt-5 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-[220px] flex-1">
            <div className="flex justify-between font-display text-sm font-extrabold">
              <span>{doneCount}/{lessons.length} leçon(s) terminée(s)</span>
              <span>{pct} %</span>
            </div>
            <div className="mt-2 h-4 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-lock transition-all" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-sm font-semibold text-ink/60">
              {parts.filter((p) => p.status === "ready").length}/{parts.length} partie(s) prête(s)
              {course.total_minutes ? ` · charge estimée ~${Math.round(course.total_minutes / 60 * 10) / 10} h` : ""}
            </p>
          </div>
          {course.status !== "processing" && (
            <button className="btn-green" onClick={launch}>
              <Icon name="play" size={18} /> {lessons.length ? "Traiter le reste / relancer" : "Lancer le traitement"}
            </button>
          )}
          {course.status === "processing" && (
            <span className="inline-flex items-center gap-2 rounded-2xl bg-sun/25 px-4 py-3 font-display font-extrabold"><Icon name="refresh" size={18} /> Traitement en cours — cette page se met à jour toute seule.</span>
          )}
        </div>
        {course.status === "processing" && (
          <details className="mt-4" open>
            <summary className="cursor-pointer font-display font-extrabold">Journal du traitement</summary>
            <ol className="mt-2 max-h-56 space-y-1 overflow-auto rounded-2xl bg-ink/[0.04] p-4 font-mono text-[13px] leading-relaxed">
              {(course.logs || []).slice(-40).map((line: any, i: number) => (
                <li key={i} className={line.level === "error" ? "text-berry" : line.level === "warn" ? "text-ink/70" : "text-ink/80"}>{line.message}</li>
              ))}
            </ol>
          </details>
        )}
      </div>

      {course.outline && (
        <section className="card pop-in mt-6 p-6" aria-label="Plan du cours">
          <h2 className="font-display text-2xl font-extrabold">Le plan du cours</h2>
          <p className="mt-2 whitespace-pre-line leading-relaxed text-ink/80">{course.outline}</p>
        </section>
      )}

      {today && today.lessons && today.lessons.length > 0 && (
        <section className="card pop-in mt-6 border-lock/40 bg-lock/5 p-6" aria-label="Session du jour">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-lock font-display text-xl font-black text-white">{today.day_number ?? "—"}</span>
            <div>
              <h2 className="font-display text-2xl font-extrabold">Session du jour {today.day_number} sur {today.days_needed}</h2>
              <p className="font-semibold text-ink/60">Budget conseillé : ~{today.daily_budget} min aujourd’hui.</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {today.lessons.map((lesson: any) => (
              <button key={lesson.id} onClick={() => onOpenLesson(lesson.id, course.source_url)} className="rounded-2xl border-2 border-ink/10 bg-white p-4 text-left transition-all hover:border-lock" style={{ boxShadow: "0 4px 0 rgba(32,36,46,0.10)" }}>
                <span className="font-display text-lg font-extrabold leading-snug">{lesson.title}</span>
                <span className="mt-1 block text-sm font-semibold text-ink/55">{lesson.minutes} min{lesson.completed_at ? " · terminée" : ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="space-y-6">
          <section className="card p-5" aria-label="Objectif et planning">
            <h2 className="flex items-center gap-2 font-display text-xl font-extrabold"><Icon name="target" size={20} /> Ton objectif</h2>
            <label className="mt-4 block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="plan-days">Terminer en (jours)</label>
            <input id="plan-days" className="field mt-1.5" type="number" min={1} max={365} value={targetDays} onChange={(e) => setTargetDays(e.target.value)} placeholder="Ex. 30" />
            <label className="mt-4 block text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor="plan-min">Ou minutes par jour</label>
            <input id="plan-min" className="field mt-1.5" type="number" min={10} max={480} value={dailyMinutes} onChange={(e) => setDailyMinutes(e.target.value)} placeholder="Calculé depuis l’objectif" />
            <p className="mt-2 text-sm text-ink/55">Si tu remplis les minutes par jour, elles priment. Sinon, l’app répartit la charge totale sur ton objectif en jours — modifiable quand tu veux.</p>
            <button className="btn-green mt-4 w-full" onClick={savePlan}>Recalculer mon planning</button>
            {saveMsg && <p className="pop-in mt-2 font-display font-bold text-lock-deep">{saveMsg}</p>}
          </section>

          <section className="card p-5" aria-label="Parties du cours">
            <h2 className="font-display text-xl font-extrabold">Parties traitées</h2>
            <ol className="mt-3 space-y-2.5">
              {parts.map((part: any) => (
                <li key={part.id} className="rounded-2xl bg-cream p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-extrabold leading-snug">Partie {part.idx} — {part.title}</span>
                    <StatusChip status={part.status} />
                  </div>
                  {course.kind === "youtube" && (
                    <p className="mt-0.5 text-sm font-semibold text-ink/55">{fmtDuration(part.start_sec)} → {fmtDuration(part.end_sec)}</p>
                  )}
                  {part.error && <p className="mt-1 text-sm font-semibold text-berry">{part.error}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <section aria-label="Leçons du cours">
          <h2 className="font-display text-2xl font-extrabold">Le parcours</h2>
          {lessons.length === 0 ? (
            <div className="card mt-4 p-8 text-center">
              <Mascot size={84} className="mx-auto" />
              <p className="mx-auto mt-3 max-w-md font-semibold text-ink/65">
                {course.status === "processing"
                  ? "Le traitement a démarré. Les leçons apparaîtront ici dès la première partie prête — tu pourras commencer avant la fin."
                  : "Aucune leçon pour le moment. Lance le traitement : la première partie deviendra étudiable dès qu’elle sera prête."}
              </p>
              {course.status !== "processing" && (
                <button className="btn-green mt-4" onClick={launch}><Icon name="play" size={18} /> Lancer le traitement</button>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-8">
              {[...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([day, dayLessons]) => (
                <div key={day} className="relative pl-14">
                  <span className="absolute left-0 top-0 flex h-11 w-11 items-center justify-center rounded-full border-[3px] border-ink bg-sun font-display text-lg font-black shadow-chunky">{day}</span>
                  <span className="absolute bottom-0 left-[21px] top-12 w-[3px] rounded bg-ink/10" aria-hidden="true" />
                  <h3 className="font-display text-lg font-extrabold text-ink/70">Jour {day}</h3>
                  <div className="mt-2 space-y-2.5">
                    {dayLessons.map((lesson: any) => (
                      <button
                        key={lesson.id}
                        onClick={() => onOpenLesson(lesson.id, course.source_url)}
                        className="card pop-in flex w-full items-center gap-3 p-4 text-left transition-all hover:-translate-y-0.5"
                        style={{ boxShadow: "0 4px 0 rgba(32,36,46,0.12)" }}
                      >
                        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${lesson.completed_at ? "bg-lock text-white" : "bg-cream text-ink/60"}`}>
                          {lesson.completed_at ? <Icon name="check" size={22} /> : <Icon name="play" size={20} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-lg font-extrabold leading-snug">{lesson.title}</span>
                          <span className="block text-sm font-semibold text-ink/55">
                            {lesson.kind === "remediation" ? "Mini-leçon adaptée · " : ""}{lesson.minutes} min · {lesson.steps?.length ?? 0} étape(s) à reproduire{(lesson.quiz?.length ?? 0) > 0 ? ` · quiz (${lesson.quiz.length} questions)` : ""}
                          </span>
                        </span>
                        <span className="shrink-0 font-display font-black text-ink/35">→</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Settings */

function SettingsView() {
  const [config, setConfig] = useState<any>(null);
  const [models, setModels] = useState<any>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [tests, setTests] = useState<Record<string, string>>({});
  const [whisperModel, setWhisperModel] = useState("large-v3-turbo");
  const [dlState, setDlState] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [cfg, mdl] = await Promise.all([api.getProviders(), api.modelsStatus()]);
      setConfig(cfg);
      setModels(mdl);
      setDlState(mdl.whisper_download);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (dlState?.state !== "downloading") return;
    const t = window.setInterval(async () => {
      const s = await api.whisperDownloadStatus().catch(() => null);
      if (s) setDlState(s);
      if (s && s.state !== "downloading") load();
    }, 3000);
    return () => window.clearInterval(t);
  }, [dlState?.state, load]);

  if (!config) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="font-display text-xl font-bold text-ink/60">Chargement des réglages…</p>}
      </div>
    );
  }

  const endpoints: any[] = config.endpoints || [];
  const roles = config.roles || {};
  const roleLabels: Record<string, string> = {
    structuring: "Structuration (leçons depuis la transcription)",
    synthesis: "Synthèse (plan global du cours)",
    tutor: "Tuteur (chat dans les leçons)",
    vision: "Vision (description des captures)",
  };

  const setEndpoint = (id: string, field: string, value: string) => {
    setConfig((c: any) => ({
      ...c,
      endpoints: c.endpoints.map((e: any) => (e.id === id ? { ...e, [field]: value } : e)),
    }));
  };

  const addEndpoint = () => {
    const id = `custom-${Date.now()}`;
    setConfig((c: any) => ({
      ...c,
      endpoints: [...c.endpoints, { id, name: "Mon fournisseur", base_url: "https://", api_key: "", model: "" }],
    }));
  };

  const removeEndpoint = (id: string) => {
    setConfig((c: any) => {
      const remaining = c.endpoints.filter((e: any) => e.id !== id);
      const fallback = remaining[0]?.id || "local";
      const newRoles = { ...c.roles };
      for (const k of Object.keys(newRoles)) if (newRoles[k] === id) newRoles[k] = fallback;
      return { endpoints: remaining, roles: newRoles };
    });
  };

  const save = async () => {
    setError("");
    setMsg("");
    try {
      const saved = await api.putProviders(config);
      setConfig(saved);
      setMsg("Réglages enregistrés sur cette machine.");
    } catch (e: any) {
      setError(e.message);
    }
  };

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: "Test en cours…" }));
    try {
      const res = await api.testProvider(id);
      setTests((t) => ({ ...t, [id]: `${res.ok ? "OK" : "Échec"} (${res.latency_ms} ms) — ${res.message}` }));
    } catch (e: any) {
      setTests((t) => ({ ...t, [id]: `Échec — ${e.message}` }));
    }
  };

  const downloadWhisper = async () => {
    setError("");
    try {
      const res = await api.whisperDownload(whisperModel);
      setDlState(res);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const tr = models?.transcription || {};
  const llm = models?.llm || {};

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-4xl font-black">Réglages</h1>
      <p className="mt-2 max-w-2xl font-semibold leading-relaxed text-ink/65">
        Lock-in Box fonctionne par défaut avec tes modèles locaux. Tu peux brancher ta propre passerelle ou un fournisseur
        externe avec ta clé (BYOK) : une seule adresse compatible OpenAI suffit. Les clés restent sur cette machine.
      </p>
      <ErrorBanner message={error} />
      {msg && <p className="pop-in mb-5 rounded-2xl bg-lock/15 px-4 py-3 font-display font-extrabold text-lock-deep">{msg}</p>}

      <section className="card p-6" aria-label="Fournisseurs d’IA">
        <h2 className="font-display text-2xl font-extrabold">Fournisseurs d’IA</h2>
        <div className="mt-4 space-y-4">
          {endpoints.map((ep: any) => (
            <fieldset key={ep.id} className="rounded-3xl border-2 border-ink/10 bg-cream/60 p-4">
              <legend className="sr-only">Fournisseur {ep.name}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor={`ep-name-${ep.id}`}>Nom</label>
                  <input id={`ep-name-${ep.id}`} className="field mt-1" value={ep.name} onChange={(e) => setEndpoint(ep.id, "name", e.target.value)} />
                </div>
                <div>
                  <label className="text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor={`ep-model-${ep.id}`}>Modèle</label>
                  <input id={`ep-model-${ep.id}`} className="field mt-1" value={ep.model} onChange={(e) => setEndpoint(ep.id, "model", e.target.value)} placeholder="Nom du modèle exposé par le fournisseur" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor={`ep-url-${ep.id}`}>Adresse (base URL)</label>
                  <input id={`ep-url-${ep.id}`} className="field mt-1 font-mono text-sm" value={ep.base_url} onChange={(e) => setEndpoint(ep.id, "base_url", e.target.value)} placeholder="http://127.0.0.1:8090/v1" />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor={`ep-key-${ep.id}`}>Clé API (optionnel, locale uniquement)</label>
                  <input
                    id={`ep-key-${ep.id}`}
                    className="field mt-1 font-mono text-sm"
                    type="password"
                    autoComplete="off"
                    value={ep.api_key || ""}
                    onChange={(e) => setEndpoint(ep.id, "api_key", e.target.value)}
                    placeholder={ep.api_key_hint ? `Clé enregistrée (${ep.api_key_hint}) — laisse vide pour la garder` : "Vide pour le local, ta clé pour un fournisseur externe"}
                  />
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button className="btn-white !min-h-[44px] !py-2 text-sm" onClick={() => test(ep.id)}>Tester la connexion</button>
                <button className="btn-ghost !text-berry" onClick={() => removeEndpoint(ep.id)}><Icon name="trash" size={16} /> Retirer</button>
              </div>
              {tests[ep.id] && <p className="pop-in mt-2 rounded-xl bg-white p-3 text-sm font-semibold">{tests[ep.id]}</p>}
            </fieldset>
          ))}
        </div>
        <button className="btn-white mt-4" onClick={addEndpoint}>+ Ajouter un fournisseur</button>

        <h3 className="mt-7 font-display text-xl font-extrabold">Qui fait quoi</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {Object.entries(roleLabels).map(([role, label]) => (
            <div key={role}>
              <label className="text-sm font-extrabold uppercase tracking-wide text-ink/60" htmlFor={`role-${role}`}>{label}</label>
              <select
                id={`role-${role}`}
                className="field mt-1"
                value={roles[role] || ""}
                onChange={(e) => setConfig((c: any) => ({ ...c, roles: { ...c.roles, [role]: e.target.value } }))}
              >
                {endpoints.map((ep: any) => <option key={ep.id} value={ep.id}>{ep.name}</option>)}
              </select>
            </div>
          ))}
        </div>
        <button className="btn-green mt-6" onClick={save}>Enregistrer les fournisseurs</button>
      </section>

      <section className="card mt-6 p-6" aria-label="Modèles sur cette machine">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-extrabold">Modèles de cette machine</h2>
          <button className="btn-white !min-h-[44px] !py-2 text-sm" onClick={load}><Icon name="refresh" size={16} /> Redétecter</button>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl bg-cream p-5">
            <h3 className="font-display text-lg font-extrabold">Textes (LLM locaux)</h3>
            <p className="mt-2 text-sm font-semibold leading-relaxed text-ink/70">
              Serveur llama.cpp : {llm.llama_server_exe ? <span className="font-mono text-[13px]">{llm.llama_server_exe}</span> : "non détecté"}<br />
              Endpoint local : <span className="font-mono text-[13px]">{llm.local_endpoint || "—"}</span> · santé : {llm.local_health || "—"}
            </p>
            {(llm.gguf_models || []).length ? (
              <ul className="mt-3 space-y-1.5 text-sm font-semibold text-ink/75">
                {llm.gguf_models.map((m: any) => (
                  <li key={m.path} className="flex items-baseline justify-between gap-3">
                    <span className="break-all font-mono text-[12.5px]">{m.name}</span>
                    <span className="shrink-0 font-display">{m.size_gb} Go</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink/60">Aucun modèle GGUF détecté dans les dossiers habituels.</p>
            )}
          </div>

          <div className="rounded-3xl bg-cream p-5">
            <h3 className="font-display text-lg font-extrabold">Transcription (voix → texte)</h3>
            <ul className="mt-2 space-y-1.5 text-sm font-semibold text-ink/75">
              <li>faster-whisper : {tr.faster_whisper_installed ? "installé" : "absent"}</li>
              <li>openai-whisper : {tr.openai_whisper_installed ? "installé" : "absent"}</li>
              <li>yt-dlp : {tr.yt_dlp_installed ? "installé" : "absent"}</li>
              <li>ffmpeg : {tr.ffmpeg ? <span className="font-mono text-[12.5px]">{tr.ffmpeg}</span> : "absent"}</li>
              <li>Modèle configuré : <span className="font-mono text-[12.5px]">{tr.configured_model}</span></li>
            </ul>
            {(tr.whisper_cache_files || []).length > 0 && <p className="mt-2 text-sm text-ink/60">Cache local : {tr.whisper_cache_files.join(", ")}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="whisper-size">Taille du modèle Whisper</label>
              <select id="whisper-size" className="field !w-auto flex-1" value={whisperModel} onChange={(e) => setWhisperModel(e.target.value)}>
                <option value="large-v3-turbo">large-v3-turbo (recommandé, rapide et précis)</option>
                <option value="medium">medium (plus léger)</option>
                <option value="small">small (test rapide, moins précis)</option>
              </select>
              <button className="btn-green" disabled={dlState?.state === "downloading"} onClick={downloadWhisper}>
                {dlState?.state === "downloading" ? "Téléchargement…" : "Télécharger dans l’app"}
              </button>
            </div>
            {dlState?.message && <p className="pop-in mt-2 text-sm font-bold text-ink/70">{dlState.message}</p>}
            <p className="mt-2 text-sm text-ink/55">Si un modèle est déjà sur la machine, Lock-in Box le détecte ci-dessus et n’a rien à télécharger.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
