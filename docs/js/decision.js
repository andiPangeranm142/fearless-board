// FEARLESS BOARD decision support: legal next actions with a two-ply
// opponent reply check, tracked comfort pool pressure, a descriptive
// composition check, team self-scout splits, a series plan, and a simple
// series equity estimate. Pure functions only. Scores are ranking points
// with disclosed components, not probabilities. Bans never enter the pick
// win-rate model. Pair history is shown as evidence only and carries no
// ranking points: adding pair terms to the win-rate model did not improve
// held-out log-loss (see VALIDATION.md).
import {
  currentGameState, currentStep, gameSides, predictWinRate,
  seriesSlotForTeam, teamScore, usedInGame, SERIES_TARGET, MAX_GAMES,
  DRAFT_STEPS,
} from "./fearless.js";

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const shrunkRate = (wins, n, prior = 0.5, strength = 20) =>
  (wins + prior * strength) / (n + strength);

export function aggregateTeamPicks(rows = []) {
  const byChampion = new Map();
  for (const row of rows) {
    const cur = byChampion.get(row.champion) || { champion: row.champion, n: 0, wins: 0 };
    cur.n += row.n || 0;
    cur.wins += row.wins || 0;
    byChampion.set(row.champion, cur);
  }
  return byChampion;
}

export function comfortByChampion(rows = []) {
  const byChampion = new Map();
  for (const row of rows) {
    const wins = Math.round((row.win_rate || 0) * (row.n || 0));
    const cur = byChampion.get(row.champion) || {
      champion: row.champion, n: 0, wins: 0, players: [],
    };
    cur.n += row.n || 0;
    cur.wins += wins;
    cur.players.push({ player: row.player, role: row.role, n: row.n || 0, wins });
    byChampion.set(row.champion, cur);
  }
  return byChampion;
}

// Tracked comfort is the top comfort rows shipped in draft_dna.json, not a
// complete player pool. A champion is unavailable when Fearless locked it,
// it was already used in this game, or it is banned in this game.
export function poolPinch(series, comfortRows = [], championName = (id) => id) {
  const used = usedInGame(series);
  const locked = new Set(series.locked);
  const byPlayer = new Map();
  for (const row of comfortRows) {
    const cur = byPlayer.get(row.player) || {
      player: row.player, role: row.role || "unknown", rows: [],
      trackedGames: 0, remainingGames: 0, unavailableGames: 0,
      remaining: [], unavailable: [],
    };
    const wins = Math.round((row.win_rate || 0) * (row.n || 0));
    const item = {
      champion: row.champion, name: championName(row.champion),
      n: row.n || 0, wins,
      status: locked.has(row.champion) ? "locked"
        : used.has(row.champion) ? "used this game" : "available",
    };
    cur.rows.push(item);
    cur.trackedGames += item.n;
    if (item.status === "available") {
      cur.remainingGames += item.n;
      cur.remaining.push(item);
    } else {
      cur.unavailableGames += item.n;
      cur.unavailable.push(item);
    }
    byPlayer.set(row.player, cur);
  }
  return [...byPlayer.values()].map((player) => {
    const unavailableShare = player.trackedGames
      ? player.unavailableGames / player.trackedGames : 0;
    const remainingCount = player.remaining.length;
    const severityScore = clamp(
      unavailableShare * 70 + (remainingCount <= 1 ? 30 : remainingCount === 2 ? 18 : 6),
      0, 100,
    );
    return {
      ...player,
      remaining: player.remaining.sort((a, b) => b.n - a.n),
      unavailable: player.unavailable.sort((a, b) => b.n - a.n),
      unavailableShare,
      severityScore,
      severity: severityScore >= 65 ? "severe"
        : severityScore >= 40 ? "high"
          : severityScore >= 20 ? "moderate" : "low",
      bestTarget: player.remaining[0] || null,
    };
  }).sort((a, b) => b.severityScore - a.severityScore || b.trackedGames - a.trackedGames);
}

// Severity gain if championId becomes unavailable for the tracked
// comfort rows. Computed analytically from the current pinch table:
// playing the champion moves it from a player's remaining list to
// unavailable, which changes only that player's unavailable share and
// remaining count. Equivalent to re-running poolPinch on a cloned
// series, without the clone; the reply check calls this scorer often.
function pinchIncrease(series, comfortRows, championId, before = null) {
  const table = before || poolPinch(series, comfortRows);
  let best = null;
  for (const player of table) {
    const item = player.remaining.find((r) => r.champion === championId);
    let severityScore = player.severityScore;
    if (item) {
      const unavailableShare = player.trackedGames
        ? (player.unavailableGames + item.n) / player.trackedGames : 0;
      const remainingCount = player.remaining.length - 1;
      severityScore = clamp(
        unavailableShare * 70 + (remainingCount <= 1 ? 30 : remainingCount === 2 ? 18 : 6),
        0, 100,
      );
    }
    const delta = severityScore - player.severityScore;
    const severity = severityScore >= 65 ? "severe"
      : severityScore >= 40 ? "high"
        : severityScore >= 20 ? "moderate" : "low";
    if (!best || delta > best.delta) best = { player: player.player, delta, severity };
  }
  return best || { player: null, delta: 0, severity: "low" };
}

