"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, ChevronUp, Clock3, Dumbbell, Pause, Play, Plus, RotateCcw, Save, SkipForward, Square, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ModuleHeading } from "@/components/module-heading";
import { useCampWorkspace } from "@/lib/use-camp-workspace";

type Exercise = { id: string; name: string; mode: "duration" | "interval"; duration: number; work: number; rest: number; rounds: number; restAfter: number };
type Workout = { id: string; name: string; exercises: Exercise[]; updatedAt: string; assignedSessionId?: string; circuits: number; circuitRest: number; accentColor: string };
type RestKind = "set" | "exercise" | "circuit";
type Step = { exercise: Exercise; label: "work" | "rest"; restKind?: RestKind; seconds: number; round: number; circuit: number };

const STORAGE_KEY = "stride-workouts-v1";
const uid = () => Math.random().toString(36).slice(2, 10);
const positive = (value: string | number, fallback = 1) => Math.max(fallback, Number(value) || fallback);
const nonNegative = (value: string | number) => Math.max(0, Number(value) || 0);
const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const newExercise = (): Exercise => ({ id: uid(), name: "New exercise", mode: "duration", duration: 30, work: 30, rest: 15, rounds: 4, restAfter: 30 });
const newWorkout = (): Workout => ({ id: uid(), name: "New workout", circuits: 1, circuitRest: 60, accentColor: "#355b42", exercises: [newExercise()], updatedAt: new Date().toISOString() });

function normalizeWorkout(raw: Partial<Workout>): Workout {
  return { id: raw.id || uid(), name: raw.name || "Untitled workout", circuits: positive(raw.circuits ?? 1), circuitRest: nonNegative(raw.circuitRest ?? 60), accentColor: raw.accentColor || "#355b42", updatedAt: raw.updatedAt || new Date().toISOString(), assignedSessionId: raw.assignedSessionId || "", exercises: (raw.exercises ?? []).map((item) => ({ id: item.id || uid(), name: item.name || "Exercise", mode: item.mode === "interval" ? "interval" : "duration", duration: positive(item.duration ?? 30), work: positive(item.work ?? 30), rest: nonNegative(item.rest ?? 15), rounds: positive(item.rounds ?? 1), restAfter: nonNegative(item.restAfter ?? 30) })) };
}

function makeSteps(workout: Workout): Step[] {
  const steps: Step[] = [];
  for (let circuit = 1; circuit <= workout.circuits; circuit += 1) {
    workout.exercises.forEach((exercise, exerciseIndex) => {
      const rounds = exercise.mode === "duration" ? 1 : exercise.rounds;
      for (let round = 1; round <= rounds; round += 1) {
        steps.push({ exercise, label: "work", seconds: exercise.mode === "duration" ? exercise.duration : exercise.work, round, circuit });
        if (exercise.mode === "interval" && round < rounds && exercise.rest > 0) steps.push({ exercise, label: "rest", restKind: "set", seconds: exercise.rest, round, circuit });
      }
      if (exerciseIndex < workout.exercises.length - 1 && exercise.restAfter > 0) steps.push({ exercise, label: "rest", restKind: "exercise", seconds: exercise.restAfter, round: rounds, circuit });
    });
    if (circuit < workout.circuits && workout.circuitRest > 0) {
      const last = workout.exercises[workout.exercises.length - 1] ?? newExercise();
      steps.push({ exercise: last, label: "rest", restKind: "circuit", seconds: workout.circuitRest, round: last.mode === "interval" ? last.rounds : 1, circuit });
    }
  }
  return steps;
}

