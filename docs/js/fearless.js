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
    games: [{ number: 1, steps: [], winner: null }],
    currentGame: 1,
    locked: [], // champion ids picked in finished games (both teams)
    score: { blue: 0, red: 0 },
    seriesWinner: null,
    createdAt: new Date().toISOString(),
  };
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

// A champion can be picked only if it is not locked from an earlier game
// and not already used (picked or banned) in this game. A ban only needs
// the champion to be unused in this game; bans repeat across games.
export function canUse(series, championId) {
  const step = currentStep(series);
  if (!step || series.seriesWinner) return { ok: false, reason: "draft is not active" };
  if (usedInGame(series).has(championId)) {
    return { ok: false, reason: "already used in this game" };
  }
  if (step.type === "pick" && series.locked.includes(championId)) {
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
// is still undecided. Returns { ok, reason }.
export function nextGame(series) {
  if (!gameComplete(series)) return { ok: false, reason: "current game is not finished" };
  const g = currentGameState(series);
  for (const p of picksOf(series, g)) {
    if (!series.locked.includes(p.champion)) series.locked.push(p.champion);
  }
  if (series.seriesWinner) return { ok: false, reason: "series already decided" };
  if (series.games.length >= MAX_GAMES[series.format]) {
    return { ok: false, reason: "no more games in this series" };
  }
  series.games.push({ number: series.games.length + 1, steps: [], winner: null });
  series.currentGame = series.games.length;
  return { ok: true };
}

export function recordWinner(series, team) {
  const g = currentGameState(series);
  if (!gameComplete(series)) return { ok: false, reason: "game is not finished" };
  if (g.winner) return { ok: false, reason: "winner already recorded" };
  if (team !== "blue" && team !== "red") return { ok: false, reason: "unknown team" };
  g.winner = team;
  series.score[team] += 1;
  if (series.score[team] >= SERIES_TARGET[series.format]) {
    series.seriesWinner = team;
  }
  return { ok: true };
}

export function seriesOver(series) {
  return Boolean(series.seriesWinner) || series.games.length >= MAX_GAMES[series.format];
}

// --- Undo / redo: snapshot based -------------------------------------------
export function snapshot(series) {
  return JSON.parse(JSON.stringify(series));
}

export function restore(snapshotData) {
  const s = JSON.parse(JSON.stringify(snapshotData));
  if (!s || !Array.isArray(s.games) || !s.score) throw new Error("invalid scenario");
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
  const bluePicks = g.steps.filter((s) => s.type === "pick" && s.team === "blue").map((s) => s.champion);
  const redPicks = g.steps.filter((s) => s.type === "pick" && s.team === "red").map((s) => s.champion);
  const p = predictWinRate(model, {
    bluePicks, redPicks,
    blueTeam: series.blueTeam, redTeam: series.redTeam, teamStrength,
  });
  return { blue: p, red: 1 - p, bluePicks: bluePicks.length, redPicks: redPicks.length };
}

export function fmtPct(x) {
  return `${(x * 100).toFixed(1)}%`;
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