function roleNeed(series, side, champions) {
  const game = currentGameState(series);
  const pickedRoles = game.steps
    .filter((s) => s.type === "pick" && s.team === side)
    .map((s) => champions.get(s.champion)?.role)
    .filter(Boolean);
  return new Set(["top", "jungle", "mid", "adc", "support"].filter((r) => !pickedRoles.includes(r)));
}

function modelDeltaForPick(data, series, championId, actorSide) {
  const game = currentGameState(series);
  const sides = gameSides(series, game);
  const bluePicks = game.steps.filter((s) => s.type === "pick" && s.team === "blue").map((s) => s.champion);
  const redPicks = game.steps.filter((s) => s.type === "pick" && s.team === "red").map((s) => s.champion);
  const before = predictWinRate(data.model, {
    bluePicks, redPicks, blueTeam: sides.blue, redTeam: sides.red,
    teamStrength: data.teamStrength,
  });
  const after = predictWinRate(data.model, {
    bluePicks: actorSide === "blue" ? [...bluePicks, championId] : bluePicks,
    redPicks: actorSide === "red" ? [...redPicks, championId] : redPicks,
    blueTeam: sides.blue, redTeam: sides.red, teamStrength: data.teamStrength,
  });
  return actorSide === "blue" ? after - before : before - after;
}

// Simple series equity from the current score. The current game uses the
// partial-draft model estimate. Later games use the no-pick model estimate
// with the current sides, because future sides and drafts are unknown.
export function seriesEquity(data, series, focusTeamId) {
  const game = currentGameState(series);
  const sides = gameSides(series, game);
  const focusSlot = seriesSlotForTeam(series, focusTeamId);
  if (!focusSlot) return null;
  const otherTeamId = focusTeamId === series.blueTeam ? series.redTeam : series.blueTeam;
  const focusWins = teamScore(series, focusTeamId);
  const otherWins = teamScore(series, otherTeamId);
  const target = SERIES_TARGET[series.format];
  if (focusWins >= target) return { probability: 1, currentGame: 1, futureGame: 1, focusWins, otherWins };
  if (otherWins >= target) return { probability: 0, currentGame: 0, futureGame: 0, focusWins, otherWins };

  const bluePicks = game.steps.filter((s) => s.type === "pick" && s.team === "blue").map((s) => s.champion);
  const redPicks = game.steps.filter((s) => s.type === "pick" && s.team === "red").map((s) => s.champion);
  const blueCurrent = predictWinRate(data.model, {
    bluePicks, redPicks, blueTeam: sides.blue, redTeam: sides.red,
    teamStrength: data.teamStrength,
  });
  const blueFuture = predictWinRate(data.model, {
    bluePicks: [], redPicks: [], blueTeam: sides.blue, redTeam: sides.red,
    teamStrength: data.teamStrength,
  });
  const focusIsBlue = sides.blue === focusTeamId;
  const currentGame = game.winner
    ? (sides[game.winner] === focusTeamId ? 1 : 0)
    : focusIsBlue ? blueCurrent : 1 - blueCurrent;
  const futureGame = focusIsBlue ? blueFuture : 1 - blueFuture;
  const maxGames = MAX_GAMES[series.format];
  const playedOrCurrent = series.games.length;
  const memo = new Map();
  const solve = (fw, ow, gamesUsed, first) => {
    if (fw >= target) return 1;
    if (ow >= target) return 0;
    if (gamesUsed >= maxGames) return fw > ow ? 1 : 0;
    const key = `${fw}|${ow}|${gamesUsed}|${first ? 1 : 0}`;
    if (memo.has(key)) return memo.get(key);
    const p = first ? currentGame : futureGame;
    const value = p * solve(fw + 1, ow, gamesUsed + 1, false)
      + (1 - p) * solve(fw, ow + 1, gamesUsed + 1, false);
    memo.set(key, value);
    return value;
  };
  // A finished current game is already in the score, so do not count it twice.
  const probability = game.winner
    ? solve(focusWins, otherWins, playedOrCurrent, false)
    : solve(focusWins, otherWins, playedOrCurrent - 1, true);
  const reachLater = (() => {
    if (playedOrCurrent >= maxGames || focusWins >= target || otherWins >= target) return 0;
    // Probability the series is still undecided after the current game.
    const afterWin = focusWins + 1 >= target ? 0 : currentGame;
    const afterLoss = otherWins + 1 >= target ? 0 : 1 - currentGame;
    return game.winner ? 1 : afterWin + afterLoss;
  })();
  return { probability, currentGame, futureGame, focusWins, otherWins, reachLater };
}

