export const DELIVERY_MS = 3000;
export const buckets = ["0-5", "6-10", "11+"];
export const teams = ["Mumbai Waves", "Delhi Falcons"];
const players = [
  "A. Rao",
  "V. Shah",
  "S. Gill",
  "K. Roy",
  "M. Das",
  "R. Singh",
  "P. Sen",
  "T. Bose",
  "J. Kumar",
  "N. Jain",
  "H. Ali",
];
export const points = (pick: string, runs: number) =>
  [10, 3, 0][
    Math.abs(buckets.indexOf(pick) - (runs < 6 ? 0 : runs < 11 ? 1 : 2))
  ];
export function fresh(innings = 1) {
  return {
    innings,
    team: teams[(innings - 1) % 2],
    runs: 0,
    wickets: 0,
    legal: 0,
    overRuns: 0,
    ended: false,
    strike: 0,
    other: 1,
    bat: players.map((name) => ({ name, runs: 0, balls: 0, out: false })),
  };
}
export type Score = ReturnType<typeof fresh>;
export function next(s: Score) {
  // At six legal balls the next over is still open until its first delivery (including a wide).
  if (!s.ended && s.legal > 0 && s.legal % 6 === 0 && s.overRuns === 0)
    return { innings: s.innings, over: s.legal / 6 + 1 };
  return s.ended || s.legal >= 114
    ? { innings: s.innings + 1, over: 1 }
    : { innings: s.innings, over: Math.floor(s.legal / 6) + 2 };
}
export function deliver(previous: Score, result: string, seq: number) {
  const s = previous.ended
    ? fresh(previous.innings + 1)
    : structuredClone(previous);
  const over = Math.floor(s.legal / 6) + 1,
    ball = (s.legal % 6) + 1;
  const batter = s.bat[s.strike],
    legal = result !== "Wd",
    runs = legal ? Number(result) || 0 : 1;
  s.runs += runs;
  s.overRuns += runs;
  if (legal) {
    s.legal++;
    batter.balls++;
    batter.runs += runs;
    if (result === "W") {
      batter.out = true;
      s.wickets++;
      s.strike = s.wickets + 1;
    }
    if (runs % 2) [s.strike, s.other] = [s.other, s.strike];
  }
  const closed = legal && ball === 6,
    total = s.overRuns;
  if (closed) {
    s.overRuns = 0;
    [s.strike, s.other] = [s.other, s.strike];
  }
  s.ended = s.legal === 120 || s.wickets === 10;
  return {
    type: "ball",
    seq,
    innings: s.innings,
    over,
    ball,
    result,
    runs,
    legal,
    batter: batter.name,
    score: s,
    closed,
    total,
    overs: Math.floor(s.legal / 6) + "." + (s.legal % 6),
    rate: s.legal ? ((6 * s.runs) / s.legal).toFixed(2) : "0.00",
    commentary:
      result === "W"
        ? batter.name + " is out!"
        : !legal
          ? "Wide. One extra for " + s.team + "."
          : batter.name +
            ({
              "0": " plays a dot.",
              "1": " takes a single.",
              "2": " adds two.",
              "3": " collects three.",
              "4": " hits a four!",
              "6": " clears the rope for six!",
            }[result] || ""),
    at: Date.now(),
  };
}
export type Ball = ReturnType<typeof deliver>;
export function facts(b: Ball) {
  const s = b.score,
    top = s.bat.filter((p) => p.balls).sort((a, c) => c.runs - a.runs)[0];
  return {
    top: top
      ? top.name + " leads with " + top.runs + " runs."
      : "No batter has faced a legal ball yet.",
    score:
      s.team +
      " are " +
      s.runs +
      " for " +
      s.wickets +
      " in " +
      b.overs +
      " overs.",
    rate: "Current run rate is " + b.rate + ".",
    last:
      b.batter +
      " faced the latest delivery. Result: " +
      b.result +
      " (" +
      b.runs +
      " runs).",
    over: "The latest over has yielded " + b.total + " runs.",
  };
}
