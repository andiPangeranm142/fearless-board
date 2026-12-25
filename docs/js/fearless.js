// FEARLESS BOARD - pure draft engine + win-rate model.
// No DOM, no fetch. Imported by app.js in the browser and by node tests.
// Fearless rules (verified in DATA_SPEC section 3):
//  - Picks lock for BOTH teams for the rest of the series once a game ends.
//  - Bans reset every game and may repeat across games.
//  - Draft order per game (20 steps): BBBBBBPPPPPPBBBBPPPP with the
//    standard snake: bans B,R,B,R,B,R; picks B,R,R,B,B,R; bans R,B,R,B;
//    picks R,B,B,R.

export const DRAFT_STEPS = [
  { type: "ban", team: "blue" }, { type: "ban", team: "red" },
  { type: "ban", team: "blue" }, { type: "ban", team: "red" },
  { type: "ban", team: "blue" }, { type: "ban", team: "red" },
  { type: "pick", team: "blue" }, { type: "pick", team: "red" },
  { type: "pick", team: "red" }, { type: "pick", team: "blue" },
  { type: "pick", team: "blue" }, { type: "pick", team: "red" },
  { type: "ban", team: "red" }, { type: "ban", team: "blue" },
  { type: "ban", team: "red" }, { type: "ban", team: "blue" },
  { type: "pick", team: "red" }, { type: "pick", team: "blue" },
  { type: "pick", team: "blue" }, { type: "pick", team: "red" },
];

export const SERIES_TARGET = { BO3: 2, BO5: 3 };
export const MAX_GAMES = { BO3: 3, BO5: 5 };

export function createSeries({ format = "BO5", blueTeam = null, redTeam = null } = {}) {
  return {
    format,
    blueTeam,
    redTeam,
    // Sides are set per game: each game records which team is on blue
    // and which is on red. Game 1 starts on the series assignment
    // (Cloud9 Kia on blue by default in the app); later games inherit
    // the previous game's sides until the user swaps them.
    games: [{ number: 1, steps: [], winner: null, blueTeam, redTeam }],
    currentGame: 1,
    locked: [], // champion ids picked in finished games (both teams)
    score: { blue: 0, red: 0 },
    seriesWinner: null,
    createdAt: new Date().toISOString(),
  };
}

// Which team is on each side in one game. A game saved before per-game
// sides existed has no side fields and falls back to the series-level
// assignment, so old saved scenarios still load.
export function gameSides(series, game = currentGameState(series)) {
  return {
    blue: game.blueTeam ?? series.blueTeam,
    red: game.redTeam ?? series.redTeam,
  };
}

// Which series-level slot ("blue" | "red") a team occupies. Score and
// seriesWinner are keyed by series slot, so a win counts for the same
// team no matter which side it played on in that game.
export function seriesSlotForTeam(series, teamId) {
  if (teamId === series.blueTeam) return "blue";
  if (teamId === series.redTeam) return "red";
  return null;
}

export function teamScore(series, teamId) {
  const slot = seriesSlotForTeam(series, teamId);
  return slot === null ? 0 : series.score[slot];
}

// True when any game plays on sides other than the series assignment
// (used to treat a side swap as unsaved work).
export function sidesDiffer(series) {
  return series.games.some((g) => {
    const s = gameSides(series, g);
    return s.blue !== series.blueTeam || s.red !== series.redTeam;
  });
}

// Swap which team is on blue for the CURRENT game only. Steps are
// recorded by slot (blue/red), so a swap relabels the sides without
// moving any pick or ban, and undo restores the previous sides. Sides
// freeze once the game has a winner: swapping after that would relabel
// a decided game.
export function swapGameSides(series) {
  const g = currentGameState(series);
  if (series.seriesWinner) return { ok: false, reason: "series already decided" };
  if (g.winner) return { ok: false, reason: "game already decided; sides are locked" };
  const sides = gameSides(series, g);
  g.blueTeam = sides.red;
  g.redTeam = sides.blue;
  return { ok: true };
}

export function currentGameState(series) {
  return series.games[series.games.length - 1];
}

export function currentStep(series) {
  const g = currentGameState(series);
  if (g.steps.length >= DRAFT_STEPS.length) return null;
  return { ...DRAFT_STEPS[g.steps.length], index: g.steps.length };
}

export function gameComplete(series) {
  return currentGameState(series).steps.length >= DRAFT_STEPS.length;
}

export function picksOf(series, game = currentGameState(series)) {
  return game.steps.filter((s) => s.type === "pick");
}

export function bansOf(series, game = currentGameState(series)) {
  return game.steps.filter((s) => s.type === "ban");
}

export function usedInGame(series) {
  const g = currentGameState(series);
  return new Set(g.steps.map((s) => s.champion));
}

// A champion locked by Fearless (picked in an earlier game) is out of
// the series pool entirely: it can be neither picked nor banned again,
// matching the pool count the UI shows. Bans themselves never lock, so
// a champion banned in an earlier game is free again in the next game.
export function canUse(series, championId) {
  const step = currentStep(series);
  if (!step || series.seriesWinner) return { ok: false, reason: "draft is not active" };
  if (usedInGame(series).has(championId)) {
    return { ok: false, reason: "already used in this game" };
  }
  if (series.locked.includes(championId)) {
    return { ok: false, reason: "locked by Fearless: picked in an earlier game" };
  }
  return { ok: true, step };
}