// --- Pair history from the shipped model rows ------------------------------
// model_rows.json carries every clean game as champion indices into
// modelRowChampions (names), in draft-slot order. Same-team pair records
// and cross-team pair records are descriptive associations across all
// patches and teams. They are never scored: a held-out test that added
// shrunk pair terms to the win-rate model made log-loss worse in every
// configuration tried, so the board shows the counts and lets the coach
// judge. Pairs below PAIR_MIN_N games are not shown at all.
export const PAIR_MIN_N = 8;
const pairStatsCache = new WeakMap();

export function pairStats(data) {
  if (!data || !Array.isArray(data.modelRows) || !data.modelRows.length
      || !Array.isArray(data.modelRowChampions)
      || !Array.isArray(data.champions)) return null;
  if (pairStatsCache.has(data)) return pairStatsCache.get(data);
  const idByName = new Map(data.champions.map((c) => [c.name, String(c.id)]));
  const ids = data.modelRowChampions.map((name) => idByName.get(name) || null);
  const together = new Map();
  const versus = new Map();
  const bump = (map, key, won) => {
    const cur = map.get(key) || { n: 0, wins: 0 };
    cur.n += 1;
    cur.wins += won ? 1 : 0;
    map.set(key, cur);
  };
  for (const row of data.modelRows) {
    if (!Array.isArray(row) || row.length < 8) continue;
    const blue = (row[5] || []).map((i) => ids[i]).filter(Boolean);
    const red = (row[6] || []).map((i) => ids[i]).filter(Boolean);
    const blueWon = row[7] === 1;
    for (const [team, won] of [[blue, blueWon], [red, !blueWon]]) {
      for (let a = 0; a < team.length; a++) {
        for (let b = a + 1; b < team.length; b++) {
          const key = team[a] < team[b] ? `${team[a]}|${team[b]}` : `${team[b]}|${team[a]}`;
          bump(together, key, won);
        }
      }
    }
    // Cross-team records pool both side orientations: the key is the
    // sorted champion pair and wins count for the first champion in the
    // key, whichever side it played. Splitting by orientation would
    // halve samples and hide well-observed matchups.
    for (const a of blue) {
      for (const b of red) {
        if (a < b) bump(versus, `${a}|${b}`, blueWon);
        else bump(versus, `${b}|${a}`, !blueWon);
      }
    }
  }
  const stats = { together, versus };
  pairStatsCache.set(data, stats);
  return stats;
}

function pairRecord(map, key) {
  const rec = map?.get(key);
  if (!rec || rec.n < PAIR_MIN_N) return null;
  const shrunk = shrunkRate(rec.wins, rec.n, 0.5, 20);
  return {
    n: rec.n, wins: rec.wins, losses: rec.n - rec.wins,
    rate: rec.wins / rec.n, shrunk,
    strength: Math.abs(shrunk - 0.5) * Math.sqrt(rec.n),
  };
}

const togetherKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// Pooled cross-team record with wins counted for champion a, across
// every meeting in either side orientation.
function versusRecord(stats, a, b) {
  const rec = pairRecord(stats.versus, togetherKey(a, b));
  if (!rec) return null;
  if (a < b) return rec;
  return {
    ...rec, wins: rec.n - rec.wins, losses: rec.wins,
    rate: 1 - rec.rate, shrunk: 1 - rec.shrunk,
  };
}