export default function WorkoutDesigner() {
  const { data } = useCampWorkspace();
  const [saved, setSaved] = useState<Workout[]>(() => { try { if (typeof window === "undefined") return []; const raw = window.localStorage.getItem(STORAGE_KEY); return raw ? (JSON.parse(raw) as Partial<Workout>[]).map(normalizeWorkout) : []; } catch { return []; } });
  const [workout, setWorkout] = useState<Workout>(() => newWorkout());
  const [tab, setTab] = useState<"manager" | "interval" | "standalone">("manager");
  const [selectedId, setSelectedId] = useState("");
  const [timerState, setTimerState] = useState<"idle" | "running" | "paused" | "done">("idle");
  const [stepIndex, setStepIndex] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [standaloneMode, setStandaloneMode] = useState<"stopwatch" | "countdown">("stopwatch");
  const [standaloneSeconds, setStandaloneSeconds] = useState(0);
  const [standaloneState, setStandaloneState] = useState<"idle" | "running" | "paused">("idle");
  const [notice, setNotice] = useState("");
  const sessions = data.sessions.filter((session) => session.status !== "cancelled").sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
  const steps = useMemo(() => makeSteps(workout), [workout]);
  const total = useMemo(() => steps.reduce((sum, step) => sum + step.seconds, 0), [steps]);
  const currentStep = steps[stepIndex];
  const nextStep = steps[stepIndex + 1];
  const pendingSteps = useRef<Step[] | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const campCount = data.camps.filter((camp) => !camp.archivedAt).length;
  const athleteCount = data.participants.filter((participant) => !participant.archivedAt).length;

  useEffect(() => {
    if (timerState !== "running" || remaining <= 0) return;
    if (remaining <= 3) {
      const context = audioContext.current;
      if (context) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = currentStep?.label === "rest" ? 620 : 880;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.16);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.17);
      }
    }
    const handle = window.setTimeout(() => {
      if (remaining > 1) {
        setRemaining(remaining - 1);
        return;
      }
      const nextIndex = stepIndex + 1;
      const next = steps[nextIndex];
      if (!next) {
        setRemaining(0);
        setTimerState("done");
        return;
      }
      setStepIndex(nextIndex);
      setRemaining(next.seconds);
    }, 1000);
    return () => window.clearTimeout(handle);
  }, [timerState, remaining, stepIndex, steps, currentStep]);
  useEffect(() => {
    if (standaloneState !== "running") return;
    const handle = window.setInterval(() => setStandaloneSeconds((value) => {
      if (standaloneMode === "countdown" && value <= 1) { setStandaloneState("idle"); return 0; }
      return standaloneMode === "countdown" ? value - 1 : value + 1;
    }), 1000);
    return () => window.clearInterval(handle);
  }, [standaloneState, standaloneMode]);

  function persist(nextSaved: Workout[]) { setSaved(nextSaved); window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSaved)); }
  function prepareAudio() { if (typeof window === "undefined") return; const AudioContextConstructor = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!AudioContextConstructor) return; if (!audioContext.current) audioContext.current = new AudioContextConstructor(); void audioContext.current.resume(); }
  function updateExercise(id: string, patch: Partial<Exercise>) { setWorkout((current) => ({ ...current, exercises: current.exercises.map((item) => item.id === id ? { ...item, ...patch } : item) })); }
  function saveWorkout() { const next = normalizeWorkout({ ...workout, updatedAt: new Date().toISOString() }); persist([next, ...saved.filter((item) => item.id !== next.id)]); setWorkout(next); setSelectedId(next.id); setNotice(`${next.name} saved.`); }
  function createWorkout() { setWorkout(newWorkout()); setSelectedId(""); setTimerState("idle"); setTab("manager"); setNotice(""); }
  function loadWorkout(item: Workout) { const next = normalizeWorkout(item); pendingSteps.current = makeSteps(next); setWorkout(next); setSelectedId(next.id); setTimerState("idle"); setStepIndex(0); setRemaining(0); setTab("manager"); setNotice(`${next.name} loaded.`); }
  function deleteWorkout(id: string) { const item = saved.find((entry) => entry.id === id); if (!item || !window.confirm(`Delete “${item.name}”? This cannot be undone.`)) return; persist(saved.filter((entry) => entry.id !== id)); if (selectedId === id) createWorkout(); setNotice(`${item.name} deleted.`); }
  function startFromStep(index: number) { const target = pendingSteps.current?.[index] ?? steps[index]; pendingSteps.current = null; if (!target) return; prepareAudio(); setStepIndex(index); setRemaining(target.seconds); setTimerState("running"); setTab("interval"); }
  function startInterval() { startFromStep(0); }
  function pauseResume() { if (timerState === "running") setTimerState("paused"); else if (timerState === "paused") setTimerState("running"); else startInterval(); }
  function skipStep() { if (stepIndex >= steps.length - 1) { setTimerState("done"); setRemaining(0); return; } setStepIndex((index) => index + 1); setRemaining(steps[stepIndex + 1].seconds); setTimerState("running"); }
  function stopInterval() { setTimerState("idle"); setStepIndex(0); setRemaining(0); }
  function restartExercise(id: string) { const index = steps.findIndex((step) => step.exercise.id === id); if (index >= 0) startFromStep(index); }
  function choosePreset(seconds: number) { setStandaloneMode("countdown"); setStandaloneSeconds(seconds); setStandaloneState("idle"); }
  function resetStandalone() { setStandaloneState("idle"); setStandaloneSeconds(standaloneMode === "countdown" ? 30 : 0); }

  return <AppShell active="workouts" breadcrumb="Workouts" campCount={campCount} athleteCount={athleteCount} tabs={[
    { label: "Workout manager", href: "/workouts", active: true },
    { label: "Camp sessions", href: "/schedule/monthly" },
    { label: "Trainer assignments", href: "/trainers" },
  ]}>
    <div className="dashboard-content workout-page" style={{ "--workout-accent": workout.accentColor } as CSSProperties & { "--workout-accent": string }}>
      <ModuleHeading eyebrow="TRAINING TOOLKIT" title="Workout manager" description="Build, save, assign, and play complete training sessions." actions={<><label className="workout-color-picker">Color<input aria-label="Workout color" type="color" value={workout.accentColor} onChange={(event) => setWorkout({ ...workout, accentColor: event.target.value })} /></label><button className="secondary-button" onClick={createWorkout} type="button"><Plus size={15} />New workout</button><button className="primary-button" onClick={saveWorkout} type="button"><Save size={15} />Save workout</button></>} />
      {notice && <p className="camp-alert camp-alert-info" role="status">{notice}</p>}
      <div className="workout-tabs" role="tablist" aria-label="Workout tools"><button className={tab === "manager" ? "workout-tab-active" : ""} onClick={() => setTab("manager")} role="tab" type="button"><Dumbbell size={16} />Workout manager</button><button className={tab === "interval" ? "workout-tab-active" : ""} onClick={() => setTab("interval")} role="tab" type="button"><Play size={16} />Playing now</button><button className={tab === "standalone" ? "workout-tab-active" : ""} onClick={() => setTab("standalone")} role="tab" type="button"><Clock3 size={16} />Standalone timer</button></div>
      {tab === "manager" && <div className="workout-manager-layout"><section className="panel saved-workout-library"><div className="panel-heading"><div><h2>Saved workouts</h2><p>Select a workout to load or play it immediately.</p></div><Check size={18} /></div>{saved.length === 0 ? <div className="saved-empty"><strong>No saved workouts yet</strong><span>Create a workout on the right and save it here.</span></div> : <div className="saved-workout-grid">{saved.map((item) => <article className={`saved-workout-card ${selectedId === item.id ? "saved-workout-card-active" : ""}`} key={item.id}><div className="saved-workout-card-copy"><span className="saved-workout-card-icon"><Dumbbell size={16} /></span><div><strong>{item.name}</strong><small>{item.exercises.length} exercises · {item.circuits} {item.circuits === 1 ? "circuit" : "circuits"} · {formatTime(makeSteps(item).reduce((sum, step) => sum + step.seconds, 0))}</small></div></div><div className="saved-workout-card-actions"><button className="primary-button" onClick={() => { loadWorkout(item); startFromStep(0); }} type="button"><Play size={14} />Play</button><button className="secondary-button" onClick={() => loadWorkout(item)} type="button">Load</button><button className="icon-button" aria-label={`Delete ${item.name}`} onClick={() => deleteWorkout(item.id)} type="button"><Trash2 size={15} /></button></div></article>)}</div>}</section>
        <section className="panel workout-builder"><div className="panel-heading"><div><p className="module-eyebrow">WORKOUT DESIGNER</p><h2><input className="workout-name-input" value={workout.name} onChange={(event) => setWorkout({ ...workout, name: event.target.value })} /></h2><p>Set work, rest, rounds, exercise transitions, and circuit breaks.</p></div><span className="workout-total"><strong>{formatTime(total)}</strong><small>estimated total</small></span></div><div className="workout-settings"><label>Circuits<input min="1" type="number" value={workout.circuits} onChange={(event) => setWorkout({ ...workout, circuits: positive(event.target.value) })} /></label><label>Rest between circuits<input min="0" type="number" value={workout.circuitRest} onChange={(event) => setWorkout({ ...workout, circuitRest: nonNegative(event.target.value) })} /><span>sec</span></label><label>Assign to session<select value={workout.assignedSessionId ?? ""} onChange={(event) => setWorkout({ ...workout, assignedSessionId: event.target.value })}><option value="">No session assigned</option>{sessions.map((session) => <option key={session.id} value={session.id}>{session.date} · {session.startTime} · {session.title}</option>)}</select></label></div><div className="exercise-list">{workout.exercises.map((exercise, index) => <article className="exercise-card" key={exercise.id}><div className="exercise-card-top"><span className="exercise-number">{String(index + 1).padStart(2, "0")}</span><input aria-label={`Exercise ${index + 1} name`} className="exercise-name-input" value={exercise.name} onChange={(event) => updateExercise(exercise.id, { name: event.target.value })} /><div className="exercise-reorder"><button aria-label="Move exercise up" disabled={index === 0} onClick={() => setWorkout((current) => { const items = [...current.exercises]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; return { ...current, exercises: items }; })} type="button"><ChevronUp size={15} /></button><button aria-label="Move exercise down" disabled={index === workout.exercises.length - 1} onClick={() => setWorkout((current) => { const items = [...current.exercises]; [items[index], items[index + 1]] = [items[index + 1], items[index]]; return { ...current, exercises: items }; })} type="button"><ChevronDown size={15} /></button></div><button aria-label={`Remove ${exercise.name}`} className="exercise-delete" onClick={() => setWorkout((current) => ({ ...current, exercises: current.exercises.filter((item) => item.id !== exercise.id) }))} type="button"><Trash2 size={15} /></button></div><div className="exercise-mode"><button className={exercise.mode === "duration" ? "mode-active" : ""} onClick={() => updateExercise(exercise.id, { mode: "duration" })} type="button">Single duration</button><button className={exercise.mode === "interval" ? "mode-active" : ""} onClick={() => updateExercise(exercise.id, { mode: "interval" })} type="button">Work / rest</button></div>{exercise.mode === "duration" ? <label className="duration-field">Duration<input min="1" type="number" value={exercise.duration} onChange={(event) => updateExercise(exercise.id, { duration: positive(event.target.value) })} /><span>seconds</span></label> : <div className="interval-fields"><label>Work<input min="1" type="number" value={exercise.work} onChange={(event) => updateExercise(exercise.id, { work: positive(event.target.value) })} /><span>sec</span></label><label>Rest between sets<input min="0" type="number" value={exercise.rest} onChange={(event) => updateExercise(exercise.id, { rest: nonNegative(event.target.value) })} /><span>sec</span></label><label>Rounds<input min="1" type="number" value={exercise.rounds} onChange={(event) => updateExercise(exercise.id, { rounds: positive(event.target.value) })} /></label></div>}<label className="rest-after-field">Rest before next exercise<input min="0" type="number" value={exercise.restAfter} onChange={(event) => updateExercise(exercise.id, { restAfter: nonNegative(event.target.value) })} /><span>sec</span></label><p className="exercise-estimate"><Clock3 size={13} />{formatTime(makeSteps({ ...workout, circuits: 1, exercises: [exercise] }).reduce((sum, step) => sum + step.seconds, 0))} work and rest in this exercise</p></article>)}</div><button className="add-exercise-button" onClick={() => setWorkout((current) => ({ ...current, exercises: [...current.exercises, newExercise()] }))} type="button"><Plus size={16} />Add exercise</button></section></div>}
      {tab === "interval" && <section className="panel timer-panel"><div className="timer-heading"><div><p className="module-eyebrow">PLAYING WORKOUT</p><h2>{workout.name}</h2><p>{steps.length} timed blocks · {formatTime(total)} total · {workout.circuits} {workout.circuits === 1 ? "circuit" : "circuits"}</p></div><button className="secondary-button" onClick={() => setTab("manager")} type="button">Manage workouts</button></div>{steps.length === 0 ? <p className="saved-empty">Add at least one exercise to start the timer.</p> : <><div className={`timer-stage ${currentStep?.label === "rest" ? "timer-stage-rest" : ""}`}><span className="timer-kicker">{timerState === "done" ? "WORKOUT COMPLETE" : currentStep?.label === "rest" ? `${currentStep.restKind === "circuit" ? "CIRCUIT REST" : currentStep.restKind === "exercise" ? "REST BETWEEN EXERCISES" : "SET REST"}` : "WORK"}</span><strong className="timer-countdown">{formatTime(remaining || (timerState === "idle" ? steps[0].seconds : 0))}</strong><span className="timer-exercise">{timerState === "done" ? "Nice work." : currentStep?.exercise.name}</span>{currentStep && <small>{currentStep.label === "rest" ? `Next: ${nextStep?.exercise.name ?? "Finish"}` : `Circuit ${currentStep.circuit} of ${workout.circuits} · ${currentStep.exercise.mode === "interval" ? `Set ${currentStep.round} of ${currentStep.exercise.rounds}` : "Timed exercise"}`}</small>}</div><div className="timer-context"><div><span>NOW</span><strong>{currentStep?.label === "rest" ? currentStep.restKind === "circuit" ? "Circuit rest" : currentStep.restKind === "exercise" ? "Rest between exercises" : "Rest between sets" : currentStep?.exercise.name ?? "Ready"}</strong><small>{currentStep?.label === "rest" ? `Next: ${nextStep?.exercise.name ?? "Finish"}` : "Work"}</small></div><div className="timer-next"><span>NEXT</span><strong>{nextStep ? nextStep.exercise.name : "Finish"}</strong><small>{nextStep ? `${nextStep.label === "rest" ? "Rest" : "Work"} · ${formatTime(nextStep.seconds)}` : "Last block"}</small></div></div><div className="timer-progress"><div><span>Progress</span><strong>{`${Math.min(stepIndex + (timerState === "done" ? 1 : 0), steps.length)} / ${steps.length}`}</strong></div><div className="progress-track"><span style={{ width: `${(stepIndex / steps.length) * 100}%` }} /></div></div><div className="timer-playlist-panel-inline"><div className="timer-playlist-heading"><strong>Full workout</strong><span>Start or restart any exercise</span></div><div className="timer-playlist">{workout.exercises.map((exercise, index) => <div className={`timer-playlist-row ${currentStep?.exercise.id === exercise.id ? "timer-playlist-current" : ""}`} key={exercise.id}><span className="timer-playlist-number">{String(index + 1).padStart(2, "0")}</span><div><strong>{exercise.name}</strong><small>{exercise.mode === "interval" ? `${exercise.rounds} sets · ${exercise.work}s work · ${exercise.rest}s set rest · ${exercise.restAfter}s exercise rest` : `${exercise.duration}s duration · ${exercise.restAfter}s exercise rest`}</small></div><button className="secondary-button" onClick={() => restartExercise(exercise.id)} type="button"><Play size={13} />{currentStep?.exercise.id === exercise.id ? "Restart" : "Start here"}</button></div>)}</div></div><div className="timer-controls"><button className="secondary-button" disabled={timerState === "idle"} onClick={skipStep} type="button"><SkipForward size={16} />Skip</button><button className="timer-main-button" onClick={pauseResume} type="button">{timerState === "running" ? <><Pause size={18} />Pause</> : timerState === "paused" ? <><Play size={18} />Resume</> : timerState === "done" ? <><RotateCcw size={18} />Replay</> : <><Play size={18} />Start workout</>}</button><button className="secondary-button" disabled={timerState === "idle"} onClick={stopInterval} type="button"><Square size={15} />Stop</button></div></>}</section>}
      {tab === "standalone" && <section className="panel standalone-panel"><div className="timer-heading"><div><p className="module-eyebrow">STANDALONE TIMER</p><h2>{standaloneMode === "stopwatch" ? "Stopwatch" : "Countdown"}</h2><p>A quick timer for warm-ups, rests, or anything in between.</p></div><div className="standalone-switch"><button className={standaloneMode === "stopwatch" ? "mode-active" : ""} onClick={() => { setStandaloneMode("stopwatch"); setStandaloneSeconds(0); setStandaloneState("idle"); }} type="button">Stopwatch</button><button className={standaloneMode === "countdown" ? "mode-active" : ""} onClick={() => { setStandaloneMode("countdown"); setStandaloneSeconds(30); setStandaloneState("idle"); }} type="button">Countdown</button></div></div><div className="standalone-display"><span>{standaloneMode === "countdown" ? "COUNTDOWN" : "ELAPSED"}</span><strong>{formatTime(standaloneSeconds)}</strong></div>{standaloneMode === "countdown" && <div className="preset-row">{[[15, "15 sec"], [30, "30 sec"], [45, "45 sec"], [60, "1 min"], [120, "2 min"]].map(([seconds, label]) => <button className={standaloneSeconds === seconds ? "preset-active" : ""} key={seconds} onClick={() => choosePreset(Number(seconds))} type="button">{label}</button>)}</div>}<div className="standalone-controls"><button className="timer-main-button" onClick={() => setStandaloneState((state) => state === "running" ? "paused" : "running")} type="button">{standaloneState === "running" ? <><Pause size={18} />Pause</> : <><Play size={18} />{standaloneState === "paused" ? "Resume" : "Start"}</>}</button><button className="secondary-button" onClick={resetStandalone} type="button"><RotateCcw size={16} />Reset</button><button className="secondary-button" onClick={() => { setStandaloneState("idle"); setStandaloneSeconds(0); }} type="button"><Square size={15} />Stop</button></div></section>}
    </div>
  </AppShell>;
}