export function applyAction(series, championId) {
  const check = canUse(series, championId);
  if (!check.ok) return { ok: false, reason: check.reason };
  currentGameState(series).steps.push({
    type: check.step.type,
    team: check.step.team,
    champion: championId,
    index: check.step.index,
  });
  return { ok: true, step: check.step };
}

// Lock the finished game's picks, then open the next game if the series
// is still undecided. Returns { ok, reason }. Every precondition is
// checked BEFORE any mutation: a rejected call leaves the series
// untouched (no picks locked, no game added).
export function nextGame(series) {
  if (!gameComplete(series)) return { ok: false, reason: "current game is not finished" };
  const g = currentGameState(series);
  if (!g.winner) return { ok: false, reason: "record the winner before starting the next game" };
  if (series.seriesWinner) return { ok: false, reason: "series already decided" };
  if (series.games.length >= MAX_GAMES[series.format]) {
    return { ok: false, reason: "no more games in this series" };
  }
  for (const p of picksOf(series, g)) {
    if (!series.locked.includes(p.champion)) series.locked.push(p.champion);
  }
  // The next game inherits the finished game's sides (a swapped series
  // stays swapped until the user swaps back); the series default is
  // restored only by reset or a new series.
  const sides = gameSides(series, g);
  series.games.push({ number: series.games.length + 1, steps: [], winner: null, blueTeam: sides.blue, redTeam: sides.red });
  series.currentGame = series.games.length;
  return { ok: true };
}

export function recordWinner(series, team) {
  const g = currentGameState(series);
  if (!gameComplete(series)) return { ok: false, reason: "game is not finished" };
  if (g.winner) return { ok: false, reason: "winner already recorded" };
  if (team !== "blue" && team !== "red") return { ok: false, reason: "unknown team" };
  g.winner = team;
  // Credit the win to the team, not the slot: when this game swapped
  // sides, the blue slot belongs to the series red team, and vice versa.
  const sides = gameSides(series, g);
  const slot = seriesSlotForTeam(series, sides[team]) ?? team;
  series.score[slot] += 1;
  if (series.score[slot] >= SERIES_TARGET[series.format]) {
    series.seriesWinner = slot;
  }
  return { ok: true };
}

export function seriesOver(series) {
  if (series.seriesWinner) return true;
  // The last allowed game only ends the series once its winner is
  // recorded; a started but undecided final game is still in play.
  const g = currentGameState(series);
  return series.games.length >= MAX_GAMES[series.format] && Boolean(g.winner);
}

// --- Undo / redo: snapshot based -------------------------------------------
export function snapshot(series) {
  return JSON.parse(JSON.stringify(series));
}

export function restore(snapshotData) {
  // Validate the complete series invariants BEFORE returning anything:
  // an invalid scenario must never replace a valid current draft
  // (Junie frontend review #13). Every field the board reads is
  // checked: format, games, per-game steps, score, locked list.
  const s = JSON.parse(JSON.stringify(snapshotData));
  const bad = () => { throw new Error("invalid scenario"); };
  if (!s || typeof s !== "object") bad();
  if (s.format !== "BO3" && s.format !== "BO5") bad();
  if (!Array.isArray(s.games) || s.games.length === 0
      || s.games.length > MAX_GAMES[s.format]) bad();
  if (!s.score || typeof s.score.blue !== "number"
      || typeof s.score.red !== "number") bad();
  if (!Array.isArray(s.locked)
      || s.locked.some((c) => typeof c !== "string" || !c)) bad();
  if (typeof s.currentGame !== "number" || s.currentGame < 1
      || s.currentGame > s.games.length) bad();
  s.games.forEach((g, gi) => {
    if (typeof g.number !== "number" || g.number !== gi + 1) bad();
    if (!Array.isArray(g.steps) || g.steps.length > DRAFT_STEPS.length) bad();
    if (g.winner !== null && g.winner !== "blue" && g.winner !== "red") bad();
    // Per-game sides are optional (old scenarios have none) but when
    // present they must name two different teams from this series.
    if (g.blueTeam !== undefined || g.redTeam !== undefined) {
      if (typeof g.blueTeam !== "string" || !g.blueTeam
          || typeof g.redTeam !== "string" || !g.redTeam) bad();
      if (g.blueTeam === g.redTeam) bad();
      const seriesTeams = [s.blueTeam, s.redTeam].filter((t) => typeof t === "string" && t);
      if (seriesTeams.length === 2
          && (!seriesTeams.includes(g.blueTeam) || !seriesTeams.includes(g.redTeam))) bad();
    }
    g.steps.forEach((st, i) => {
      if (!st || (st.type !== "pick" && st.type !== "ban")) bad();
      if (st.team !== "blue" && st.team !== "red") bad();
      if (typeof st.champion !== "string" || !st.champion) bad();
      if (typeof st.index !== "number" || st.index !== i) bad();
    });
  });
  return s;
}