// Composition check for the current game: role coverage per side plus the
// strongest same-team and cross-team pair records among the picks already
// made. Descriptive only; nothing here feeds the ranking or the model.
export function compositionCheck(data, series) {
  const game = currentGameState(series);
  const sides = gameSides(series, game);
  const champions = new Map((data.champions || []).map((c) => [String(c.id), c]));
  const picks = {
    blue: game.steps.filter((s) => s.type === "pick" && s.team === "blue").map((s) => s.champion),
    red: game.steps.filter((s) => s.type === "pick" && s.team === "red").map((s) => s.champion),
  };
  const coverage = {};
  for (const side of ["blue", "red"]) {
    const roles = picks[side].map((id) => champions.get(id)?.role).filter(Boolean);
    const covered = [...new Set(roles)];
    coverage[side] = {
      team: sides[side],
      picks: picks[side].map((id) => ({ champion: id, name: champions.get(id)?.name || id, role: champions.get(id)?.role || "unknown" })),
      covered,
      open: ["top", "jungle", "mid", "adc", "support"].filter((r) => !covered.includes(r)),
      duplicated: covered.filter((r) => roles.filter((x) => x === r).length > 1),
    };
  }
  const stats = pairStats(data);
  const pairs = [];
  const counters = [];
  if (stats) {
    for (const side of ["blue", "red"]) {
      const team = picks[side];
      for (let a = 0; a < team.length; a++) {
        for (let b = a + 1; b < team.length; b++) {
          const rec = pairRecord(stats.together, togetherKey(team[a], team[b]));
          if (rec) {
            pairs.push({
              side, team: sides[side],
              a: team[a], b: team[b],
              aName: champions.get(team[a])?.name || team[a],
              bName: champions.get(team[b])?.name || team[b],
              ...rec,
            });
          }
        }
      }
    }
    for (const a of picks.blue) {
      for (const b of picks.red) {
        const rec = versusRecord(stats, a, b);
        if (rec) {
          counters.push({
            a, b,
            aName: champions.get(a)?.name || a,
            bName: champions.get(b)?.name || b,
            aWins: rec.wins, ...rec,
          });
        }
      }
    }
    pairs.sort((x, y) => y.strength - x.strength);
    counters.sort((x, y) => y.strength - x.strength);
  }
  return {
    available: Boolean(stats),
    gameNumber: game.number,
    coverage,
    pairs: pairs.slice(0, 4),
    counters: counters.slice(0, 4),
    minN: PAIR_MIN_N,
  };
}

// Strongest pair history for one candidate pick, against the picks the
// acting team already has and the picks the opponent already has. Shown
// unscored next to the action.
export function pairEvidenceFor(data, series, championId, actorSide) {
  const stats = pairStats(data);
  if (!stats) return null;
  const game = currentGameState(series);
  const champions = new Map((data.champions || []).map((c) => [String(c.id), c]));
  const name = (id) => champions.get(id)?.name || id;
  const own = game.steps.filter((s) => s.type === "pick" && s.team === actorSide).map((s) => s.champion);
  const foeSide = actorSide === "blue" ? "red" : "blue";
  const foe = game.steps.filter((s) => s.type === "pick" && s.team === foeSide).map((s) => s.champion);
  let synergy = null;
  for (const other of own) {
    const rec = pairRecord(stats.together, togetherKey(championId, other));
    if (rec && (!synergy || rec.strength > synergy.strength)) {
      synergy = { with: other, withName: name(other), ...rec };
    }
  }
  let counter = null;
  for (const other of foe) {
    // Wins always count for the candidate champion's team, pooled across
    // both side orientations of the meeting.
    const rec = versusRecord(stats, championId, other);
    if (!rec) continue;
    if (!counter || rec.strength > counter.strength) {
      counter = { versus: other, versusName: name(other), ...rec };
    }
  }
  if (!synergy && !counter) return null;
  return { synergy, counter, minN: PAIR_MIN_N };
}

// --- Team self-scout splits -------------------------------------------------
// draft_dna.json pick rows carry game number and side. Every clean game
// contributes exactly five picks for a team, so wins and games in any
// game or side slice are the pick-row sums divided by five. The shipped
// aggregates divide exactly; a slice that does not is reported with
// exact=false instead of being silently rounded into a fake record.
export function teamSplits(data, teamId) {
  const entry = data.dna?.[String(teamId)] || {};
  const blank = () => ({ wins: 0, games: 0, rate: null, exact: true });
  const total = blank();
  const bySide = { blue: blank(), red: blank() };
  const byGame = {};
  const byGameSide = {};
  for (let g = 1; g <= 5; g++) {
    byGame[g] = blank();
    byGameSide[`${g}|blue`] = blank();
    byGameSide[`${g}|red`] = blank();
  }
  const sums = new Map();
  const add = (bucket, n, wins) => {
    const cur = sums.get(bucket) || { n: 0, wins: 0 };
    cur.n += n;
    cur.wins += wins;
    sums.set(bucket, cur);
  };
  for (const row of entry.picks || []) {
    if (typeof row.game !== "number" || (row.side !== "blue" && row.side !== "red")) continue;
    add(total, row.n || 0, row.wins || 0);
    add(bySide[row.side], row.n || 0, row.wins || 0);
    if (byGame[row.game]) {
      add(byGame[row.game], row.n || 0, row.wins || 0);
      add(byGameSide[`${row.game}|${row.side}`], row.n || 0, row.wins || 0);
    }
  }
  for (const [bucket, sum] of sums) {
    bucket.games = sum.n / 5;
    bucket.wins = sum.wins / 5;
    bucket.exact = Number.isInteger(bucket.games) && Number.isInteger(bucket.wins);
    bucket.rate = bucket.games > 0 ? bucket.wins / bucket.games : null;
  }
  return { team: teamId, total, bySide, byGame, byGameSide };
}

