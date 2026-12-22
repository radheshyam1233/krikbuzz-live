import "@fontsource-variable/space-grotesk/index.css";
import Voice from "./Voice.tsx";
import "@fontsource-variable/manrope/index.css";
import {
  Activity,
  Table2,
  Target,
  MessagesSquare,
  Sparkles,
  Trophy,
  Bell,
  UserRound,
  Pause,
  Play,
  Radio,
  ChartNoAxesColumn,
} from "lucide-react";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { DELIVERY_MS, next, buckets, teams, type Ball } from "./game.ts";
import "./style.css";
const base = "/api/matches/demo";
const saved = (key: string) => JSON.parse(localStorage.getItem(key) || "null");
async function api(path: string, data?: object) {
  const res = await fetch(path.startsWith("/") ? path : base + "/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + saved("auth")?.token,
    },
    body: JSON.stringify(data),
  });
  const out = await res.json();
  if (!res.ok) throw Error(out.error || "Request failed");
  return out;
}
const icons = [Activity, Table2, Target, MessagesSquare, Sparkles];
const tabs = ["Live feed", "Scorecard", "Predict", "Fan chat", "Ask"];

function Countdown({ deadline }: { deadline: number }) {
  const [now, update] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => update(Date.now()), 100);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.min(DELIVERY_MS, deadline - now));
  return (
    <span className="countdown">
      <i
        aria-hidden="true"
        style={{
          background:
            "conic-gradient(#dbff46 " +
            (left / DELIVERY_MS) * 360 +
            "deg, #ffffff38 0)",
        }}
      />
      {left ? "Next ball in " + Math.ceil(left / 1000) + "s" : "Bowling…"}
    </span>
  );
}
function Momentum({ balls }: { balls: Ball[] }) {
  const b = balls.at(-1)!;
  const recent = balls.filter((x) => x.innings === b.innings).slice(-12);
  const runs = recent.reduce((sum, x) => sum + x.runs, 0);
  const boundaries = recent.filter(
    (x) => x.result === "4" || x.result === "6",
  ).length;
  const wickets = recent.filter((x) => x.result === "W").length;
  return (
    <section className="momentum">
      <h2>
        <ChartNoAxesColumn />
        Scoring pulse
      </h2>
      <div className="pulseTotal">
        <b>
          {runs} {runs === 1 ? "run" : "runs"}
        </b>
        <span>
          Last {recent.length} {recent.length === 1 ? "delivery" : "deliveries"}
        </span>
      </div>
      <div className="bars" aria-label="Recent deliveries, oldest first">
        {recent.map((x) => (
          <div
            key={x.seq}
            className={"bar bar" + x.result}
            title={x.commentary}
          >
            <i style={{ height: 6 + x.runs * 10 }} />
            <b>{x.result}</b>
          </div>
        ))}
      </div>
      <div className="legend">
        <span>
          <i />
          {boundaries} {boundaries === 1 ? "boundary" : "boundaries"}
        </span>
        <span>
          <i />
          {wickets} {wickets === 1 ? "wicket" : "wickets"}
        </span>
      </div>
    </section>
  );
}
function Commentary({ balls, ai }: { balls: Ball[]; ai: boolean }) {
  const [frozen, freeze] = useState<Ball[] | null>(null);
  const heading = useRef<HTMLDivElement>(null);
  const live = useRef(balls);
  live.current = balls;
  const manual = useRef(false);
  useEffect(() => {
    function read() {
      const top = heading.current?.parentElement?.getBoundingClientRect().top;
      if (top === undefined || manual.current) return;
      if (top < -12) freeze((old) => old ?? live.current);
      else if (top > 12) freeze(null);
    }
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  const visible = frozen ?? balls,
    latest = visible.at(-1)!;
  const unseen = Math.max(0, balls.at(-1)!.seq - latest.seq);
  function toggle() {
    if (!frozen) {
      manual.current = true;
      freeze(balls);
      return;
    }
    manual.current = false;
    heading.current?.parentElement?.scrollIntoView({
      block: "start",
      behavior: "instant",
    });
    freeze(null);
  }
  return (
    <section className="commentary">
      <div className="feedHeading" ref={heading}>
        <h2>
          <Activity />
          Ball by ball
        </h2>
        <button onClick={toggle} aria-pressed={!!frozen}>
          {frozen ? <Play /> : <Pause />}
          {frozen
            ? unseen
              ? "Show " + unseen + " new"
              : "Resume feed"
            : "Pause feed"}
        </button>
      </div>
      <p>
        {frozen
          ? "Feed paused · Score stays live"
          : (ai ? "Gemini + instant match updates" : "Instant match updates") +
            " · Latest first"}
      </p>
      <div aria-live="polite" className="sr-only">
        {latest.commentary} {latest.score.runs} for {latest.score.wickets}
      </div>
      {visible
        .slice(-20)
        .reverse()
        .map((x) => (
          <div className="line" key={x.seq} data-seq={x.seq}>
            <small>
              {x.over - 1}.{x.ball}
            </small>
            <Badge ball={x} />
            <span className="grow">{x.commentary}</span>
            <b>
              {x.score.runs}/{x.score.wickets}
            </b>
          </div>
        ))}
    </section>
  );
}
function App() {
  const [deadline, setDeadline] = useState(0);
  const [event, setEvent] = useState<number | null>(null);

  const [balls, setBalls] = useState<Ball[]>(saved("balls") || []),
    [status, setStatus] = useState("Connecting"),
    [tab, setTab] = useState(tabs[0]),
    [auth, setAuth] = useState(saved("auth")),
    [signup, setSignup] = useState(false),
    [error, setError] = useState(""),
    [rows, setRows] = useState<any[]>([]),
    [chat, setChat] = useState<any[]>([]),
    [picks, setPicks] = useState<any[]>([]),
    [question, setQuestion] = useState(""),
    [reply, setReply] = useState(""),
    [ai, setAi] = useState(false),
    [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const modal = useRef<HTMLDialogElement>(null),
    end = useRef<HTMLDivElement>(null);
  const b = balls.at(-1),
    s = b?.score,
    target = s && next(s);
  function show(e: any) {
    setError(e.message || "Check your connection.");
  }
  async function act(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      show(e);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let seq = 0,
      ws: WebSocket,
      timer: number,
      dead = false;
    async function connect() {
      try {
        const sent = Date.now();
        const [match] = await api("/api/matches");
        const offset = (Date.now() + sent) / 2 - match.serverTime;
        setDeadline(match.nextAt + offset);
        setEvent(null);
        if (dead) return;
        setAi(match.ai);
        if (!seq || seq > match.latest.seq) {
          seq = Math.max(0, match.latest.seq - 40);
          setBalls([]);
        }
        ws = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            seq,
        );
        ws.onopen = () => {
          setStatus("Live");
          api("summary").then(setSummary).catch(show);
          api("leaderboard").then(setRows).catch(show);
          api("chat").then(setChat).catch(show);
        };
        ws.onmessage = (e) => {
          const m = JSON.parse(e.data);
          if (m.type === "ball") {
            if (m.seq !== seq + 1) {
              ws.close();
              return;
            }
            seq = m.seq;
            if (m.seq > match.latest.seq) {
              setDeadline((m.nextAt ?? m.at + DELIVERY_MS) + offset);
              if (Date.now() - m.at - offset < 1200) setEvent(m.seq);
            }
            setBalls((old) => [...old.slice(-39), m]);
          }
          if (m.type === "commentary")
            setBalls((old) =>
              old.map((x) =>
                x.seq === m.seq ? { ...x, commentary: m.commentary } : x,
              ),
            );
          if (m.type === "leaderboard") setRows(m.rows);
          if (m.type === "summary") setSummary(m);
          if (m.type === "chat")
            setChat((old) => [
              ...old.filter((x) => x.id !== m.id).slice(-59),
              m,
            ]);
        };
        ws.onclose = retry;
      } catch {
        retry();
      }
    }
    function retry() {
      if (!dead) {
        setStatus("Offline");
        timer = window.setTimeout(connect, 1800);
      }
    }
    connect();
    return () => {
      dead = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, []);
  useEffect(() => {
    if (b) localStorage.setItem("balls", JSON.stringify(balls));
  }, [balls]);
  const revision = useRef(0);
  const settlement = b && (b.closed || s?.ended) ? b.seq : 0;
  useEffect(() => {
    const id = ++revision.current;
    if (auth && status === "Live")
      api("predictions")
        .then((rows) => {
          if (id === revision.current) setPicks(rows);
        })
        .catch(show);
    else if (!auth) setPicks([]);
    return () => {
      revision.current++;
    };
  }, [auth, target?.innings, target?.over, status, settlement]);
  useEffect(() => {
    if (end.current) end.current.scrollTop = end.current.scrollHeight;
  }, [chat, tab]);
  function login() {
    setError("");
    modal.current?.showModal();
  }
  function ask(q: string) {
    setQuestion(q);
    setReply("");
    if (!auth) return login();
    act(async () => {
      const a = await api("ask", { question: q });
      setReply(a.answer + " · Ball #" + a.seq);
    });
  }
  function predict(bucket: string) {
    if (!auth) return login();
    act(async () => {
      const p = await api("predictions", { ...target, bucket });
      revision.current++;
      setPicks((old) =>
        [
          p,
          ...old.filter((x) => x.innings !== p.innings || x.over !== p.over),
        ].slice(0, 10),
      );
    });
  }

  const [alerts, setAlerts] = useState(false);
  const supported =
    "PushManager" in window &&
    "Notification" in window &&
    "serviceWorker" in navigator;
  useEffect(() => {
    if (supported)
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setAlerts(!!sub))
        .catch(show);
  }, []);
  function toggleAlerts() {
    if (!auth) return login();
    act(async () => {
      if (!alerts && (await Notification.requestPermission()) !== "granted")
        throw Error(
          "Allow notifications in browser settings to get wicket alerts.",
        );
      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (alerts) {
        if (subscription) {
          await api("alerts", { enabled: false, subscription });
          await subscription.unsubscribe();
        }
        setAlerts(false);
      } else {
        const { publicKey } = await api("alerts");
        subscription ??= await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: publicKey,
        });
        try {
          await api("alerts", { enabled: true, subscription });
          setAlerts(true);
        } catch (e) {
          await subscription.unsubscribe();
          throw e;
        }
      }
    });
  }
  const pick = picks.find(
    (p) => p.innings === target?.innings && p.over === target?.over,
  );
  const page = tabs.indexOf(tab);
  const titles = [
    "Match centre",
    "Scorecard",
    "Predictions",
    "Fan chat",
    "Ask the match",
  ];
  const prediction = target && (
    <section className="prediction">
      <h2>
        <Target />
        Predict the over
      </h2>
      <p>
        Innings {target.innings} · <strong>Over {target.over}</strong> ·{" "}
        {teams[(target.innings - 1) % 2]}
      </p>
      <div className="pickPrompt">
        {pick ? "Your prediction is locked" : "How many runs will they score?"}
      </div>
      <div className="flex gap-2 my-4">
        {buckets.map((x) => (
          <button
            aria-pressed={pick?.bucket === x}
            className={"pick " + (pick?.bucket === x ? "chosen" : "")}
            disabled={!!pick || busy || status !== "Live"}
            key={x}
            onClick={() => predict(x)}
          >
            {x}
          </button>
        ))}
      </div>
      <p>
        {pick
          ? pick.bucket + " runs · Results after over " + target.over
          : "10 pts for a match · 3 pts for a neighbouring range"}
      </p>
    </section>
  );
  const board = (
    <section className="board">
      <h2>
        <Trophy />
        Leaderboard
      </h2>
      {!rows.length && <p>First scores appear after a predicted over.</p>}
      {rows.slice(0, tab === "Predict" ? 100 : 5).map((r, i) => (
        <div className="line" key={r.id}>
          <b>{i + 1}</b>
          <span className="grow">{r.name}</span>
          <strong>{r.points} pts</strong>
        </div>
      ))}
    </section>
  );
  return (
    <div className={"app page" + page}>
      <header>
        <div className="wrap flex items-center justify-between">
          <div className="brand">
            <i />
            krikbuzz <em>LIVE</em>
          </div>
          <nav>
            {tabs.map((t, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => {
                    if (tab !== t) window.scrollTo(0, 0);
                    setTab(t);
                    setError("");
                  }}
                >
                  <Icon />
                  {t}
                </button>
              );
            })}
          </nav>
          <button
            className="login"
            onClick={() => {
              if (auth) {
                setAuth(null);
                localStorage.removeItem("auth");
                setReply("");
              } else login();
            }}
          >
            <UserRound />
            {auth ? "Sign out" : "Sign in"}
          </button>
        </div>
      </header>
      <main className="wrap">
        <div className="titlebar flex items-center justify-between">
          <h1>{titles[page]}</h1>
          <span
            role="status"
            className={"status " + (status === "Live" ? "on" : "")}
          >
            <Radio />
            {status}
          </span>
        </div>
        {status === "Offline" && (
          <p role="alert">Reconnecting · Showing the last saved score.</p>
        )}
        {b && s ? (
          <>
            <div className={page === 0 ? "feature" : "compact"}>
              <article>
                <div className="relative">
                  <div className="flex items-center justify-between">
                    <small>T20 DEMO &nbsp; / &nbsp; INNINGS {b.innings}</small>
                    {status === "Live" && <Countdown deadline={deadline} />}
                  </div>
                  <h2>
                    {s.team} <span>vs {teams[b.innings % 2]}</span>
                  </h2>
                  <div className="score">
                    <strong
                      key={b.seq}
                      className={event === b.seq ? "scoreChange" : ""}
                    >
                      {s.runs}/{s.wickets}
                    </strong>{" "}
                    <span>{b.overs} ov</span>
                    {event === b.seq && ["4", "6", "W"].includes(b.result) && (
                      <em key={"hit" + b.seq} className={"hit r" + b.result}>
                        {b.result === "W"
                          ? "WICKET"
                          : b.result === "6"
                            ? "SIX"
                            : "FOUR"}
                      </em>
                    )}
                  </div>
                  <div className="stats">
                    <ChartNoAxesColumn />
                    <span>
                      CRR &nbsp;<b>{b.rate}</b>
                    </span>
                    <span>
                      {s.ended
                        ? "Innings complete"
                        : s.bat[s.strike].name +
                          " *  " +
                          s.bat[s.strike].runs +
                          " (" +
                          s.bat[s.strike].balls +
                          ")"}
                    </span>
                  </div>
                </div>
                <div className="strip">
                  <small>OVER {b.over}</small>
                  {balls
                    .filter((x) => x.innings === b.innings && x.over === b.over)
                    .map((x) => (
                      <Badge key={x.seq} ball={x} />
                    ))}
                  <b className="ml-auto">
                    {b.total} {b.total === 1 ? "run" : "runs"}
                  </b>
                </div>
              </article>
              {page === 0 && <Momentum balls={balls} />}
            </div>

            {error && <p role="alert">{error}</p>}
            <div key={page} className="workspace">
              <div className="grid gap-4 min-w-0">
                {tab === tabs[0] && <Commentary balls={balls} ai={ai} />}
                {tab === "Scorecard" && (
                  <section>
                    <h2>{s.team}</h2>
                    <table>
                      <thead>
                        <tr>
                          <th>Batter</th>
                          <th>R</th>
                          <th>B</th>
                          <th>SR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.bat.map((p, i) => (
                          <tr
                            key={i}
                            className={
                              !s.ended && s.strike === i ? "striker" : ""
                            }
                          >
                            <td>
                              {p.name}
                              {p.out
                                ? " · out"
                                : !s.ended && i === s.strike
                                  ? " *"
                                  : ""}
                            </td>
                            <td>{p.runs}</td>
                            <td>{p.balls}</td>
                            <td>
                              {p.balls
                                ? ((100 * p.runs) / p.balls).toFixed(1)
                                : "–"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p>
                      Extras {s.runs - s.bat.reduce((n, p) => n + p.runs, 0)} ·{" "}
                      {s.legal} legal balls
                    </p>
                  </section>
                )}
                {tab === "Predict" && (
                  <>
                    {prediction}
                    <section>
                      <h2>My picks</h2>
                      {!picks.length && <p>No predictions yet.</p>}
                      {picks.map((p) => (
                        <div className="line" key={p.innings + "-" + p.over}>
                          <span className="grow">
                            Innings {p.innings} · Over {p.over}
                            <br />
                            <strong>{p.bucket} runs</strong>
                          </span>
                          <b>
                            {p.voided
                              ? "Over cancelled"
                              : p.points != null
                                ? p.points + " pts"
                                : p.innings === b.innings && p.over === b.over
                                  ? "In play"
                                  : "Locked"}
                          </b>
                        </div>
                      ))}
                    </section>
                  </>
                )}
                {tab === "Fan chat" && (
                  <section className="chatBox">
                    <h2>
                      <MessagesSquare />
                      Live conversation
                    </h2>
                    <div
                      ref={end}
                      role="log"
                      className="max-h-80 overflow-auto"
                    >
                      {!chat.length && <p>Start the conversation.</p>}
                      {chat.map((m) => (
                        <div key={m.id} className="py-2">
                          <b>{m.name}</b>
                          <span>{m.text}</span>
                        </div>
                      ))}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const f = e.currentTarget;
                        if (!auth) return login();
                        act(async () => {
                          await api("chat", {
                            text: new FormData(f).get("text"),
                          });
                          f.reset();
                        });
                      }}
                    >
                      <input
                        name="text"
                        required
                        maxLength={280}
                        aria-label="Message"
                        placeholder="Share a thought…"
                      />
                      <button disabled={busy}>Send</button>
                    </form>
                  </section>
                )}
                {tab === "Ask" && (
                  <section className="askBox">
                    <h2>
                      <Sparkles />
                      What would you like to know?
                    </h2>
                    <p>
                      Ask about the score, the last ball or the leading batter.
                    </p>
                    {[
                      "Who is the top scorer?",
                      "Run rate",
                      "Last ball",
                      "Score",
                    ].map((q) => (
                      <button className="chip" key={q} onClick={() => ask(q)}>
                        {q}
                      </button>
                    ))}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        ask(question);
                      }}
                    >
                      <textarea
                        rows={2}
                        maxLength={240}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            e.currentTarget.form?.requestSubmit();
                          }
                        }}
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                        required
                        aria-label="Question"
                        placeholder="Ask about this innings…"
                      />
                      <button disabled={busy}>Ask</button>
                    </form>

                    <div role="status" className="answer">
                      {busy ? "Checking…" : reply}
                    </div>
                    <Voice
                      key={auth?.user.id ?? "visitor"}
                      ai={ai}
                      signedIn={!!auth}
                      login={login}
                      busy={busy}
                      ask={ask}
                      preview={setQuestion}
                    />
                  </section>
                )}
              </div>
              <aside className="grid gap-4">
                {page === 0 && prediction}
                {page === 2 && board}
                {page !== 0 && <Momentum balls={balls} />}
                {page === 0 && board}
                <section className="alerts">
                  <h2>
                    <Bell />
                    Wicket alerts
                  </h2>
                  <p>
                    Get notified when a wicket falls, even with this tab closed.
                  </p>
                  {supported ? (
                    <button
                      className="chip"
                      aria-pressed={alerts}
                      disabled={busy}
                      onClick={toggleAlerts}
                    >
                      {alerts ? "Turn off alerts" : "Enable alerts"}
                    </button>
                  ) : (
                    <p>Push is unavailable in this browser.</p>
                  )}
                </section>

                {summary && (
                  <section>
                    <h2>Innings {summary.innings} recap</h2>
                    <p>{summary.title}</p>
                    <small>{summary.ai ? "Gemini picks" : "Highlights"}</small>
                    {summary.highlights.map((h: any) => (
                      <div className="line" key={h.seq}>
                        {h.line}
                      </div>
                    ))}
                  </section>
                )}
              </aside>
            </div>
          </>
        ) : (
          <p>Loading match…</p>
        )}
      </main>
      <dialog ref={modal}>
        <button
          className="float-right"
          aria-label="Close"
          onClick={() => modal.current?.close()}
        >
          ✕
        </button>
        <h2>{signup ? "Create account" : "Sign in"}</h2>
        <form
          className="flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            act(async () => {
              const a = await api(
                "/api/auth/" + (signup ? "signup" : "login"),
                Object.fromEntries(new FormData(f)),
              );
              localStorage.setItem("auth", JSON.stringify(a));
              setAuth(a);
              modal.current?.close();
              f.reset();
            });
          }}
        >
          {signup && (
            <input
              required
              name="name"
              aria-label="Name"
              placeholder="Display name"
            />
          )}
          <input
            required
            type="email"
            name="email"
            aria-label="Email"
            placeholder="Email"
          />
          <input
            required
            type="password"
            minLength={8}
            name="password"
            aria-label="Password"
            placeholder="Password · 8+ characters"
          />
          <button disabled={busy}>{signup ? "Join" : "Sign in"}</button>
        </form>
        <p role="alert">{error}</p>
        <button
          className="chip"
          onClick={() => {
            setSignup(!signup);
            setError("");
          }}
        >
          {signup ? "Already registered? Sign in" : "Create a fan account"}
        </button>
      </dialog>
    </div>
  );
}
function Badge({ ball }: { ball: Ball }) {
  return <span className={"badge r" + ball.result}>{ball.result}</span>;
}
createRoot(document.getElementById("root")!).render(<App />);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
