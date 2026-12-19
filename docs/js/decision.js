// FEARLESS BOARD decision support: legal next actions, tracked comfort
// pool pressure, and a simple series equity estimate. Pure functions only.
// Scores are ranking points with disclosed components, not probabilities.
// Bans never enter the pick win-rate model.
import {
  canUse, currentGameState, currentStep, gameSides, predictWinRate,
  seriesSlotForTeam, teamScore, usedInGame, SERIES_TARGET, MAX_GAMES,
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

function pinchIncrease(series, comfortRows, championId) {
  const before = poolPinch(series, comfortRows);
  const beforeByPlayer = new Map(before.map((p) => [p.player, p.severityScore]));
  const simulated = JSON.parse(JSON.stringify(series));
  const game = currentGameState(simulated);
  const step = currentStep(simulated);
  game.steps.push({ type: step.type, team: step.team, champion: championId, index: step.index });
  const after = poolPinch(simulated, comfortRows);
  let best = null;
  for (const player of after) {
    const delta = player.severityScore - (beforeByPlayer.get(player.player) || 0);
    if (!best || delta > best.delta) best = { player: player.player, delta, severity: player.severity };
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

export function nextActions(data, series, { limit = 5 } = {}) {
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
  const actorDna = data.dna[String(actorTeam)] || {};
  const targetDna = data.dna[String(targetTeam)] || {};
  const actorPicks = aggregateTeamPicks(actorDna.picks || []);
  const targetPicks = aggregateTeamPicks(targetDna.picks || []);
  const actorComfort = comfortByChampion(actorDna.comfort || []);
  const targetComfort = comfortByChampion(targetDna.comfort || []);
  const actorGames = actorDna.tendencies?.games || actorDna.games || 0;
  const targetGames = targetDna.tendencies?.games || targetDna.games || 0;
  const champions = new Map(data.champions.map((c) => [String(c.id), c]));
  const neededRoles = roleNeed(series, step.team, champions);
  const equity = seriesEquity(data, series, actorTeam);
  // Shipped deny cards name champions, while draft actions use IDs.
  // Their evidence describes a champion picked and locked in Game 1, so
  // it is used only for a Game 1 pick that takes target comfort away.
  // A ban does not lock a champion and receives no deny-evidence points.
  const championIdByName = new Map(data.champions.map((c) => [c.name, String(c.id)]));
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

  const actions = [];
  for (const champ of data.champions) {
    const id = String(champ.id);
    if (!canUse(series, id).ok) continue;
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
      const pinch = pinchIncrease(series, targetDna.comfort || [], id);
      const pinchPoints = clamp(pinch.delta, 0, 35) * 0.55;
      const presence = clamp((globalPicks + globalBans) / 900, 0, 1) * 12;
      const denyPoints = 0;
      Object.assign(components, {
        comfortPressure, pickFrequency, pinch: pinchPoints, presence, denyEvidence: denyPoints,
      });
      if (targetComfortRow) {
        const names = targetComfortRow.players.map((p) => p.player).join(", ");
        reasons.push(`Tracked comfort for ${names}: ${targetComfortRow.wins} wins in ${targetComfortRow.n} games.`);
      }
      if (targetPick && targetGames) {
        reasons.push(`Target picked it in ${targetPick.n} of ${targetGames} games (${targetPick.wins} wins).`);
      }
      if (pinch.delta > 0.5) {
        reasons.push(`Raises ${pinch.player} tracked pool pinch by ${pinch.delta.toFixed(1)} points to ${pinch.severity}.`);
      }
      if (!reasons.length) {
        reasons.push(`Global presence: ${globalPicks} picks and ${globalBans} bans in the dataset.`);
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
      reasons.push(`Pick model shift for the acting team: ${modelDelta >= 0 ? "+" : ""}${(modelDelta * 100).toFixed(1)} points. Partial drafts have no validated accuracy.`);
      if (actorComfortRow) {
        const names = actorComfortRow.players.map((p) => p.player).join(", ");
        reasons.push(`Tracked comfort for ${names}: ${actorComfortRow.wins} wins in ${actorComfortRow.n} games.`);
      }
      if (actorPick && actorGames) {
        reasons.push(`Acting team picked it in ${actorPick.n} of ${actorGames} games (${actorPick.wins} wins).`);
      }
      if (targetComfortRow) {
        const names = targetComfortRow.players.map((p) => p.player).join(", ");
        reasons.push(`Taking it also removes tracked comfort from ${names}: ${targetComfortRow.wins} wins in ${targetComfortRow.n} games.`);
      }
      if (card && card.delta_winrate < 0) {
        const ev = card.evidence || {};
        reasons.push(`Game ${card.game} deny association: target won ${ev.wins_denied}/${ev.n_denied} when this champion was locked in Game 1 and ${ev.wins_available}/${ev.n_available} when open. Association, not a causal effect.`);
      }
      reasons.push(neededRoles.has(champ.role)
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
  return {
    step, actorTeam, targetTeam, gameNumber: game.number,
    actions: actions.slice(0, limit), equity,
    pinch: poolPinch(series, targetDna.comfort || [], (id) => champions.get(id)?.name || id),
  };
}
