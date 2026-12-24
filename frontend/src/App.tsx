import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  fmtDuration,
  isValidYoutubeUrl,
  type Course,
  type CourseDetail,
  type Lesson,
  type ModelsStatus,
  type ProviderConfig,
  type ProviderEndpoint,
  type RoleKey,
  type TodayPayload,
  type WhisperDownloadState,
  type YoutubePreview,
} from "./api";
import { ErrorBanner, friendlyMessage, Icon, SafeMarkdown, Select, Spinner, StatusChip, ToastProvider, useToast } from "./components";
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

const INTEGRATED = new Set(["failover", "omniroute", "omniroute-vision", "freellmapi"]);

function parseHash(): View {
  const hash = window.location.hash.replace(/^#\/?/, "");
  if (!hash) return { name: "home" };
  if (hash === "settings") return { name: "settings" };
  const lessonMatch = hash.match(/^courses\/([\w-]+)\/lessons\/([\w-]+)$/);
  if (lessonMatch) return { name: "lesson", courseId: lessonMatch[1], lessonId: lessonMatch[2] };
  const courseMatch = hash.match(/^courses\/([\w-]+)$/);
  if (courseMatch) return { name: "course", id: courseMatch[1] };
  return { name: "home" };
}

function viewToHash(view: View): string {
  if (view.name === "settings") return "#/settings";
  if (view.name === "course") return `#/courses/${view.id}`;
  if (view.name === "lesson") return `#/courses/${view.courseId}/lessons/${view.lessonId}`;
  return "#/";
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}

function Shell() {
  const [view, setView] = useState<View>(() => parseHash());
  const [theme, setTheme] = useState<"dark" | "light">(() =>
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );

  const setThemeMode = (next: "dark" | "light") => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      window.localStorage.setItem("lockin-theme", next);
    } catch {
      /* stockage indisponible : le choix reste pour la session */
    }
  };

  const navigate = useCallback((next: View) => {
    setView(next);
    const targetHash = viewToHash(next);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    const onHash = () => setView(parseHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b-2 border-ink/10 bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-3 sm:px-6">
          <button className="flex min-h-[56px] items-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-lock-deep" onClick={() => navigate({ name: "home" })} aria-label="LOCK-IN — accueil">
            <img src="/logo-lockin.svg" alt="" className="logo-svg h-11 w-auto sm:h-14" />
          </button>
          <div className="ml-1 flex shrink-0 items-center rounded-full border-2 border-ink/15 bg-cream p-1" role="group" aria-label="Thème d'affichage">
            <button type="button" onClick={() => setThemeMode("light")} aria-pressed={theme === "light"} className={`flex min-h-[40px] items-center rounded-full px-3 text-sm font-extrabold transition-colors ${theme === "light" ? "bg-ink text-paper" : "text-ink/65 hover:text-ink"}`}>
              Clair
            </button>
            <button type="button" onClick={() => setThemeMode("dark")} aria-pressed={theme === "dark"} className={`flex min-h-[40px] items-center rounded-full px-3 text-sm font-extrabold transition-colors ${theme === "dark" ? "bg-ink text-paper" : "text-ink/65 hover:text-ink"}`}>
              Sombre
            </button>
          </div>
          <nav className="ml-auto flex items-center gap-1.5" aria-label="Navigation principale">
            <button className={view.name === "settings" ? "btn-ghost" : "btn-green !min-h-[44px] !px-4 !py-2 text-sm"} onClick={() => navigate({ name: "home" })}>
              <Icon name="home" size={18} /> <span className="hidden sm:inline">Cours</span>
            </button>
            <button className={view.name === "settings" ? "btn-green !min-h-[44px] !px-4 !py-2 text-sm" : "btn-ghost"} onClick={() => navigate({ name: "settings" })}>
              <Icon name="gear" size={18} /> <span className="hidden sm:inline">Réglages</span>
            </button>
          </nav>
        </div>
      </header>
      <main>
        {view.name === "home" && <HomeView onOpenCourse={(id) => navigate({ name: "course", id })} />}
        {view.name === "course" && (
          <CourseView
            key={view.id}
            courseId={view.id}
            onBack={() => navigate({ name: "home" })}
            onOpenLesson={(lessonId, sourceUrl) => navigate({ name: "lesson", courseId: view.id, lessonId, sourceUrl })}
          />
        )}
        {view.name === "lesson" && (
          <LessonView
            key={view.lessonId}
            lessonId={view.lessonId}
            courseId={view.courseId}
            sourceUrl={view.sourceUrl}
            onBack={() => navigate({ name: "course", id: view.courseId })}
            onOpenLesson={(lessonId) => navigate({ name: "lesson", courseId: view.courseId, lessonId, sourceUrl: view.sourceUrl })}
          />
        )}
        {view.name === "settings" && <SettingsView />}
      </main>
      <footer className="mt-16 overflow-hidden border-t-2 border-ink/10">
        <p className="mx-auto max-w-6xl px-4 pt-6 text-sm font-semibold text-ink/70 sm:px-6">LOCK-IN · tout reste sur ton ordinateur.</p>
        <div aria-hidden="true" className="pointer-events-none mt-1 select-none text-center font-display text-[clamp(84px,17vw,240px)] leading-[0.78] tracking-tight text-ink/10">
          <span className="block translate-y-[24%]">LOCK-IN</span>
        </div>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ Home */

function HomeView({ onOpenCourse }: { onOpenCourse: (id: string) => void }) {
  const [courses, setCourses] = useState<Course[]>([]);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [days, setDays] = useState("30");
  const [language, setLanguage] = useState("fr");
  const [preview, setPreview] = useState<YoutubePreview | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [busy, setBusy] = useState("");
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      setCourses(await api.listCourses());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur de chargement.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const urlTrimmed = url.trim();
  const urlValid = urlTrimmed.length > 0 && isValidYoutubeUrl(urlTrimmed);

  const onUrlChange = (value: string) => {
    setUrl(value);
    if (preview) setPreview(null);
    if (error) setError("");
  };

  const doPreview = async () => {
    if (!urlValid) {
      setError("Colle un lien YouTube valide (youtube.com ou youtu.be).");
      return;
    }
    setBusy("preview");
    setError("");
    setPreview(null);
    try {
      setPreview(await api.previewYoutube(urlTrimmed));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  const createFromYoutube = async () => {
    if (!urlValid) {
      setError("Colle un lien YouTube valide (youtube.com ou youtu.be).");
      return;
    }
    setBusy("create");
    setError("");
    try {
      const course = await api.createYoutube({
        url: urlTrimmed,
        target_days: days ? Number(days) : null,
        language,
        auto_process: true,
      });
      toast.success("Cours créé — traitement lancé.");
      onOpenCourse(course.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  const createFromPdf = async () => {
    if (!pdfFile) {
      setError("Choisis un fichier PDF.");
      return;
    }
    setBusy("pdf");
    setError("");
    try {
      const course = await api.createPdf(pdfFile, days ? Number(days) : undefined, language);
      toast.success("Cours PDF créé.");
      onOpenCourse(course.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <ErrorBanner message={error} />
      <section className="pop-in grid items-center gap-10 lg:grid-cols-[1fr_1fr]">
        <div>
          <h1 className="font-display text-5xl font-black leading-[1.02] tracking-tight sm:text-6xl">
            Une longue vidéo.<br /><span className="text-lock-deep">Un cours à faire.</span>
          </h1>
          <p className="mt-5 max-w-md text-lg leading-relaxed text-ink/70">
            Colle un lien ou dépose un PDF : Lockin le découpe en leçons courtes, jour par jour, et tu les enchaînes sans interruption.
          </p>
          <ul className="mt-6 space-y-2.5 text-sm font-semibold text-ink/75">
            <li className="flex items-center gap-2.5"><span className="text-lock-deep"><Icon name="lock" size={18} /></span> 100 % local — tes cours restent sur ton ordinateur</li>
            <li className="flex items-center gap-2.5"><span className="text-lock-deep"><Icon name="target" size={18} /></span> Un plan jour par jour, sans te perdre</li>
            <li className="flex items-center gap-2.5"><span className="text-lock-deep"><Icon name="play" size={18} /></span> Reprends exactement où tu t’étais arrêté</li>
          </ul>
        </div>

        <div className="card p-6">
          <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="yt-url">Lien YouTube</label>
          <input
            id="yt-url"
            className="field mt-1.5"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            inputMode="url"
            aria-invalid={urlTrimmed.length > 0 && !urlValid}
          />
          {urlTrimmed.length > 0 && !urlValid && (
            <p className="mt-1.5 text-sm font-semibold text-berry-dark">Attendu : un lien youtube.com ou youtu.be.</p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="yt-days">Jours</label>
              <input id="yt-days" className="field mt-1.5" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
            <div>
              <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="yt-lang">Langue</label>
              <Select id="yt-lang" className="mt-1.5" value={language} onChange={(v) => setLanguage(v)} options={LANGS.map((l) => ({ value: l.code, label: l.label }))} ariaLabel="Langue" />
            </div>
          </div>

          {preview && (
            <div className="pop-in mt-4 rounded-2xl bg-cream p-4 text-sm">
              <p className="font-display font-extrabold">{preview.title}</p>
              <p className="mt-0.5 text-ink/75">
                {fmtDuration(preview.duration)} · {(preview.parts || []).length} parties
                {preview.captions ? ` · sous-titres ${preview.captions.language}${preview.captions.automatic ? " (auto)" : ""}` : " · pas de sous-titres"}
              </p>
            </div>
          )}

          <div className="mt-5 flex items-center gap-3">
            <button className="btn-green flex-1" disabled={!urlValid || busy !== ""} onClick={createFromYoutube}>
              {busy === "create" ? <Spinner size={18} /> : <Icon name="play" size={18} />} {busy === "create" ? "Création…" : "Transformer"}
            </button>
            <button className="btn-ghost" disabled={!urlValid || busy !== ""} onClick={doPreview}>
              {busy === "preview" ? <Spinner size={18} /> : null} Vérifier
            </button>
          </div>

          <details className="mt-6">
            <summary className="cursor-pointer text-sm font-extrabold uppercase tracking-wide text-ink/70">Ou transformer un document PDF</summary>
            <div className="mt-4">
              <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="pdf-file">Document PDF</label>
              <input
                id="pdf-file"
                type="file"
                accept="application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                className="field mt-1.5 file:mr-3 file:rounded-lg file:border-0 file:bg-ink file:px-3 file:py-1.5 file:font-display file:font-bold file:text-paper"
              />
              <button className="btn-white mt-3 w-full" disabled={!pdfFile || busy !== ""} onClick={createFromPdf}>
                {busy === "pdf" ? <Spinner size={18} /> : <Icon name="upload" size={18} />} {busy === "pdf" ? "Lecture…" : "Transformer le PDF"}
              </button>
            </div>
          </details>
        </div>
      </section>

      <section className="mt-14" aria-label="Mes cours">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-3xl font-black">Mes cours</h2>
          <button className="btn-ghost !px-2" onClick={load} aria-label="Actualiser"><Icon name="refresh" size={18} /></button>
        </div>
        {courses.length === 0 ? (
          <div className="card mt-5 p-10 text-center">
            <img src="/logo-lockin.svg" alt="" className="logo-svg mx-auto h-10 w-auto opacity-25" />
            <p className="mt-3 font-semibold text-ink/70">Aucun cours. Colle un lien pour commencer.</p>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course) => {
              const pct = course.lessons_total ? Math.round((course.lessons_done / course.lessons_total) * 100) : 0;
              return (
                <article key={course.id} className="card pop-in flex flex-col p-5">
                  <div className="flex items-start justify-between gap-2">
                    <StatusChip status={course.status} />
                    <span className="rounded-full bg-ink/10 px-2.5 py-1 text-xs font-extrabold uppercase text-ink/80">{course.kind === "pdf" ? "PDF" : "YouTube"}</span>
                  </div>
                  <h3 className="mt-3 line-clamp-2 font-display text-xl font-extrabold leading-snug">{course.title}</h3>
                  <p className="mt-1 text-sm font-semibold text-ink/70">{course.lessons_done}/{course.lessons_total} leçons · {pct} %</p>
                  <div className="mt-3 h-3.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progression du cours">
                    <div className="h-full rounded-full bg-lock-deep transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  <button className="btn-green mt-5 w-full" onClick={() => onOpenCourse(course.id)}>Ouvrir</button>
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

function CourseView({ courseId, onBack, onOpenLesson }: { courseId: string; onBack: () => void; onOpenLesson: (lessonId: string, sourceUrl?: string | null) => void }) {
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [today, setToday] = useState<TodayPayload | null>(null);
  const [error, setError] = useState("");
  const [targetDays, setTargetDays] = useState("");
  const [dailyMinutes, setDailyMinutes] = useState("");
  const [saved, setSaved] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [openParts, setOpenParts] = useState<Set<string> | null>(null);
  const syncedRef = useRef(false);
  const prevStatus = useRef<string | null>(null);
  const toast = useToast();

  const load = useCallback(async () => {
    try {
      const [c, t] = await Promise.all([api.getCourse(courseId), api.getToday(courseId).catch(() => null)]);
      setCourse(c);
      setToday(t);
      if (!syncedRef.current) {
        setTargetDays(c.target_days ? String(c.target_days) : "");
        setDailyMinutes(c.daily_minutes ? String(c.daily_minutes) : "");
        syncedRef.current = true;
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur de chargement.");
    }
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (course?.status !== "processing") return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [course?.status, load]);

  useEffect(() => {
    const prev = prevStatus.current;
    const cur = course?.status;
    if (prev === "processing" && cur && cur !== "processing") {
      if (cur === "ready") toast.success("Cours entièrement prêt — toutes les parties sont terminées.");
      else if (cur === "partial") toast.info("Traitement terminé en partie — relance pour finir le reste.");
      else if (cur === "failed") toast.error(friendlyMessage(course?.error || "") || "Le traitement s’est arrêté. Relance pour réessayer.");
    }
    if (cur) prevStatus.current = cur;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course?.status]);

  const launch = async () => {
    setError("");
    setLaunching(true);
    try {
      await api.processCourse(courseId);
      toast.info("Traitement lancé — la progression s’affiche ci-dessous.");
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setLaunching(false);
    }
  };

  const cancel = async () => {
    setError("");
    setCancelling(true);
    try {
      await api.cancelCourse(courseId);
      toast.info("Arrêt demandé — le traitement s’interrompra après l’étape en cours.");
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setCancelling(false);
    }
  };

  const savePlan = async () => {
    setError("");
    setSaved(false);
    setSaving(true);
    try {
      await api.updatePlan(courseId, {
        target_days: targetDays ? Number(targetDays) : null,
        daily_minutes: dailyMinutes ? Number(dailyMinutes) : null,
      });
      setSaved(true);
      toast.success("Planning recalculé.");
      window.setTimeout(() => setSaved(false), 3000);
      await load();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.deleteCourse(courseId);
      toast.info("Cours supprimé.");
      onBack();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    }
  };

  if (!course) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="flex items-center justify-center gap-3 font-display text-xl font-bold text-ink/70"><Spinner size={26} /> Chargement…</p>}
        <button className="btn-white mt-6" onClick={onBack}><Icon name="back" /> Retour</button>
      </div>
    );
  }

  const lessons: Lesson[] = course.lessons || [];
  const parts = course.parts || [];
  const logs = course.logs || [];
  const planDays = course.plan_days || {};
  const partGroups: { key: string; idx: number; title: string; status: string; error: string | null; items: Lesson[] }[] = [];
  const groupByKey = new Map<string, (typeof partGroups)[number]>();
  for (const part of parts) {
    const g = { key: part.id, idx: part.idx, title: part.title, status: part.status, error: part.error ?? null, items: [] as Lesson[] };
    groupByKey.set(g.key, g);
    partGroups.push(g);
  }
  for (const lesson of lessons) {
    const key = lesson.part_id || `idx-${lesson.part_idx ?? 0}`;
    let g = groupByKey.get(key) || partGroups.find((x) => x.idx === lesson.part_idx);
    if (!g) {
      const part = parts.find((p) => p.id === lesson.part_id) || parts.find((p) => p.idx === lesson.part_idx);
      const idx = lesson.part_idx ?? (part ? part.idx : partGroups.length + 1);
      g = { key, idx, title: part ? part.title : `Partie ${idx}`, status: part?.status ?? "ready", error: part?.error ?? null, items: [] };
      groupByKey.set(key, g);
      partGroups.push(g);
    }
    g.items.push(lesson);
  }
  const nextLesson = lessons.find((l) => !l.completed_at);
  const nextGroupKey = nextLesson ? nextLesson.part_id || `idx-${nextLesson.part_idx ?? 0}` : null;
  const defaultOpenKey = nextGroupKey ?? partGroups[partGroups.length - 1]?.key ?? null;
  const isGroupOpen = (key: string) => (openParts ? openParts.has(key) : key === defaultOpenKey);
  const toggleGroup = (key: string) => {
    setOpenParts((prev) => {
      const cur = new Set<string>(prev ?? (defaultOpenKey ? [defaultOpenKey] : []));
      if (cur.has(key)) cur.delete(key);
      else cur.add(key);
      return cur;
    });
  };
  const jumpToCurrent = () => {
    if (!nextLesson || !nextGroupKey) return;
    setOpenParts((prev) => {
      const cur = new Set<string>(prev ?? []);
      cur.add(nextGroupKey);
      return cur;
    });
    window.setTimeout(() => {
      document.getElementById(`lesson-card-${nextLesson.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  };
  const doneCount = lessons.filter((l) => l.completed_at).length;
  const pct = lessons.length ? Math.round((doneCount / lessons.length) * 100) : 0;
  const partsReady = parts.filter((p) => p.status === "ready").length;
  const partsPct = parts.length ? Math.round((partsReady * 100) / parts.length) : 0;
  const currentPart = parts.find((p) => p.status === "processing") || parts.find((p) => p.status === "pending");
  const lastLogMsg = logs.length ? logs[logs.length - 1].message : "";
  const stepLabel = /[Tt]ranscription|[Ww]hisper/.test(lastLogMsg)
    ? "écoute de la vidéo"
    : /[Cc]apture|[Cc]lip|extraits vidéo/.test(lastLogMsg)
      ? "récupération des images et extraits"
      : /leçon/.test(lastLogMsg)
        ? "rédaction des leçons"
        : /sous-titres/.test(lastLogMsg)
          ? "récupération des paroles"
          : /[Tt]éléchargement/.test(lastLogMsg)
            ? "récupération de l’audio"
            : "traitement";
  const statusSentence =
    course.status === "ready"
      ? "Cours entièrement prêt — toutes les parties sont terminées."
      : course.status === "processing"
        ? `Traitement en cours — partie ${currentPart ? currentPart.idx : "…"} sur ${parts.length} : ${stepLabel}…`
        : course.status === "partial"
          ? `Traitement arrêté en cours de route — ${partsReady} partie(s) prête(s) sur ${parts.length}. Relance pour terminer le reste.`
          : course.status === "failed"
            ? "Le traitement s’est arrêté. Relance pour réessayer les parties en échec."
            : "Prêt à être traité.";
  const showLogs = logs.length > 0 && (course.status === "processing" || course.status === "partial" || course.status === "failed");

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <button className="btn-ghost -ml-4" onClick={onBack}><Icon name="back" /> Cours</button>
      <ErrorBanner message={error} />

      <div className="pop-in flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={course.status} />
            {course.target_days && <span className="rounded-full bg-grape/15 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-grape">{course.target_days} jours</span>}
          </div>
          <h1 className="mt-2 font-display text-4xl font-black leading-tight">{course.title}</h1>
          {course.source_url && (
            <a className="mt-1 inline-block font-bold text-lock-deep underline decoration-2 underline-offset-4" href={course.source_url} target="_blank" rel="noreferrer">Vidéo d’origine</a>
          )}
          {course.error && <p className="mt-3 rounded-2xl border-2 border-ink/10 bg-cream p-4 font-semibold text-ink">{friendlyMessage(course.error)}</p>}
        </div>
        <div className="flex items-center gap-2">
          {confirmDelete ? (
            <>
              <button className="btn-white !min-h-[44px] !py-2 text-sm" onClick={() => setConfirmDelete(false)}>Annuler</button>
              <button className="btn-danger !min-h-[44px] !py-2 text-sm" onClick={remove}>Confirmer</button>
            </>
          ) : (
            <button className="btn-ghost !text-berry-dark" onClick={() => setConfirmDelete(true)} aria-label="Supprimer le cours">
              <Icon name="trash" size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="card mt-5 flex flex-wrap items-center gap-4 p-5">
        <div className="min-w-[220px] flex-1">
          <div className="flex justify-between font-display text-sm font-extrabold"><span>{doneCount}/{lessons.length} leçons</span><span>{pct} %</span></div>
          <div className="mt-2 h-4 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-lock-deep transition-all" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-sm font-semibold text-ink/70">{partsReady}/{parts.length} parties terminées</p>
          <p className="mt-1 font-display font-extrabold">{statusSentence}</p>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={partsPct} aria-valuemin={0} aria-valuemax={100} aria-label="Progression du traitement">
            <div className="h-full rounded-full bg-lock-deep transition-all" style={{ width: `${partsPct}%` }} />
          </div>
          {course.status === "processing" && (() => {
            const lastAt = logs.length ? new Date(logs[logs.length - 1].created_at).getTime() : NaN;
            const stale = Number.isFinite(lastAt) && Date.now() - lastAt > 180_000;
            return stale ? (
              <div className="pop-in mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-berry/15 p-3">
                <p className="font-semibold">Aucun progrès depuis 3 minutes — le traitement semble interrompu.</p>
                <button className="btn-green !min-h-[44px] !py-2" disabled={launching} onClick={launch}>
                  {launching ? <Spinner size={18} /> : null} Relancer
                </button>
              </div>
            ) : null;
          })()}
        </div>
        {course.status !== "processing" ? (
          <button className="btn-green" disabled={launching} onClick={launch}>
            {launching ? <Spinner size={18} /> : <Icon name="play" size={18} />} {launching ? "Lancement…" : lessons.length ? "Continuer le traitement" : "Traiter"}
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-2xl bg-sun/30 px-4 py-3 font-display font-extrabold">
              <Spinner size={20} /> En cours…
            </span>
            <button className="btn-white !min-h-[44px]" disabled={cancelling} onClick={cancel}>
              {cancelling ? <Spinner size={16} /> : <Icon name="stop" size={16} />} Arrêter
            </button>
          </div>
        )}
      </div>

      {showLogs && (
        <details className="card mt-4 p-4">
          <summary className="cursor-pointer font-display font-extrabold">Détails du traitement</summary>
          <p className="mt-1 text-sm font-semibold text-ink/65">Chaque étape, si tu veux vérifier ce qui se passe.</p>
          <ol className="mt-2 max-h-56 space-y-1 overflow-auto rounded-2xl bg-ink/[0.04] p-3 font-mono text-[13px]">
            {logs.slice(-50).map((line, i) => (
              <li key={line.id ?? i} className={line.level === "error" ? "font-bold text-berry-dark" : line.level === "warn" ? "text-ink" : "text-ink/80"}>
                {line.level === "error" ? friendlyMessage(line.message) : line.message}
              </li>
            ))}
          </ol>
        </details>
      )}

      {course.outline && (
        <details className="card mt-4 p-5">
          <summary className="cursor-pointer font-display text-xl font-extrabold">Plan du cours</summary>
          <SafeMarkdown text={course.outline} className="mt-3 text-ink/85" />
        </details>
      )}

      {today && today.lessons && today.lessons.length > 0 && (
        <section className="card pop-in mt-6 border-lock/40 bg-lock/5 p-6" aria-label="Session du jour">
          <h2 className="font-display text-2xl font-extrabold">Aujourd’hui <span className="text-ink/65">· jour {today.day_number}/{today.days_needed} · ~{today.daily_budget} min</span></h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {today.lessons.map((lesson) => (
              <button key={lesson.id} onClick={() => onOpenLesson(lesson.id, course.source_url)} className="rounded-xl border-2 border-ink/10 bg-cream p-4 text-left transition-all hover:border-lock-deep">
                <span className="font-display text-lg font-extrabold leading-snug">{lesson.title}</span>
                <span className="mt-1 block text-sm font-semibold text-ink/70">{lesson.minutes} min{lesson.completed_at ? " · terminée" : ""}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <details className="card mt-6 p-5">
        <summary className="cursor-pointer font-display text-xl font-extrabold">Objectif et planning</summary>
        <div className="mt-4 max-w-md">
          <label className="block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="plan-days">En jours</label>
          <input id="plan-days" className="field mt-1.5" type="number" min={1} max={365} value={targetDays} onChange={(e) => setTargetDays(e.target.value)} placeholder="30" />
          <label className="mt-4 block text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor="plan-min">Min / jour</label>
          <input id="plan-min" className="field mt-1.5" type="number" min={10} max={480} value={dailyMinutes} onChange={(e) => setDailyMinutes(e.target.value)} placeholder="Auto" />
          <button className="btn-green mt-4 w-full" disabled={saving} onClick={savePlan}>{saving ? <Spinner size={18} /> : null} Recalculer</button>
          {saved && <p className="pop-in mt-2 font-display font-bold text-lock-deep">Enregistré.</p>}
        </div>
      </details>

      <section className="mt-8" aria-label="Leçons du cours">
          <h2 className="font-display text-2xl font-extrabold">Parcours</h2>
          {lessons.length === 0 ? (
            <div className="card mt-4 p-8 text-center">
              <img src="/logo-lockin.svg" alt="" className="logo-svg mx-auto h-10 w-auto opacity-25" />
              <p className="mt-3 font-semibold text-ink/70">{course.status === "processing" ? "Première partie en traitement…" : "Aucune leçon pour le moment."}</p>
              {course.status !== "processing" && <button className="btn-green mt-4" onClick={launch}><Icon name="play" size={18} /> Traiter</button>}
            </div>
          ) : (
            <div className="mt-4">
              {nextLesson && (
                <button className="btn-white mb-4 !min-h-[44px]" onClick={jumpToCurrent}>
                  <Icon name="play" size={18} /> Aller à ma leçon en cours
                </button>
              )}
              <div className="relative space-y-3">
                <span aria-hidden="true" className="absolute bottom-5 left-[37px] top-5 w-[3px] rounded-full bg-ink/15" />
                {partGroups.map((group) => {
                  const open = isGroupOpen(group.key);
                  const totalMin = group.items.reduce((s, l) => s + (l.minutes || 0), 0);
                  const doneInGroup = group.items.filter((l) => l.completed_at).length;
                  const groupDone = group.items.length > 0 ? doneInGroup === group.items.length : group.status === "ready";
                  const groupState =
                    group.items.length === 0
                      ? group.status === "failed"
                        ? "À réessayer"
                        : group.status === "processing"
                          ? "En cours"
                          : "En attente"
                      : groupDone
                        ? "Terminé"
                        : doneInGroup > 0 || group.key === defaultOpenKey
                          ? "En cours"
                          : group.status === "ready"
                            ? "Prête"
                            : "À venir";
                  return (
                    <div key={group.key} className="card pop-in relative z-10 p-4">
                      <button type="button" className="flex min-h-[44px] w-full items-center gap-3 text-left" aria-expanded={open} aria-controls={`part-lessons-${group.key}`} onClick={() => toggleGroup(group.key)}>
                        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[3px] border-ink/25 font-display text-lg font-black ${groupDone ? "bg-ink text-paper" : "bg-sun"} ${group.key === nextGroupKey ? "ring-4 ring-white/30" : ""}`}>
                          {groupDone ? <Icon name="check" size={20} /> : group.idx}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-display text-lg font-extrabold leading-snug">Partie {group.idx} — {group.title}</span>
                          <span className="block text-sm font-semibold text-ink/70">{group.items.length > 0 ? <>{group.items.length} leçon{group.items.length > 1 ? "s" : ""} · ~{totalMin} min · {groupState}</> : groupState}</span>
                        </span>
                        <span aria-hidden="true" className={`shrink-0 text-ink/70 transition-transform ${open ? "rotate-180" : ""}`}><Icon name="chevronDown" size={22} /></span>
                      </button>
                      {open && (
                        <div id={`part-lessons-${group.key}`} className="mt-3 space-y-2.5">
                          {group.items.length === 0 && (
                            <div className="rounded-2xl bg-cream p-4">
                              {group.status === "failed" ? (
                                <>
                                  <p className="font-semibold text-ink/80">{friendlyMessage(group.error || "") || "Cette partie n’a pas pu être traitée."}</p>
                                  {course.status !== "processing" && (
                                    <button className="btn-white mt-2 !min-h-[44px] !py-1.5 text-sm" disabled={launching} onClick={launch}>
                                      {launching ? <Spinner size={16} /> : <Icon name="play" size={16} />} Réessayer
                                    </button>
                                  )}
                                </>
                              ) : (
                                <p className="font-semibold text-ink/70">{group.status === "processing" ? "Traitement de cette partie en cours…" : "Cette partie n’a pas encore été traitée."}</p>
                              )}
                            </div>
                          )}
                          {group.items.map((lesson) => {
                            const isNext = !!nextLesson && lesson.id === nextLesson.id;
                            return (
                              <button key={lesson.id} id={`lesson-card-${lesson.id}`} onClick={() => onOpenLesson(lesson.id, course.source_url)} className="card flex w-full items-center gap-3 p-4 text-left transition-all hover:-translate-y-0.5" style={{ boxShadow: "0 4px 0 rgba(32,36,46,0.12)" }}>
                                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${lesson.completed_at ? "bg-ink text-paper" : isNext ? "bg-sun text-ink" : "bg-cream text-ink/75"}`}>
                                  {lesson.completed_at ? <Icon name="check" size={22} /> : <Icon name="play" size={20} />}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate font-display text-lg font-extrabold leading-snug">{lesson.title}</span>
                                  <span className="block text-sm font-semibold text-ink/70">{lesson.kind === "remediation" ? "Mini-leçon · " : ""}Jour {planDays[lesson.id] ?? lesson.day_number ?? 1} · {lesson.minutes} min{isNext ? " · À continuer" : ""}</span>
                                </span>
                                <span className="shrink-0 text-ink/60"><Icon name="arrowRight" size={20} /></span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
    </div>
  );
}

/* --------------------------------------------------------------- Settings */

function SettingsView() {
  const [config, setConfig] = useState<ProviderConfig | null>(null);
  const [status, setStatus] = useState<ModelsStatus | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [tests, setTests] = useState<Record<string, string>>({});
  const [whisperModel, setWhisperModel] = useState("large-v3-turbo");
  const [dlState, setDlState] = useState<WhisperDownloadState | null>(null);
  const toast = useToast();
  const prevDlState = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cfg, mdl] = await Promise.all([api.getProviders(), api.modelsStatus()]);
      setConfig(cfg);
      setStatus(mdl);
      setDlState(mdl.whisper_download);
      prevDlState.current = mdl.whisper_download.state;
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur de chargement.");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (dlState?.state !== "downloading") return;
    let active = true;
    const t = window.setInterval(async () => {
      const s = await api.whisperDownloadStatus().catch(() => null);
      if (!active || !s) return;
      setDlState(s);
      if (prevDlState.current === "downloading" && s.state !== "downloading") {
        if (s.state === "ready") toast.success("Modèle audio téléchargé.");
        else if (s.state === "failed") toast.error(s.message || "Échec du téléchargement.");
        load();
      }
      prevDlState.current = s.state;
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dlState?.state, load]);

  if (!config) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="font-display text-xl font-bold text-ink/70">Chargement…</p>}
      </div>
    );
  }

  const endpoints = config.endpoints || [];
  const roles = config.roles;
  const roleLabels: Record<RoleKey, string> = {
    structuring: "Leçons",
    synthesis: "Plan global",
    tutor: "Tuteur",
    vision: "Analyse d’images",
  };
  const byId = new Map((status?.providers || []).map((p) => [p.id, p]));
  const onlineCount = (status?.providers || []).filter((p) => p.ok).length;

  const setEndpoint = (id: string, field: keyof ProviderEndpoint, value: string) => {
    setMsg("");
    setConfig((c) => (c ? { ...c, endpoints: c.endpoints.map((e) => (e.id === id ? { ...e, [field]: value } : e)) } : c));
  };

  const save = async () => {
    setError("");
    setMsg("");
    try {
      setConfig(await api.putProviders(config));
      setMsg("Réglages enregistrés.");
      toast.success("Réglages enregistrés.");
    } catch (e: unknown) {
      const text = e instanceof Error ? e.message : "Erreur.";
      setError(text);
      toast.error(text);
    }
  };

  const test = async (id: string) => {
    setTests((t) => ({ ...t, [id]: "Test en cours…" }));
    try {
      const res = await api.testProvider(id);
      setTests((t) => ({ ...t, [id]: res.ok ? "Connexion réussie." : `Échec : ${res.message}` }));
      if (res.ok) toast.success("Connexion réussie.");
      else toast.error(`Connexion échouée : ${res.message}`);
    } catch (e: unknown) {
      const text = e instanceof Error ? e.message : "Erreur.";
      setTests((t) => ({ ...t, [id]: text }));
      toast.error(text);
    }
  };

  const downloadWhisper = async () => {
    setError("");
    try {
      const next = await api.whisperDownload(whisperModel);
      prevDlState.current = next.state;
      setDlState(next);
      toast.info("Téléchargement lancé…");
    } catch (e: unknown) {
      const text = e instanceof Error ? e.message : "Erreur.";
      setError(text);
      toast.error(text);
    }
  };

  const tr = status?.transcription;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-4xl font-black">Réglages</h1>
      <ErrorBanner message={error} />
      {msg && <p className="pop-in mb-5 rounded-2xl bg-lock/15 px-4 py-3 font-display font-extrabold text-lock-deep">{msg}</p>}

      <section className="card p-6" aria-label="Services d’assistant">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-extrabold">Assistant de création</h2>
            <p className="mt-1 text-sm font-semibold text-ink/70">
              {onlineCount > 0 ? `${onlineCount} service(s) disponible(s) sur ton ordinateur.` : "Aucun service détecté pour le moment."}
            </p>
          </div>
          <button className="btn-white !min-h-[44px]" onClick={load}>
            <Icon name="refresh" size={18} /> Actualiser
          </button>
        </div>

        <details className="mt-5 rounded-2xl border-2 border-ink/10 bg-cream/40 p-4">
          <summary className="cursor-pointer font-display font-extrabold">Options avancées</summary>
          <div className="mt-4 space-y-3">
            {endpoints.map((ep) => {
              const st = byId.get(ep.id);
              const integrated = INTEGRATED.has(ep.id);
              const modelOptions = [...new Set([ep.model || "", ...(st?.models || [])].filter(Boolean))];
              return (
                <div key={ep.id} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-ink/10 bg-cream p-3.5">
                  <span className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink/25 ${st?.ok ? "bg-lock-deep" : "bg-ink/30"}`} aria-label={st?.ok ? "En ligne" : "Hors ligne"} />
                  <div className="min-w-[180px] flex-1">
                    <p className="font-display font-extrabold leading-tight">{ep.name}</p>
                    <p className="font-mono text-[12px] text-ink/65">{ep.base_url}</p>
                  </div>
                  <label className="sr-only" htmlFor={`model-${ep.id}`}>Modèle {ep.name}</label>
                  <Select id={`model-${ep.id}`} className="min-w-[180px] flex-1" value={ep.model || ""} onChange={(v) => setEndpoint(ep.id, "model", v)} options={modelOptions.length ? modelOptions.map((m) => ({ value: m, label: m })) : [{ value: "", label: "Modèle…" }]} ariaLabel={`Modèle ${ep.name}`} />
                  <button className="btn-white !min-h-[44px] !py-2 text-sm" onClick={() => test(ep.id)}>Tester</button>
                  {tests[ep.id] && <p className="w-full text-sm font-bold text-ink/75">{tests[ep.id]}</p>}
                  {!integrated && (
                    <div className="grid w-full gap-2 pt-1 sm:grid-cols-3">
                      <input aria-label="Nom" className="field !py-2" value={ep.name} onChange={(e) => setEndpoint(ep.id, "name", e.target.value)} />
                      <input aria-label="Adresse" className="field !py-2 font-mono text-sm" value={ep.base_url} onChange={(e) => setEndpoint(ep.id, "base_url", e.target.value)} placeholder="https://…/v1" />
                      <input aria-label="Clé" className="field !py-2 font-mono text-sm" type="password" autoComplete="off" value={ep.api_key || ""} onChange={(e) => setEndpoint(ep.id, "api_key", e.target.value)} placeholder={ep.api_key_hint ? `Clé enregistrée (${ep.api_key_hint})` : "Clé d’accès"} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.entries(roleLabels) as Array<[RoleKey, string]>).map(([role, label]) => (
              <div key={role}>
                <label className="text-sm font-extrabold uppercase tracking-wide text-ink/75" htmlFor={`role-${role}`}>{label}</label>
                <Select id={`role-${role}`} className="mt-1" value={roles[role] || ""} onChange={(v) => { setMsg(""); setConfig((c) => (c ? { ...c, roles: { ...c.roles, [role]: v } } : c)); }} options={endpoints.map((ep) => ({ value: ep.id, label: ep.name }))} ariaLabel={label} />
              </div>
            ))}
          </div>
          <button className="btn-green mt-6" onClick={save}>Enregistrer</button>
        </details>
      </section>

      <section className="card mt-6 flex flex-wrap items-center gap-3 p-5" aria-label="Écoute et transcription">
        <div className="min-w-[200px] flex-1">
          <h2 className="font-display text-xl font-extrabold">Écoute audio</h2>
          {tr?.ready ? (
            <p className="text-sm font-semibold text-ink/75">
              Outil de transcription prêt sur ton ordinateur — aucun téléchargement nécessaire.
            </p>
          ) : (
            <p className="text-sm font-semibold text-ink/75">
              Module d’écoute à installer{tr?.tools_ok ? "." : " (outils vidéo manquants sur ce poste)."}
            </p>
          )}
        </div>
        {!tr?.crisper?.available && (
          <>
            <label className="sr-only" htmlFor="whisper-size">Qualité d’écoute</label>
            <Select id="whisper-size" className="w-[220px] max-w-full" value={whisperModel} onChange={(v) => setWhisperModel(v)} options={[{ value: "large-v3-turbo", label: "Élevée (recommandée)" }, { value: "medium", label: "Équilibrée" }, { value: "small", label: "Rapide" }]} ariaLabel="Qualité d'écoute" />
            <button className="btn-green !py-2.5" disabled={dlState?.state === "downloading"} onClick={downloadWhisper}>
              {dlState?.state === "downloading" ? <Spinner size={18} /> : null} {dlState?.state === "downloading" ? "Téléchargement…" : "Télécharger"}
            </button>
          </>
        )}
        {dlState?.message && <p className="w-full text-sm font-bold text-ink/75">{dlState.message}</p>}
      </section>
    </div>
  );
}
