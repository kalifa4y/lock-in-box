import { useEffect, useState } from "react";
import { api, fmtTimestamp, type ChatTurn, type Lesson, type QuizAttemptResult, type SimplifyMode } from "./api";
import { ErrorBanner, Icon, PomodoroTimer, SafeMarkdown, Spinner, useToast } from "./components";

function youtubeBase(sourceUrl?: string | null): string | null {
  if (!sourceUrl) return null;
  const m = sourceUrl.match(/(?:v=|youtu\.be\/)([\w-]{6,})/);
  return m ? `https://www.youtube.com/watch?v=${m[1]}` : null;
}

export default function LessonView({
  lessonId,
  courseId,
  sourceUrl,
  onBack,
  onOpenLesson,
}: {
  lessonId: string;
  courseId: string;
  sourceUrl?: string | null;
  onBack: () => void;
  onOpenLesson: (id: string) => void;
}) {
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [siblings, setSiblings] = useState<Array<{ id: string; title: string }>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [quizResult, setQuizResult] = useState<(QuizAttemptResult & { score: number }) | null>(null);
  const [tutorText, setTutorText] = useState("");
  const [tutorMode, setTutorMode] = useState<SimplifyMode | "">("");
  const [chat, setChat] = useState<ChatTurn[]>([]);
  const [chatInput, setChatInput] = useState("");
  const toast = useToast();

  useEffect(() => {
    let active = true;
    setLesson(null);
    setError("");
    setAnswers({});
    setSubmitted(false);
    setQuizResult(null);
    setTutorText("");
    setTutorMode("");
    setChat([]);
    setChatInput("");
    Promise.all([api.getLesson(lessonId), api.getCourse(courseId).catch(() => null)])
      .then(([l, c]) => {
        if (!active) return;
        setLesson(l);
        if (c?.lessons) {
          setSiblings(c.lessons.map((x) => ({ id: x.id, title: x.title })));
        }
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Erreur de chargement.");
      });
    return () => {
      active = false;
    };
  }, [lessonId, courseId]);

  if (!lesson) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="flex items-center justify-center gap-3 font-display text-xl font-bold text-ink/70"><Spinner size={26} /> Ouverture…</p>}
        <button className="btn-white mt-6" onClick={onBack}><Icon name="back" /> Retour au cours</button>
      </div>
    );
  }

  const steps = lesson.steps || [];
  const doneSteps = lesson.done_steps || [];
  const allStepsDone = steps.length === 0 || steps.every((_, i) => doneSteps.includes(i));
  const base = youtubeBase(sourceUrl);
  const tsLink = (sec: number) => (base ? `${base}&t=${Math.round(sec)}s` : undefined);
  const curIdx = siblings.findIndex((s) => s.id === lesson.id);
  const prevLesson = curIdx > 0 ? siblings[curIdx - 1] : null;
  const nextLesson = curIdx >= 0 && curIdx < siblings.length - 1 ? siblings[curIdx + 1] : null;

  const toggleStep = async (index: number, done: boolean) => {
    try {
      setLesson(await api.updateStep(lesson.id, index, done));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Erreur.");
    }
  };

  const complete = async () => {
    try {
      setLesson(await api.completeLesson(lesson.id));
      toast.success("Leçon terminée.");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    }
  };

  const submitQuiz = async () => {
    const quiz = lesson.quiz || [];
    if (quiz.length === 0) return;
    const correct = quiz.filter((q, i) => answers[i] === q.answer_index).length;
    const score = Math.round((correct / quiz.length) * 100);
    setSubmitted(true);
    try {
      const result = await api.quizAttempt(lesson.id, score);
      setQuizResult({ ...result, score });
      if (score === 100) toast.success("Quiz réussi.");
      else if (result.needs_remediation) toast.info("Reprends ce point avec une mini-leçon plus simple.");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    }
  };

  const resetQuiz = () => {
    setAnswers({});
    setSubmitted(false);
    setQuizResult(null);
  };

  const simplify = async (mode: SimplifyMode) => {
    setBusy(mode);
    setError("");
    try {
      const res = await api.simplify(lesson.id, mode);
      setTutorText(res.text);
      setTutorMode(mode);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  const saveRemediation = async () => {
    setBusy("save");
    try {
      const labels: Record<string, string> = { simple: "version plus simple", detailed: "version détaillée", example: "autre exemple" };
      const created = await api.remediateText(lesson.id, `${lesson.title} — ${labels[tutorMode] || "adaptation"}`, tutorText);
      toast.success("Mini-leçon ajoutée.");
      onOpenLesson(created.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  const remediateNow = async () => {
    setBusy("remediate");
    setError("");
    try {
      const created = await api.remediate(lesson.id);
      toast.success("Mini-leçon prête.");
      onOpenLesson(created.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy("");
    }
  };

  const sendChat = async () => {
    const message = chatInput.trim();
    if (!message) return;
    const history = chat.slice(-8);
    setChatInput("");
    setChat((c) => [...c, { role: "user", text: message }]);
    setBusy("chat");
    try {
      const res = await api.chat(lesson.id, message, history);
      setChat((c) => [...c, { role: "tutor", text: res.answer }]);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Erreur.";
      setChat((c) => [...c, { role: "tutor", text: `Je n’arrive pas à répondre pour le moment : ${msg}` }]);
      toast.error("Le tuteur n’a pas répondu.");
    } finally {
      setBusy("");
    }
  };

  const quiz = lesson.quiz || [];
  const frames = lesson.frames || [];
  const clips = lesson.clips || [];
  const glossary = lesson.glossary || [];
  const modeLabels: Array<[SimplifyMode, string]> = [
    ["simple", "Plus simple"],
    ["detailed", "Plus détaillé"],
    ["example", "Autre exemple"],
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6">
      <button className="btn-ghost -ml-4" onClick={onBack}><Icon name="back" /> Retour au cours</button>
      <ErrorBanner message={error} />

      <div className="space-y-6">
        <div className="min-w-0">
          <div className="pop-in">
            <div className="flex flex-wrap items-center gap-2">
              {lesson.day_number && (
                <span className="rounded-full bg-grape/15 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-grape">Jour {lesson.day_number}</span>
              )}
              {lesson.kind === "remediation" && (
                <span className="rounded-full bg-sun/30 px-3 py-1 text-xs font-extrabold uppercase tracking-wide">Mini-leçon adaptée</span>
              )}
              <span className="rounded-full bg-ink/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink/75">{lesson.minutes} min estimées</span>
              {lesson.completed_at && (
                <span className="inline-flex items-center gap-1 rounded-full bg-lock/20 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-lock-deep"><Icon name="check" size={14} /> Terminée</span>
              )}
            </div>
            <h1 className="mt-3 font-display text-4xl font-black leading-tight">{lesson.title}</h1>
            {lesson.objective && (
              <div className="mt-4 rounded-3xl border-2 border-lock/30 bg-lock/10 p-5">
                <p className="text-xs font-extrabold uppercase tracking-widest text-lock-deep">Objectif de cette leçon</p>
                <SafeMarkdown text={lesson.objective} className="mt-1 text-lg font-semibold leading-relaxed" />
              </div>
            )}
          </div>

          {lesson.content && (
            <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Contenu de la leçon">
              <SafeMarkdown text={lesson.content} className="max-w-[72ch] text-[1.05rem] leading-relaxed text-ink/90" />
            </section>
          )}

          {clips.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Extraits vidéo">
              <h2 className="font-display text-2xl font-extrabold">Extraits</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {clips.map((clip, i) => (
                  <figure key={clip.name || i} className="overflow-hidden rounded-2xl border-2 border-ink/10 bg-black">
                    <video controls preload="metadata" className="aspect-video w-full bg-black" src={clip.url} />
                    <figcaption className="flex items-center justify-between px-3 py-2 text-sm font-bold text-white">
                      <span>{fmtTimestamp(clip.at_sec)}</span>
                      {tsLink(clip.at_sec) && (
                        <a className="underline decoration-sun decoration-2 underline-offset-2" href={tsLink(clip.at_sec)} target="_blank" rel="noreferrer">YouTube</a>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {frames.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Ce qui se passe à l’écran">
              <h2 className="font-display text-2xl font-extrabold">À l’écran</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {frames.map((frame, i) => (
                  <figure key={frame.name || i} className="overflow-hidden rounded-2xl border-2 border-ink/10 bg-cream">
                    <img src={frame.url} alt={frame.description || `Capture à ${fmtTimestamp(frame.at_sec)}`} className="aspect-video w-full object-cover" loading="lazy" />
                    <figcaption className="p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-extrabold">{fmtTimestamp(frame.at_sec)}</span>
                      </div>
                      {frame.description && <p className="mt-2 text-sm leading-relaxed text-ink/80">{frame.description}</p>}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          <section className="card pop-in mt-6 p-6 sm:p-8" aria-label={steps.length > 0 ? "Reproduction guidée" : "Validation de la leçon"}>
            {steps.length > 0 ? (
              <>
                <h2 className="font-display text-2xl font-extrabold">À toi de jouer</h2>
                <ol className="mt-5 space-y-3">
                  {steps.map((step, i) => {
                    const done = doneSteps.includes(i);
                    return (
                      <li key={i} className={`flex gap-4 rounded-2xl border-2 p-4 transition-colors ${done ? "border-lock/50 bg-lock/10" : "border-ink/10 bg-cream"}`}>
                        <button
                          onClick={() => toggleStep(i, !done)}
                          aria-pressed={done}
                          aria-label={done ? "Marquer comme non fait" : "Marquer comme fait"}
                          className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[3px] font-display text-lg font-black transition-all ${done ? "border-lock-deep bg-lock-deep text-white" : "border-ink/25 bg-cream text-transparent hover:border-lock-deep"}`}
                        >
                          <Icon name="check" size={22} />
                        </button>
                        <div className="min-w-0">
                          <p className={`font-display text-lg font-extrabold leading-snug ${done ? "text-ink/60 line-through decoration-lock-deep/60 decoration-2" : ""}`}>
                            {i + 1}. {step.instruction}
                          </p>
                          {step.expected && <p className="mt-1 text-ink/75"><span className="font-bold text-ink">Attendu :</span> {step.expected}</p>}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            ) : (
              <p className="font-semibold text-ink/75">Une fois la lecture terminée, valide cette leçon pour passer à la suite.</p>
            )}
            <button className={`btn-green w-full sm:w-auto ${steps.length > 0 ? "mt-6" : "mt-4"}`} disabled={!allStepsDone || !!lesson.completed_at} onClick={complete}>
              <Icon name="lock" /> {lesson.completed_at ? "Terminée" : "Terminer la leçon"}
            </button>
          </section>

          {quiz.length > 0 && (
            <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Quiz de validation">
              <h2 className="font-display text-2xl font-extrabold">Quiz</h2>
              <div className="mt-5 space-y-6">
                {quiz.map((q, qi) => (
                  <fieldset key={qi}>
                    <legend className="font-display text-lg font-bold">{qi + 1}. {q.question}</legend>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {q.choices.map((choice, ci) => {
                        const selected = answers[qi] === ci;
                        const isAnswer = ci === q.answer_index;
                        let cls = "border-ink/15 bg-cream hover:border-lock-deep";
                        if (submitted && isAnswer) cls = "border-lock-deep bg-lock/15";
                        else if (submitted && selected && !isAnswer) cls = "border-berry-dark bg-berry/15";
                        else if (selected) cls = "border-lock-deep bg-lock/10";
                        return (
                          <button
                            key={ci}
                            disabled={submitted}
                            onClick={() => setAnswers((a) => ({ ...a, [qi]: ci }))}
                            aria-pressed={selected}
                            className={`min-h-[48px] rounded-2xl border-[3px] px-4 py-3 text-left font-semibold transition-all ${cls}`}
                          >
                            {choice}
                          </button>
                        );
                      })}
                    </div>
                    {submitted && q.explanation && <p className="mt-2 text-sm text-ink/75">{q.explanation}</p>}
                  </fieldset>
                ))}
              </div>
              {!submitted ? (
                <button className="btn-sun mt-6" disabled={Object.keys(answers).length < quiz.length} onClick={submitQuiz}>
                  Valider
                </button>
              ) : (
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <p className="font-display text-xl font-extrabold">Score : {quizResult?.score ?? "—"} %</p>
                  <button className="btn-white !min-h-[44px]" onClick={resetQuiz}>
                    <Icon name="refresh" size={18} /> Recommencer
                  </button>
                  {quizResult?.needs_remediation && (
                    <button className="btn-green !min-h-[44px]" disabled={busy === "remediate"} onClick={remediateNow}>
                      {busy === "remediate" ? <Spinner size={18} /> : <Icon name="refresh" size={18} />} Mini-leçon plus simple
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {glossary.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Glossaire">
              <h2 className="font-display text-2xl font-extrabold">Glossaire</h2>
              <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                {glossary.map((g, i) => (
                  <div key={`${g.term}-${i}`} className="rounded-2xl bg-cream p-4">
                    <dt className="font-display font-extrabold">{g.term}</dt>
                    <dd className="mt-0.5 text-ink/80">{g.meaning}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Tuteur">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-lock-deep/15 text-lock-deep">
                <Icon name="chat" size={20} />
              </span>
              <h2 className="font-display text-2xl font-extrabold">Tuteur</h2>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {modeLabels.map(([mode, label]) => (
                <button key={mode} className="btn-white !min-h-[44px]" disabled={busy !== ""} onClick={() => simplify(mode)}>
                  {busy === mode ? <Spinner size={16} /> : null} {label}
                </button>
              ))}
            </div>
            {(busy === "simple" || busy === "detailed" || busy === "example") && (
              <p className="mt-4 font-display font-bold text-ink/70">Ton tuteur prépare ça…</p>
            )}
            {tutorText && (
              <div className="pop-in mt-4 rounded-2xl bg-cream p-5">
                <SafeMarkdown text={tutorText} className="leading-relaxed" />
                <button className="btn-green mt-4" disabled={busy === "save"} onClick={saveRemediation}>
                  Ajouter en mini-leçon
                </button>
              </div>
            )}

            <div className="mt-6 space-y-3" aria-label="Conversation avec le tuteur">
              {chat.map((msg, i) => (
                <div key={i} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                  <div className={`max-w-[85%] rounded-3xl px-4 py-3 leading-relaxed ${msg.role === "user" ? "rounded-br-md bg-lock-deep text-white" : "rounded-bl-md bg-cream text-ink"}`}>
                    <SafeMarkdown text={msg.text} />
                  </div>
                </div>
              ))}
              {busy === "chat" && <p className="font-display font-bold text-ink/70">Le tuteur réfléchit…</p>}
            </div>
            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => { e.preventDefault(); sendChat(); }}
            >
              <label className="sr-only" htmlFor="tutor-input">Ta question au tuteur</label>
              <input
                id="tutor-input"
                className="field flex-1"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ta question…"
              />
              <button className="btn-green" type="submit" aria-label="Envoyer" disabled={busy === "chat" || !chatInput.trim()}>
                <Icon name="chat" size={18} />
              </button>
            </form>
          </section>

          {(prevLesson || nextLesson) && (
            <nav className="mt-6 flex flex-wrap justify-between gap-3" aria-label="Navigation entre leçons">
              {prevLesson ? (
                <button className="btn-white" onClick={() => onOpenLesson(prevLesson.id)}>
                  <Icon name="back" size={18} /> <span className="max-w-[200px] truncate">{prevLesson.title}</span>
                </button>
              ) : <span />}
              {nextLesson && (
                <button className="btn-green" onClick={() => onOpenLesson(nextLesson.id)}>
                  <span className="max-w-[200px] truncate">{nextLesson.title}</span> <Icon name="next" size={18} />
                </button>
              )}
            </nav>
          )}
        </div>

        <aside className="space-y-6">
          <PomodoroTimer courseId={courseId} lessonId={lesson.id} />
          <div className="card p-5">
            <h3 className="font-display text-lg font-extrabold">Progression</h3>
            <p className="mt-2 text-sm font-semibold text-ink/75">Étapes {doneSteps.length}/{steps.length}</p>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuenow={steps.length ? Math.round((doneSteps.length / steps.length) * 100) : lesson.completed_at ? 100 : 0} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-lock-deep transition-all" style={{ width: `${steps.length ? Math.round((doneSteps.length / steps.length) * 100) : lesson.completed_at ? 100 : 0}%` }} />
            </div>
          </div>
          {base && (
            <a href={base} target="_blank" rel="noreferrer" className="btn-white flex w-full">
              <Icon name="play" size={18} /> Revoir la vidéo complète
            </a>
          )}
        </aside>
      </div>
    </div>
  );
}