// --- Win-rate model ---------------------------------------------------------
export function sigmoid(x) {
  return 1 / (1 + Math.exp(-x));
}

// Logistic model from model.json. teamStrength is a map team_id -> centered
// strength (win rate minus 0.5), or null to ignore team strength.
export function predictWinRate(model, { bluePicks, redPicks, blueTeam, redTeam, teamStrength = null }) {
  const contrib = model.champion_contrib || {};
  let logit = model.intercept ?? 0;
  logit += model.blue_side ?? 0;
  for (const c of bluePicks) logit += contrib[c] ?? 0;
  for (const c of redPicks) logit -= contrib[c] ?? 0;
  if (teamStrength && blueTeam && redTeam) {
    const s = (teamStrength[blueTeam] ?? 0) - (teamStrength[redTeam] ?? 0);
    logit += (model.team_strength ?? 0) * s;
  }
  return sigmoid(logit);
}

export function winRateForSeries(model, series, teamStrength = null) {
  const g = currentGameState(series);
  const sides = gameSides(series, g);
  const bluePicks = g.steps.filter((s) => s.type === "pick" && s.team === "blue").map((s) => s.champion);
  const redPicks = g.steps.filter((s) => s.type === "pick" && s.team === "red").map((s) => s.champion);
  const p = predictWinRate(model, {
    bluePicks, redPicks,
    blueTeam: sides.blue, redTeam: sides.red, teamStrength,
  });
  return { blue: p, red: 1 - p, bluePicks: bluePicks.length, redPicks: redPicks.length };
}

export function fmtPct(x) {
  return `${(x * 100).toFixed(1)}%`;
}

// Format seconds as m:ss. Rounds the TOTAL first: rounding seconds after
// splitting minutes can produce "25:60" (1559.5 s must render "26:00").
export function fmtTime(s) {
  const total = Math.round(s);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// Missing objective values render as "n/a", never "NaN:NaN" or "0.0%".
export function fmtTimeOrNA(s) {
  return s === null || s === undefined ? "n/a" : fmtTime(s);
}

// Title for a How to Win card. A deny card compares the opponent win
// rate when the champion was locked in Game 1 against when it stayed
// open, so the recommendation must follow the sign of the shift:
// denying only helps when the locked rate is lower. Cards shipped
// before this rule all carry a "Deny ..." title in the aggregate, so
// the title is derived here instead of trusted from the data.
export function cardTitle(card) {
  if (!card || card.type !== "deny" || !card.champion) return card?.title || "";
  const delta = card.delta_winrate;
  if (delta === undefined || delta === null) return card.title || "";
  if (delta < 0) return `Pick-lock ${card.champion} in Game 1 to deny it`;
  if (delta > 0) return `Do not pick-lock ${card.champion} in Game 1 to deny it`;
  return `No clear deny signal on ${card.champion}`;
}

// Stats line for a How to Win card. The 95% interval belongs to the
// denied-group win rate (Wilson interval on wins_denied / n_denied), not
// to the win-rate shift, so it is labelled as such and shown with both
// group sizes. Returns "" when the card carries no rate.
export function formatCardStats(card) {
  if (card.rate === undefined || card.rate === null) return "";
  const parts = [`Rate <strong class="num">${fmtPct(card.rate)}</strong>`];
  const delta = card.delta_winrate;
  if (delta !== undefined && delta !== null) {
    const pts = (delta * 100).toFixed(1);
    parts.push(`Win-rate shift <strong class="num">${pts > 0 ? "+" : ""}${pts} pts</strong>`);
  }
  const ev = card.evidence && typeof card.evidence === "object" ? card.evidence : null;
  if (ev && ev.n_denied !== undefined) {
    parts.push(`Denied <strong class="num">${ev.wins_denied}/${ev.n_denied}</strong>, open <strong class="num">${ev.wins_available}/${ev.n_available}</strong>`);
  } else {
    parts.push(`Sample <strong class="num">n=${card.n}</strong>`);
  }
  if (card.interval) {
    parts.push(`95% interval on denied rate <strong class="num">${fmtPct(card.interval[0])} to ${fmtPct(card.interval[1])}</strong>`);
  }
  return parts.join(" · ");
}

// How-to-Win evidence arrives as a string in fixtures and as a structured
// object in the real aggregates. Format it as a short factual line; never
// let an object leak into the page as "[object Object]".
export function formatEvidence(card) {
  const ev = card?.evidence;
  if (!ev) return "";
  if (typeof ev === "string") return ev;
  if (typeof ev === "object") {
    if (ev.n_denied !== undefined) {
      return `Evidence: denied ${ev.wins_denied}/${ev.n_denied} won; open ${ev.wins_available}/${ev.n_available} won.`;
    }
    if (ev.game1_n !== undefined) {
      return `Evidence: ${ev.wins} wins in ${card.n} later games; Game 1 rate ${fmtPct(ev.game1_rate)} (n=${ev.game1_n}).`;
    }
  }
  return "";
}
