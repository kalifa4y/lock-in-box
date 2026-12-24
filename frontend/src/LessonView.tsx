import { useEffect, useState } from "react";
import { api, fmtTimestamp } from "./api";
import { ErrorBanner, Icon, Mascot, PomodoroTimer } from "./components";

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
  const [lesson, setLesson] = useState<any>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [quizResult, setQuizResult] = useState<any>(null);
  const [tutorText, setTutorText] = useState("");
  const [tutorMode, setTutorMode] = useState("");
  const [chat, setChat] = useState<{ role: string; text: string }[]>([]);
  const [chatInput, setChatInput] = useState("");

  const load = async () => {
    try {
      setLesson(await api.getLesson(lessonId));
    } catch (e: any) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  if (!lesson) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <ErrorBanner message={error} />
        {!error && <p className="font-display text-xl font-bold text-ink/60">Ouverture de la leçon…</p>}
        <button className="btn-white mt-6" onClick={onBack}><Icon name="back" /> Retour au cours</button>
      </div>
    );
  }

  const steps: any[] = lesson.steps || [];
  const doneSteps: number[] = lesson.done_steps || [];
  const allStepsDone = steps.length === 0 || steps.every((_: any, i: number) => doneSteps.includes(i));
  const base = youtubeBase(sourceUrl);
  const tsLink = (sec: number) => (base ? `${base}&t=${Math.round(sec)}s` : undefined);

  const toggleStep = async (index: number, done: boolean) => {
    try {
      const updated = await api.updateStep(lesson.id, index, done);
      setLesson(updated);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const complete = async () => {
    try {
      setLesson(await api.completeLesson(lesson.id));
    } catch (e: any) {
      setError(e.message);
    }
  };

  const submitQuiz = async () => {
    const quiz: any[] = lesson.quiz || [];
    if (quiz.length === 0) return;
    const correct = quiz.filter((q, i) => answers[i] === q.answer_index).length;
    const score = Math.round((correct / quiz.length) * 100);
    setSubmitted(true);
    try {
      const result = await api.quizAttempt(lesson.id, score);
      setQuizResult({ ...result, score });
    } catch (e: any) {
      setError(e.message);
    }
  };

  const simplify = async (mode: string) => {
    setBusy(mode);
    setError("");
    try {
      const res = await api.simplify(lesson.id, mode);
      setTutorText(res.text);
      setTutorMode(mode);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const saveRemediation = async () => {
    setBusy("save");
    try {
      const labels: Record<string, string> = { simple: "version plus simple", detailed: "version détaillée", example: "autre exemple" };
      const created = await api.remediateText(lesson.id, `${lesson.title} — ${labels[tutorMode] || "adaptation"}`, tutorText);
      onOpenLesson(created.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const remediateNow = async () => {
    setBusy("remediate");
    setError("");
    try {
      const created = await api.remediate(lesson.id);
      onOpenLesson(created.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  };

  const sendChat = async () => {
    const message = chatInput.trim();
    if (!message) return;
    setChatInput("");
    setChat((c) => [...c, { role: "user", text: message }]);
    setBusy("chat");
    try {
      const res = await api.chat(lesson.id, message);
      setChat((c) => [...c, { role: "tutor", text: res.answer }]);
    } catch (e: any) {
      setChat((c) => [...c, { role: "tutor", text: `Je n’arrive pas à répondre pour le moment : ${e.message}` }]);
    } finally {
      setBusy("");
    }
  };

  const quiz: any[] = lesson.quiz || [];
  const frames: any[] = lesson.frames || [];
  const clips: any[] = lesson.clips || [];
  const glossary: any[] = lesson.glossary || [];
  const modeLabels: Record<string, string> = { simple: "Plus simple", detailed: "Plus détaillé", example: "Autre exemple" };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <button className="btn-ghost -ml-4" onClick={onBack}><Icon name="back" /> Retour au cours</button>
      <ErrorBanner message={error} />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="pop-in">
            <div className="flex flex-wrap items-center gap-2">
              {lesson.day_number && (
                <span className="rounded-full bg-grape/15 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-grape">Jour {lesson.day_number}</span>
              )}
              {lesson.kind === "remediation" && (
                <span className="rounded-full bg-sun/30 px-3 py-1 text-xs font-extrabold uppercase tracking-wide">Mini-leçon adaptée</span>
              )}
              <span className="rounded-full bg-ink/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-ink/60">{lesson.minutes} min estimées</span>
              {lesson.completed_at && (
                <span className="inline-flex items-center gap-1 rounded-full bg-lock/20 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-lock-deep"><Icon name="check" size={14} /> Terminée</span>
              )}
            </div>
            <h1 className="mt-3 font-display text-4xl font-black leading-tight">{lesson.title}</h1>
            {lesson.objective && (
              <div className="mt-4 rounded-3xl border-2 border-lock/30 bg-lock/10 p-5">
                <p className="text-xs font-extrabold uppercase tracking-widest text-lock-deep">Objectif de cette leçon</p>
                <p className="mt-1 text-lg font-semibold leading-relaxed">{lesson.objective}</p>
              </div>
            )}
          </div>

          {lesson.content && (
            <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Contenu de la leçon">
              <h2 className="font-display text-2xl font-extrabold">La leçon</h2>
              <div className="mt-3 max-w-[72ch] whitespace-pre-line text-[1.05rem] leading-relaxed text-ink/90">{lesson.content}</div>
            </section>
          )}

          {clips.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Extraits vidéo">
              <h2 className="font-display text-2xl font-extrabold">Voir le moment dans la vidéo</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {clips.map((clip: any, i: number) => (
                  <figure key={i} className="overflow-hidden rounded-2xl border-2 border-ink/10 bg-ink">
                    <video controls preload="metadata" className="aspect-video w-full bg-black" src={clip.url} />
                    <figcaption className="flex items-center justify-between px-3 py-2 text-sm font-bold text-white">
                      <span>Extrait à {fmtTimestamp(clip.at_sec)}</span>
                      {tsLink(clip.at_sec) && (
                        <a className="underline decoration-sun decoration-2 underline-offset-2" href={tsLink(clip.at_sec)} target="_blank" rel="noreferrer">Ouvrir dans YouTube</a>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {frames.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Ce qui se passe à l’écran">
              <h2 className="font-display text-2xl font-extrabold">Ce qui se passe à l’écran</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {frames.map((frame: any, i: number) => (
                  <figure key={i} className="overflow-hidden rounded-2xl border-2 border-ink/10 bg-white">
                    <img src={frame.url} alt={frame.description || `Capture à ${fmtTimestamp(frame.at_sec)}`} className="aspect-video w-full object-cover" loading="lazy" />
                    <figcaption className="p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-extrabold">{fmtTimestamp(frame.at_sec)}</span>
                        <span className="text-[11px] font-bold uppercase tracking-wide text-ink/45">
                          {frame.description_source === "vision" ? "Description IA de l’image" : "D’après la transcription"}
                        </span>
                      </div>
                      {frame.description && <p className="mt-2 text-sm leading-relaxed text-ink/80">{frame.description}</p>}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {steps.length > 0 && (
            <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Reproduction guidée">
              <h2 className="font-display text-2xl font-extrabold">À toi de le faire</h2>
              <p className="mt-1 text-ink/60">Reproduis chaque étape dans ton outil, puis coche quand c’est fait. Tu avances à ton rythme : on te croit sur parole.</p>
              <ol className="mt-5 space-y-3">
                {steps.map((step: any, i: number) => {
                  const done = doneSteps.includes(i);
                  return (
                    <li key={i} className={`flex gap-4 rounded-2xl border-2 p-4 transition-colors ${done ? "border-lock/50 bg-lock/10" : "border-ink/10 bg-white"}`}>
                      <button
                        onClick={() => toggleStep(i, !done)}
                        aria-pressed={done}
                        aria-label={done ? "Marquer comme non fait" : "Marquer comme fait"}
                        className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-[3px] font-display text-lg font-black transition-all ${done ? "border-lock bg-lock text-white" : "border-ink/25 bg-white text-transparent hover:border-lock"}`}
                      >
                        <Icon name="check" size={22} />
                      </button>
                      <div className="min-w-0">
                        <p className={`font-display text-lg font-extrabold leading-snug ${done ? "text-ink/50 line-through decoration-lock/60 decoration-2" : ""}`}>
                          {i + 1}. {step.instruction}
                        </p>
                        {step.expected && <p className="mt-1 text-ink/65"><span className="font-bold text-ink/80">Résultat attendu :</span> {step.expected}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <button className="btn-green mt-6 w-full sm:w-auto" disabled={!allStepsDone || !!lesson.completed_at} onClick={complete}>
                <Icon name="lock" /> {lesson.completed_at ? "Leçon terminée" : "C’est fait — terminer la leçon"}
              </button>
              {!allStepsDone && <p className="mt-2 text-sm text-ink/50">Coche toutes les étapes pour valider la leçon.</p>}
            </section>
          )}

          {quiz.length > 0 && (
            <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Quiz de validation">
              <h2 className="font-display text-2xl font-extrabold">Vérifie que c’est acquis</h2>
              <div className="mt-5 space-y-6">
                {quiz.map((q: any, qi: number) => (
                  <fieldset key={qi}>
                    <legend className="font-display text-lg font-bold">{qi + 1}. {q.question}</legend>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {q.choices.map((choice: string, ci: number) => {
                        const selected = answers[qi] === ci;
                        const isAnswer = ci === q.answer_index;
                        let cls = "border-ink/15 bg-white hover:border-lock";
                        if (submitted && isAnswer) cls = "border-lock bg-lock/15";
                        else if (submitted && selected && !isAnswer) cls = "border-berry bg-berry/10";
                        else if (selected) cls = "border-lock bg-lock/10";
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
                    {submitted && q.explanation && <p className="mt-2 text-sm text-ink/65">{q.explanation}</p>}
                  </fieldset>
                ))}
              </div>
              {!submitted ? (
                <button className="btn-sun mt-6" disabled={Object.keys(answers).length < quiz.length} onClick={submitQuiz}>
                  Valider mes réponses
                </button>
              ) : (
                <div className="mt-6">
                  <p className="font-display text-xl font-extrabold">
                    Score : {quizResult?.score ?? "—"} % {quizResult && quizResult.score === 100 ? "— parfait, on avance." : ""}
                  </p>
                  {quizResult?.needs_remediation && (
                    <div className="mt-3 rounded-2xl bg-cream p-4">
                      <p className="font-semibold">Ce point mérite une reprise plus simple avant d’avancer.</p>
                      <button className="btn-green mt-3" disabled={busy === "remediate"} onClick={remediateNow}>
                        <Icon name="refresh" size={18} /> {busy === "remediate" ? "Préparation…" : "Créer une mini-leçon plus simple"}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {glossary.length > 0 && (
            <section className="card pop-in mt-6 p-6" aria-label="Glossaire">
              <h2 className="font-display text-2xl font-extrabold">Mots à garder en tête</h2>
              <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                {glossary.map((g: any, i: number) => (
                  <div key={i} className="rounded-2xl bg-cream p-4">
                    <dt className="font-display font-extrabold">{g.term}</dt>
                    <dd className="mt-0.5 text-ink/75">{g.meaning}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          <section className="card pop-in mt-6 p-6 sm:p-8" aria-label="Tuteur">
            <div className="flex items-start gap-4">
              <Mascot size={64} mood="focus" className="shrink-0" />
              <div>
                <h2 className="font-display text-2xl font-extrabold">Ton tuteur Lock-in</h2>
                <p className="text-ink/60">Bloqué ? Demande une version plus simple, plus détaillée, un autre exemple — ou pose ta question.</p>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {Object.entries(modeLabels).map(([mode, label]) => (
                <button key={mode} className="btn-white !min-h-[44px]" disabled={busy !== ""} onClick={() => simplify(mode)}>
                  {label}
                </button>
              ))}
            </div>
            {busy === "simple" || busy === "detailed" || busy === "example" ? (
              <p className="mt-4 font-display font-bold text-ink/60">Ton tuteur prépare ça…</p>
            ) : null}
            {tutorText && (
              <div className="pop-in mt-4 rounded-2xl bg-cream p-5">
                <div className="whitespace-pre-line leading-relaxed">{tutorText}</div>
                <button className="btn-green mt-4" disabled={busy === "save"} onClick={saveRemediation}>
                  Enregistrer comme mini-leçon
                </button>
              </div>
            )}

            <div className="mt-6 space-y-3" aria-label="Conversation avec le tuteur">
              {chat.map((msg, i) => (
                <div key={i} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                  <div className={`max-w-[85%] whitespace-pre-line rounded-3xl px-4 py-3 leading-relaxed ${msg.role === "user" ? "rounded-br-md bg-lock text-white" : "rounded-bl-md bg-cream"}`}>
                    {msg.text}
                  </div>
                </div>
              ))}
              {busy === "chat" && <p className="font-display font-bold text-ink/60">Le tuteur réfléchit…</p>}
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
                placeholder="Ex. : je ne comprends pas l’étape 3, explique-moi autrement…"
              />
              <button className="btn-green" type="submit" disabled={busy === "chat" || !chatInput.trim()}>
                <Icon name="chat" size={18} /> Envoyer
              </button>
            </form>
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <PomodoroTimer courseId={courseId} lessonId={lesson.id} />
          <div className="card p-5">
            <h3 className="font-display text-lg font-extrabold">Ta progression</h3>
            <div className="mt-3 space-y-2 text-sm font-semibold text-ink/70">
              <p>Étapes faites : {doneSteps.length} / {steps.length}</p>
              <p>Quiz : {lesson.best_score ? `${lesson.best_score} % (meilleur score)` : "pas encore tenté"}</p>
              <p>Tentatives quiz : {lesson.quiz_attempts}</p>
            </div>
            <div className="mt-3 h-3 overflow-hidden rounded-full bg-ink/10">
              <div className="h-full rounded-full bg-lock transition-all" style={{ width: `${steps.length ? Math.round((doneSteps.length / steps.length) * 100) : lesson.completed_at ? 100 : 0}%` }} />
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