// --- Series plan ------------------------------------------------------------
// One-screen plan for the prep sheet: Game 1 deny targets from the shipped
// deny cards, tracked comfort worth protecting, and pool arithmetic for
// the rest of the series. Associations only, with sample sizes attached.
export function seriesPlan(data, series) {
  const game = currentGameState(series);
  const sides = gameSides(series, game);
  const champions = new Map((data.champions || []).map((c) => [String(c.id), c]));
  const ownTeam = series.blueTeam;
  const foeTeam = series.redTeam;
  const byChampion = new Map();
  for (const card of data.howToWinCards || []) {
    if (card.type !== "deny" || !card.champion) continue;
    if (String(card.opponent_team_id) !== String(foeTeam)) continue;
    if (!(card.delta_winrate < 0)) continue;
    const current = byChampion.get(card.champion);
    if (!current || Math.abs(card.delta_winrate) > Math.abs(current.delta_winrate)) {
      byChampion.set(card.champion, card);
    }
  }
  // A deny card measures a champion picked and locked in Game 1. The
  // status says whether that action is still possible: a Game 1 ban
  // prevents the pick without locking anything, a Game 1 pick by either
  // team already locks it, and after Game 1 the card is history.
  const idByName = new Map((data.champions || []).map((c) => [c.name, String(c.id)]));
  const denyStatus = (name) => {
    if (game.number > 1) return "historical: Game 1 is over";
    const id = champions.has(String(name)) ? String(name) : idByName.get(name);
    const played = game.steps.find((step) => step.champion === id);
    if (!played) return "still available to pick in Game 1";
    return played.type === "pick"
      ? "already picked in Game 1, so already locked"
      : "banned in Game 1, so it cannot be picked and locked";
  };
  const denyTargets = [...byChampion.values()]
    .sort((a, b) => a.delta_winrate - b.delta_winrate)
    .slice(0, 3)
    .map((card) => ({
      champion: card.champion,
      game: card.game,
      deltaWinrate: card.delta_winrate,
      evidence: card.evidence || null,
      status: denyStatus(card.champion),
    }));
  const ownPinch = poolPinch(series, data.dna?.[String(ownTeam)]?.comfort || [],
    (id) => champions.get(id)?.name || id);
  const reserve = ownPinch
    .filter((player) => player.bestTarget)
    .map((player) => ({
      player: player.player, role: player.role,
      champion: player.bestTarget.name,
      wins: player.bestTarget.wins, n: player.bestTarget.n,
      severity: player.severity,
    }));
  const poolLeft = (data.champions || []).length - series.locked.length;
  const gamesLeftAfterThis = MAX_GAMES[series.format] - game.number;
  const seriesDecided = Boolean(series.seriesWinner);
  return {
    ownTeam, foeTeam, sides, gameNumber: game.number,
    denyTargets, reserve, ownPinch,
    poolLeft, seriesDecided,
    // Each finished game locks its ten picks for both teams. Once the
    // series is decided there is no final game to project to.
    poolAtFinalGame: seriesDecided ? null : poolLeft - gamesLeftAfterThis * 10,
    gamesLeftAfterThis,
  };
}

// light skips reason strings, series equity, and the pinch table. The
// reply check uses it for simulations, where only the top action score
// and model shift are read. Scores are identical either way.
const scoringIndexCache = new WeakMap();
function scoringIndex(data, actorTeam, targetTeam) {
  let byPair = scoringIndexCache.get(data);
  if (!byPair) {
    byPair = new Map();
    scoringIndexCache.set(data, byPair);
  }
  const key = `${actorTeam}|${targetTeam}`;
  if (byPair.has(key)) return byPair.get(key);
  const actorDna = data.dna[String(actorTeam)] || {};
  const targetDna = data.dna[String(targetTeam)] || {};
  const champions = new Map(data.champions.map((c) => [String(c.id), c]));
  const championIdByName = new Map(data.champions.map((c) => [c.name, String(c.id)]));
  // Shipped deny cards name champions, while draft actions use IDs.
  // Their evidence describes a champion picked and locked in Game 1, so
  // it is used only for a Game 1 pick that takes target comfort away.
  // A ban does not lock a champion and receives no deny-evidence points.
  const denyCards = new Map();
  for (const card of data.howToWinCards || []) {
    if (card.type !== "deny" || !card.champion) continue;
    if (String(card.opponent_team_id) !== String(targetTeam)) continue;
    const championId = champions.has(String(card.champion))
      ? String(card.champion) : championIdByName.get(card.champion);
    if (!championId) continue;
    const current = denyCards.get(championId);
    if (!current || Math.abs(card.delta_winrate || 0) > Math.abs(current.delta_winrate || 0)) {
      denyCards.set(championId, card);
    }
  }
  const index = {
    actorDna, targetDna, champions, denyCards,
    actorPicks: aggregateTeamPicks(actorDna.picks || []),
    targetPicks: aggregateTeamPicks(targetDna.picks || []),
    actorComfort: comfortByChampion(actorDna.comfort || []),
    targetComfort: comfortByChampion(targetDna.comfort || []),
    actorGames: actorDna.tendencies?.games || actorDna.games || 0,
    targetGames: targetDna.tendencies?.games || targetDna.games || 0,
  };
  byPair.set(key, index);
  return index;
}

