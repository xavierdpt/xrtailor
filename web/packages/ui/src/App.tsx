import { meshViews } from "@xrtailor/backend-wasm/view";
import solver from "@xrtailor/backend-wasm/solver.wasm?url";
import type { Backend, End, Hand, HandReport, Scene, State } from "@xrtailor/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserBackend, serverBackend } from "./backends.ts";
import { DENSITY, FABRIC, SOLVER, samples } from "./samples.ts";
import type { Sample, Shape } from "./samples.ts";
import { Stage } from "./stage.ts";
import type { ShownHand } from "./stage.ts";
import { Checkbox, Dialog, MenuBar, Panel, Slider, Toolbar, ToolButton } from "./widgets/index.tsx";

const FPS = 30, MAX_SECONDS = 20, STILL_SPEED = 0.01; // metres per second
const COLORS = ["#4c8dff", "#35c46a", "#ffb020", "#c26bff", "#22c3d6", "#ff6fa5"];

/** What a manipulation starts from. Kept so that it can be undone. */
interface Start { positions: Float32Array; hands: ShownHand[] }
type Status = { kind: "idle" | "running" | "done" | "error"; text: string };

export function App() {
  const parent = useRef<HTMLDivElement>(null), stage = useRef<Stage>(null);
  const views = useRef<Awaited<ReturnType<typeof meshViews>>>(null), running = useRef<AbortController>(null);
  const lastOpened = useRef<object>(null), nextId = useRef(1), slider = useRef<HTMLInputElement>(null), clock = useRef<HTMLOutputElement>(null);

  const [sample, setSample] = useState<Sample>(samples[0]!);
  const [shape, setShape] = useState<Shape | null>(null);
  const [start, setStart] = useState<Start>({ positions: new Float32Array(), hands: [] });
  const [history, setHistory] = useState<Start[]>([]);
  const [hands, setHands] = useState<ShownHand[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [reports, setReports] = useState<Map<number, HandReport>>(new Map());
  const [stateCount, setStateCount] = useState(1);
  const [status, setStatus] = useState<Status>({ kind: "idle", text: "Starting…" });
  const [grabbing, setGrabbing] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [choosing, setChoosing] = useState(false);
  const [browser, setBrowser] = useState<Backend | null>(null);
  const [server, setServer] = useState<Backend | null>(null);
  const [serverHint, setServerHint] = useState("Looking for a server…");
  const [onServer, setOnServer] = useState(false);

  const newHand = useCallback((hand: Hand & { radius: number }): ShownHand => {
    const id = nextId.current++;
    return { ...hand, id, color: COLORS[(id - 1) % COLORS.length]! };
  }, []);
  const show = useCallback((positions: Float32Array) => {
    Object.assign(stage.current!, { states: [positions], complete: true, time: 0 });
    setStateCount(1);
    setReports(new Map());
  }, []);

  const open = useCallback(async (sample: Sample) => {
    const cancel = running.current;
    cancel?.abort();
    setChoosing(false);
    setStatus({ kind: "idle", text: "Loading…" });
    const opening = lastOpened.current = {};
    let next: Shape;
    try {
      next = await sample.load();
    } catch (error) {
      return setStatus({ kind: "error", text: (error as Error).message });
    }
    if (lastOpened.current !== opening) return; // the user chose another one meanwhile
    running.current = null; // whatever still ends must not touch the new cloth
    stage.current!.setHands([], null);
    stage.current!.setCloth(views.current!, next);
    show(next.start);
    setSample(sample);
    setShape(next);
    const holding = next.hands.map(newHand);
    setStart({ positions: next.start, hands: holding });
    setHistory([]);
    setHands(holding);
    setSelected(null);
    setStatus({ kind: "idle", text: "Click the cloth to grab it" });
  }, [show, newHand]);

  useEffect(() => {
    let gone = false;
    const created = stage.current = new Stage(parent.current!, {
      onGrab({ triangle, u, v }, target) {
        const hand = newHand({ triangle, u, v, radius: 0.05, force: 2, target });
        setHands((all) => [...all, hand]);
        setSelected(hand.id);
      },
      onSelect: setSelected,
      onTarget: (id, target) => setHands((all) => all.map((h) => h.id === id ? { ...h, target } : h)),
      onTime(time) { // outside React: this happens for every image
        if (!slider.current || !clock.current) return;
        slider.current.max = String(created.duration);
        slider.current.value = String(time);
        clock.current.value = `${time.toFixed(2)} / ${created.duration.toFixed(2)} s`;
      },
    });
    (async () => {
      try {
        const [makeView, backend] = await Promise.all([fetch(solver).then(meshViews), browserBackend()]);
        if (gone) return;
        views.current = makeView;
        setBrowser(backend);
        await open(samples[0]!);
      } catch (error) {
        setStatus({ kind: "error", text: `The solver could not start: ${(error as Error).message}` });
      }
    })();
    serverBackend().then((backend) => {
      if (gone) return;
      setServer(backend);
      setServerHint(backend.name);
    }, (error: Error) => {
      // Without a server, the connection just fails, and nothing more is known.
      if (!gone) setServerHint(/connection/.test(error.message) ? "There is no server here" : error.message);
    });
    return () => {
      gone = true;
      running.current?.abort();
      created.dispose();
    };
  }, [open, newHand]);

  useEffect(() => stage.current!.setHands(hands, selected), [hands, selected]);
  useEffect(() => { stage.current!.grabbing = grabbing; }, [grabbing]);
  useEffect(() => { stage.current!.playing = playing; }, [playing]);

  const backend = onServer ? server : browser;
  const busy = status.kind === "running";

  async function run() {
    if (!backend || !shape || busy) return;
    const cancel = running.current = new AbortController(), states: Float32Array[] = [];
    const { ball, body, rest, triangles } = shape;
    const scene: Scene = {
      version: 1, fps: FPS, frameCount: MAX_SECONDS * FPS + 1, stillSpeed: STILL_SPEED,
      cloth: { positions: rest, triangles, density: DENSITY, start: start.positions },
      hands: hands.map(({ triangle, u, v, radius, target, force }) => ({ triangle, u, v, radius, target, force })),
      solver: SOLVER, constraints: FABRIC, colliders: [
        { type: "floor" },
        ...(ball ? [{ type: "sphere", ...ball }] : []),
        ...(body ? [{ type: "mesh-bvh", vertexCount: body.positions.length / 3, triangles: body.triangles, frames: body.positions }] : []),
      ],
    };
    const ids = hands.map((h) => h.id), began = performance.now();
    Object.assign(stage.current!, { states, complete: false, time: 0 });
    setPlaying(true);
    setStatus({ kind: "running", text: "Simulating…" });
    let last: State | undefined, end: End | undefined;
    try {
      for await (const event of backend.run(scene, { signal: cancel.signal })) {
        if (event.type === "warning") console.warn(event.message);
        if (event.type === "end") end = event;
        if (event.type !== "state") continue;
        last = event;
        states.push(event.positions);
        if (states.length % 10 === 1) {
          setStateCount(states.length);
          setReports(new Map(event.hands.map((report, i) => [ids[i]!, report])));
          setStatus({ kind: "running", text: `Simulating… ${event.time.toFixed(1)} s` });
        }
      }
    } catch (error) {
      if (running.current !== cancel) return; // another cloth was opened
      if (!cancel.signal.aborted) {
        stage.current!.complete = true;
        setStateCount(states.length);
        return setStatus({ kind: "error", text: (error as Error).message });
      }
    }
    if (running.current !== cancel || !last) return;
    stage.current!.complete = true;
    setStateCount(states.length);
    setReports(new Map(last.hands.map((report, i) => [ids[i]!, report])));
    const why = !end ? "Stopped" : end.reason === "still" ? "The cloth is still" : "Time limit reached";
    setStatus({ kind: "done", text: `${why}: ${last.time.toFixed(1)} s simulated in ` +
      `${((performance.now() - began) / 1000).toFixed(1)} s` });
  }

  // The state shown becomes the start of the next manipulation. The hands stay.
  function keep() {
    const { states, time, duration } = stage.current!;
    const positions = states[Math.round(Math.min(time, duration) * FPS)]!;
    setHistory((all) => [...all, { ...start, hands }]);
    setStart({ positions, hands });
    show(positions);
    setStatus({ kind: "idle", text: "Continuing from here. The hands keep holding and pulling" });
  }
  function undo() {
    const previous = history.at(-1)!;
    setHistory(history.slice(0, -1));
    setStart(previous);
    setHands(previous.hands);
    setSelected(null);
    show(previous.positions);
    setStatus({ kind: "idle", text: "Back to the manipulation before" });
  }
  const change = (id: number, changes: Partial<ShownHand>) =>
    setHands((all) => all.map((h) => h.id === id ? { ...h, ...changes } : h));
  const release = (id: number) => {
    setHands((all) => all.filter((h) => h.id !== id));
    if (selected === id) setSelected(null);
  };
  const played = stateCount > 1;

  return (
    <div className="app">
      <MenuBar menus={[
        { label: "Cloth", items: [{ label: "Choose…", action: () => setChoosing(true) },
          { label: "Start again", action: () => open(sample) }] },
        { label: "Edit", items: [{ label: "Undo manipulation", action: undo, disabled: busy || !history.length },
          { label: "Release all hands", action: () => { setHands([]); setSelected(null); }, disabled: busy || !hands.length }] },
      ]} />
      <Toolbar>
        <ToolButton label="Grab" hint="Click the cloth to grab it" pressed={grabbing} onClick={() => setGrabbing(!grabbing)} />
        {busy ? <ToolButton label="Stop" onClick={() => running.current?.abort()} />
          : <ToolButton primary label="Run" hint="Simulate from the start with these hands" disabled={!backend} onClick={run} />}
        <ToolButton label="Continue from here" hint="The state shown becomes the start of the next manipulation"
          disabled={busy || !played} onClick={keep} />
        <span role="status" className={`status ${status.kind}`}>{status.text}</span>
      </Toolbar>
      <div ref={parent} className={grabbing ? "stage grabbing" : "stage"} />
      <aside className="side">
        <Panel title="Hands">
          {!hands.length && <p>No hands yet. With Grab on, click the cloth, then drag the arrows to place the target.</p>}
          {hands.map((hand, i) => (
            <div key={hand.id} className={hand.id === selected ? "hand selected" : "hand"}
              style={{ "--color": hand.color } as React.CSSProperties}>
              <header>
                <button onClick={() => setSelected(hand.id)}>Hand {i + 1}</button>
                <button onClick={() => release(hand.id)} disabled={busy}>Release</button>
              </header>
              <Slider label="Force" unit="N" min={0} max={20} step={0.1} value={hand.force}
                onChange={(force) => change(hand.id, { force })} />
              <Slider label="Radius" unit="cm" min={0} max={20} step={0.5} value={hand.radius * 100}
                onChange={(cm) => change(hand.id, { radius: cm / 100 })} />
              <Report report={reports.get(hand.id)} />
            </div>
          ))}
        </Panel>
        <Panel title="Simulation">
          <Checkbox label="Run on the server, with CUDA" hint={serverHint} checked={onServer}
            disabled={busy || !server} onChange={setOnServer} />
        </Panel>
      </aside>
      <div className="timeline">
        <ToolButton label={playing ? "Pause" : "Play"} disabled={!played} onClick={() => setPlaying(!playing)} />
        <input ref={slider} type="range" min={0} max={0} step="any" defaultValue={0} disabled={!played} aria-label="Time"
          onInput={(e) => { setPlaying(false); stage.current!.playing = false; stage.current!.time = e.currentTarget.valueAsNumber; }} />
        <output ref={clock} />
      </div>
      {choosing && (
        <Dialog title="Choose a cloth" onClose={() => setChoosing(false)}>
          <div className="choices">
            {samples.map((s) => <button key={s.name} onClick={() => open(s)}>{s.name}<small>{s.description}</small></button>)}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Report({ report }: { report?: HandReport }) {
  if (!report) return null;
  const { distance, force, reached } = report;
  return <p>{reached ? "Holding" : `Pulling, ${(distance * 100).toFixed(0)} cm left`}, with {force.toFixed(1)} N</p>;
}