export function nextActions(data, series, { limit = 5, lookahead = true, light = false } = {}) {
  const step = currentStep(series);
  const championsAll = new Map(data.champions.map((c) => [String(c.id), c]));
  if (!step || series.seriesWinner) {
    const targetTeam = series.redTeam;
    return {
      step: null, actions: [], actorTeam: null, targetTeam,
      gameNumber: currentGameState(series).number,
      equity: seriesEquity(data, series, series.blueTeam),
      pinch: poolPinch(series, data.dna[String(targetTeam)]?.comfort || [],
        (id) => championsAll.get(id)?.name || id),
    };
  }
  const game = currentGameState(series);
  const sides = gameSides(series, game);
  const actorTeam = sides[step.team];
  const targetTeam = step.team === "blue" ? sides.red : sides.blue;
  const {
    targetDna, champions, denyCards, actorPicks, targetPicks,
    actorComfort, targetComfort, actorGames, targetGames,
  } = scoringIndex(data, actorTeam, targetTeam);
  const neededRoles = roleNeed(series, step.team, champions);
  const equity = light ? null : seriesEquity(data, series, actorTeam);

  const targetPinchBefore = step.type === "ban"
    ? poolPinch(series, targetDna.comfort || []) : null;
  const usedNow = usedInGame(series);
  const lockedNow = new Set(series.locked);
  const actions = [];
  for (const champ of data.champions) {
    const id = String(champ.id);
    // Same legality rule as canUse: not used in this game and not
    // locked by Fearless from an earlier game.
    if (usedNow.has(id) || lockedNow.has(id)) continue;
    const targetComfortRow = targetComfort.get(id);
    const actorComfortRow = actorComfort.get(id);
    const targetPick = targetPicks.get(id);
    const actorPick = actorPicks.get(id);
    const globalWins = champ.wins || 0;
    const globalPicks = champ.picks || 0;
    const globalBans = champ.bans || 0;
    const components = {};
    const reasons = [];

    if (step.type === "ban") {
      const comfortPressure = targetComfortRow
        ? clamp(targetComfortRow.n / 16, 0, 1) * 34
          + clamp((shrunkRate(targetComfortRow.wins, targetComfortRow.n) - 0.5) * 40, -6, 10)
        : 0;
      const pickFrequency = targetPick && targetGames
        ? clamp(targetPick.n / targetGames, 0, 0.35) / 0.35 * 24 : 0;
      const pinch = pinchIncrease(series, targetDna.comfort || [], id, targetPinchBefore);
      const pinchPoints = clamp(pinch.delta, 0, 35) * 0.55;
      const presence = clamp((globalPicks + globalBans) / 900, 0, 1) * 12;
      const denyPoints = 0;
      Object.assign(components, {
        comfortPressure, pickFrequency, pinch: pinchPoints, presence, denyEvidence: denyPoints,
      });
      if (targetComfortRow) {
        const names = targetComfortRow.players.map((p) => p.player).join(", ");
        if (!light) reasons.push(`Tracked comfort for ${names}: ${targetComfortRow.wins} wins in ${targetComfortRow.n} games.`);
      }
      if (targetPick && targetGames) {
        if (!light) reasons.push(`Target picked it in ${targetPick.n} of ${targetGames} games (${targetPick.wins} wins).`);
      }
      if (pinch.delta > 0.5) {
        if (!light) reasons.push(`Raises ${pinch.player} tracked pool pinch by ${pinch.delta.toFixed(1)} points to ${pinch.severity}.`);
      }
      if (!reasons.length) {
        if (!light) reasons.push(`Global presence: ${globalPicks} picks and ${globalBans} bans in the dataset.`);
      }
      actions.push({
        champion: id, name: champ.name, role: champ.role, type: "ban",
        score: Object.values(components).reduce((a, b) => a + b, 0),
        components, reasons,
        evidence: {
          targetComfort: targetComfortRow || null,
          targetPick: targetPick ? { ...targetPick, games: targetGames } : null,
          global: { picks: globalPicks, bans: globalBans, wins: globalWins },
          pinch,
        },
        modelDelta: null,
        saveOrBurn: null,
      });
    } else {
      const modelDelta = modelDeltaForPick(data, series, id, step.team);
      const modelPoints = clamp(modelDelta * 260, -18, 30);
      const comfortPoints = actorComfortRow
        ? clamp(actorComfortRow.n / 20, 0, 1) * 24
          + clamp((shrunkRate(actorComfortRow.wins, actorComfortRow.n) - 0.5) * 32, -5, 8)
        : 0;
      const teamPickPoints = actorPick && actorGames
        ? clamp(actorPick.n / actorGames, 0, 0.3) / 0.3 * 16 : 0;
      const card = game.number === 1 ? denyCards.get(id) : null;
      const denyEvidencePoints = card && card.delta_winrate < 0
        ? clamp(Math.abs(card.delta_winrate) * 60, 0, 10) : 0;
      const denyPoints = (targetComfortRow
        ? clamp(targetComfortRow.n / 16, 0, 1) * 14 : 0) + denyEvidencePoints;
      const rolePoints = neededRoles.has(champ.role) ? 10 : -8;
      const globalPoints = clamp((shrunkRate(globalWins, globalPicks, 0.5, 80) - 0.5) * 45, -6, 8);
      Object.assign(components, {
        model: modelPoints, comfort: comfortPoints, teamHistory: teamPickPoints,
        deny: denyPoints, role: rolePoints, global: globalPoints,
      });
      if (!light) reasons.push(`Pick model shift for the acting team: ${modelDelta >= 0 ? "+" : ""}${(modelDelta * 100).toFixed(1)} points. Partial drafts have no validated accuracy.`);
      if (actorComfortRow) {
        const names = actorComfortRow.players.map((p) => p.player).join(", ");
        if (!light) reasons.push(`Tracked comfort for ${names}: ${actorComfortRow.wins} wins in ${actorComfortRow.n} games.`);
      }
      if (actorPick && actorGames) {
        if (!light) reasons.push(`Acting team picked it in ${actorPick.n} of ${actorGames} games (${actorPick.wins} wins).`);
      }
      if (targetComfortRow) {
        const names = targetComfortRow.players.map((p) => p.player).join(", ");
        if (!light) reasons.push(`Taking it also removes tracked comfort from ${names}: ${targetComfortRow.wins} wins in ${targetComfortRow.n} games.`);
      }
      if (card && card.delta_winrate < 0) {
        const ev = card.evidence || {};
        if (!light) reasons.push(`Game ${card.game} deny association: target won ${ev.wins_denied}/${ev.n_denied} when this champion was locked in Game 1 and ${ev.wins_available}/${ev.n_available} when open. Association, not a causal effect.`);
      }
      if (!light) reasons.push(neededRoles.has(champ.role)
        ? `Fills an open ${champ.role} slot in the current five.`
        : `The current five already covers ${champ.role}; flex value is not measured here.`);
      const trackedShare = actorComfortRow && actorGames
        ? actorComfortRow.n / actorGames : 0;
      const reserveValue = equity
        ? trackedShare * equity.reachLater * 100 : 0;
      const burnCost = actorComfortRow
        ? clamp(trackedShare * 100, 0, 25) : 0;
      const verdict = !actorComfortRow ? "No tracked comfort cost"
        : game.number >= MAX_GAMES[series.format] ? "Burn it: no later game"
          : reserveValue >= 8 && modelDelta < 0.015 ? "Consider saving it"
            : "Burn is defensible now";
      actions.push({
        champion: id, name: champ.name, role: champ.role, type: "pick",
        score: Object.values(components).reduce((a, b) => a + b, 0),
        components, reasons,
        evidence: {
          actorComfort: actorComfortRow || null,
          targetComfort: targetComfortRow || null,
          actorPick: actorPick ? { ...actorPick, games: actorGames } : null,
          global: { picks: globalPicks, bans: globalBans, wins: globalWins },
        },
        modelDelta,
        saveOrBurn: {
          verdict, burnCost, reserveValue,
          trackedGames: actorComfortRow?.n || 0,
          teamGames: actorGames,
          reachLater: equity?.reachLater ?? null,
        },
      });
    }
  }
  actions.sort((a, b) => b.score - a.score || b.evidence.global.picks - a.evidence.global.picks);

  // Two-ply reply check. Candidates are played on a cloned series in
  // base-score order. Any same-side steps that follow in the snake are
  // filled with the acting team's top ranked remaining action, then the
  // opponent's strongest legal reply is scored with the same scorer.
  // The reply cost becomes a disclosed lookahead component, so a
  // candidate that takes the opponent's best answer away ranks above
  // one that leaves it open. This is a ranking heuristic over the same
  // unvalidated points, not a prediction of what the opponent will do.
  //
  // The beam is exact for the shown limit, not a fixed top twelve: the
  // lookahead component has a known maximum gain for this step pattern,
  // so evaluation stops only when every unevaluated candidate's base
  // score plus that maximum can no longer reach the last shown adjusted
  // score. No unevaluated candidate can belong in the shown list.
  let ranked = actions;
  if (lookahead && actions.length) {
    const evaluateReply = (action) => {
      const simulated = JSON.parse(JSON.stringify(series));
      const simGame = currentGameState(simulated);
      simGame.steps.push({ type: step.type, team: step.team, champion: action.champion, index: step.index });
      const intervening = [];
      let reply = null;
      for (let guard = 0; guard < 4; guard++) {
        const next = currentStep(simulated);
        if (!next || simulated.seriesWinner) break;
        const best = nextActions(data, simulated, { limit: 1, lookahead: false, light: true }).actions[0] || null;
        if (!best) break;
        if (next.team === step.team) {
          intervening.push(best);
          currentGameState(simulated).steps.push({
            type: next.type, team: next.team, champion: best.champion, index: next.index,
          });
        } else {
          reply = best;
          break;
        }
      }
      const interveningModelPoints = intervening
        .filter((a) => a.type === "pick")
        .reduce((sum, a) => sum + clamp((a.modelDelta || 0) * 260, -18, 30), 0);
      const replyCost = !reply ? 0
        : reply.type === "pick" ? clamp((reply.modelDelta || 0) * 260, -10, 20)
          : clamp(reply.score, 0, 90) * 0.12;
      const lookaheadPoints = clamp(interveningModelPoints - replyCost, -20, 12);
      const pickModelDeltas = [
        action.type === "pick" ? action.modelDelta || 0 : 0,
        ...intervening.filter((a) => a.type === "pick").map((a) => a.modelDelta || 0),
        reply && reply.type === "pick" ? -(reply.modelDelta || 0) : 0,
      ];
      const anyPick = action.type === "pick"
        || intervening.some((a) => a.type === "pick")
        || (reply && reply.type === "pick");
      action.components.lookahead = lookaheadPoints;
      action.score += lookaheadPoints;
      action.reply = reply ? {
        champion: reply.champion, name: reply.name, role: reply.role,
        type: reply.type, score: reply.score, modelDelta: reply.modelDelta,
        intervening: intervening.map((a) => ({
          champion: a.champion, name: a.name, type: a.type, modelDelta: a.modelDelta,
        })),
        netModelDelta: anyPick ? pickModelDeltas.reduce((a, b) => a + b, 0) : null,
        lookaheadPoints,
      } : null;
      if (reply) {
        const via = intervening.length
          ? ` after your next ${intervening.map((a) => `${a.type} ${a.name}`).join(", ")}`
          : "";
        const net = action.reply.netModelDelta !== null && action.type === "pick" && reply.type === "pick"
          ? ` Net pick model shift after that reply: ${action.reply.netModelDelta >= 0 ? "+" : ""}${(action.reply.netModelDelta * 100).toFixed(1)} points.`
          : "";
        action.reasons.push(
          `Reply check: the strongest legal answer${via} is ${reply.type} ${reply.name} at ${reply.score.toFixed(1)} ranking points.${net} Assumes the top ranked answer, not a prediction.`,
        );
      } else {
        action.reasons.push("Reply check: no opponent step follows in this draft, so there is no reply to price in.");
      }
    };
    // Maximum lookahead gain for this step pattern. An intervening
    // same-side pick can add clamped model points up to the 12 point
    // cap. Without one, only a pick reply with a negative model shift
    // can add points, at most 10. A ban reply never adds points.
    let maxGain = 0;
    for (let i = step.index + 1; i < DRAFT_STEPS.length; i++) {
      const upcoming = DRAFT_STEPS[i];
      if (upcoming.team === step.team) {
        if (upcoming.type === "pick") maxGain = 12;
        continue;
      }
      if (maxGain === 0 && upcoming.type === "pick") maxGain = 10;
      break;
    }
    const evaluated = [];
    for (const action of actions) {
      if (evaluated.length >= limit) {
        const threshold = [...evaluated]
          .sort((a, b) => b.score - a.score)[limit - 1].score;
        if (action.score + maxGain <= threshold) break;
      }
      evaluateReply(action);
      evaluated.push(action);
    }
    evaluated.sort((a, b) => b.score - a.score || b.evidence.global.picks - a.evidence.global.picks);
    ranked = [...evaluated, ...actions.slice(evaluated.length)];
  }

  const shown = ranked.slice(0, limit);
  for (const action of shown) {
    action.pairEvidence = action.type === "pick"
      ? pairEvidenceFor(data, series, action.champion, step.team)
      : null;
  }
  return {
    step, actorTeam, targetTeam, gameNumber: game.number,
    actions: shown, equity,
    pinch: light ? []
      : poolPinch(series, targetDna.comfort || [], (id) => champions.get(id)?.name || id),
  };
}
