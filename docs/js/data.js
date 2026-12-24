// FEARLESS BOARD - data loader.
// Loads the 10 aggregate files from docs/data/ per DATA_SPEC section 6.1
// and normalizes them into a single `Data` object. The loader tolerates
// field-name variants so the real pipeline aggregates (same contract, minor
// naming differences) drop in without a code change. Fixture files carry
// "fixture": true and are labelled as sample data in the UI.
import { createSeries } from "./fearless.js";

const FILES = [
  "meta.json", "draft_dna.json", "pickban_rates.json", "fearless_pool.json",
  "model.json", "model_rows.json", "jungle_routes.json", "objectives.json",
  "how_to_win.json", "series_index.json",
];

function pick(obj, ...keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined && obj[k] !== null) return obj[k];
  }
  return undefined;
}

export async function loadData(base = "data/") {
  const out = { loaded: {}, failed: [], fixture: false };
  for (const f of FILES) {
    try {
      const res = await fetch(base + f, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      out.loaded[f] = await res.json();
    } catch (err) {
      out.failed.push({ file: f, error: String(err) });
    }
  }
  if (out.failed.length) {
    throw new Error(`Failed to load: ${out.failed.map((x) => x.file).join(", ")}`);
  }
  return normalize(out.loaded);
}

function normalize(raw) {
  const meta = raw["meta.json"] || {};
  const dna = raw["draft_dna.json"] || {};
  const rates = raw["pickban_rates.json"] || {};
  const pool = raw["fearless_pool.json"] || {};
  const model = raw["model.json"] || {};
  const modelRows = raw["model_rows.json"] || {};
  const jungle = raw["jungle_routes.json"] || {};
  const objectives = raw["objectives.json"] || {};
  const howToWin = raw["how_to_win.json"] || {};
  const seriesIndex = raw["series_index.json"] || {};

  const teams = pick(meta, "teams") || [];
  const champions = pick(meta, "champions") || [];
  const players = pick(meta, "players") || [];

  const teamById = new Map(teams.map((t) => [String(t.id), t]));
  const champById = new Map(champions.map((c) => [String(c.id), c]));

  // Team strength served as-of the end of the data (13 Oct 2026):
  // full-season centred win rate, with the SAME <3-games minimum as
  // training (a team with fewer than 3 games counts as 0.0, never a
  // noisy 0-2 or 1-0 rate). Junie pipeline review #4.
  const teamStrength = {};
  for (const t of teams) {
    const g = t.games || 0;
    const w = t.wins || 0;
    teamStrength[String(t.id)] = g < 3 ? 0 : w / g - 0.5;
  }

  const fixture = Boolean(meta.fixture) || Boolean(model.fixture);
  const data = {
    fixture,
    dataVersion: pick(meta, "data_version", "version") || "unknown",
    meta,
    teams, champions, players, teamById, champById, teamStrength,
    dna: pick(dna, "teams") || {},
    rates: pick(rates, "rates") || [],
    pool: pick(pool, "teams") || {},
    model,
    modelRows: pick(modelRows, "rows") || [],
    modelRowChampions: pick(modelRows, "champions") || [],
    poolShrink: pick(pool, "pool_shrink") || {},
    jungleArchetypes: pick(jungle, "archetypes") || {},
    jungleTraces: pick(jungle, "raw_traces", "traces") || {},
    objectives: pick(objectives, "teams") || {},
    c9Timeline: pick(objectives, "c9_timeline", "timeline") || [],
    howToWinCards: pick(howToWin, "cards") || [],
    series: pick(seriesIndex, "series") || [],
    demoHighlight: pick(seriesIndex, "demo_highlight") || null,
    quarantine: pick(meta, "quarantine") || { series: [], games: 0 },
    baselineBlue: meta.baseline_blue_winrate ?? 0.528,
  };
  return data;
}

// --- Lookups ---------------------------------------------------------------

export function teamName(data, id) {
  const t = data.teamById.get(String(id));
  return t ? t.name : String(id);
}

export function teamTag(data, id) {
  const t = data.teamById.get(String(id));
  return t ? (t.tag || t.name) : String(id);
}

export function champName(data, id) {
  const c = data.champById.get(String(id));
  return c ? c.name : String(id);
}

export function champRole(data, id) {
  const c = data.champById.get(String(id));
  return c ? (c.role || "unknown") : "unknown";
}

// Opponent Draft DNA: rows for one team, optionally filtered by game number
// and side. Returns { picks, bans, comfort, tendencies } with n and wins.
export function dnaFor(data, teamId, { game = null, side = null } = {}) {
  const entry = data.dna[String(teamId)] || { picks: [], bans: [], comfort: [], tendencies: {} };
  const match = (r) => (game === null || r.game === game) && (side === null || r.side === side);
  const agg = (rows) => {
    const byChamp = new Map();
    for (const r of rows) {
      if (!match(r)) continue;
      const cur = byChamp.get(r.champion) || { champion: r.champion, n: 0, wins: 0 };
      cur.n += r.n || 0;
      cur.wins += r.wins || 0;
      byChamp.set(r.champion, cur);
    }
    return [...byChamp.values()].sort((a, b) => b.n - a.n);
  };
  // Filtered denominator: picks are 10/10 in every clean game, and one
  // team plays one side per game, so the number of games in scope is the
  // filtered pick count divided by 5. Using the overall tendencies.games
  // here would divide filtered rates by the all-game total.
  let games;
  if (game === null && side === null) {
    games = entry.tendencies?.games ?? 0;
  } else {
    // One team plays one side per game, so each game in scope
    // contributes exactly 5 picks however many sides are in scope.
    let total = 0;
    for (const r of entry.picks || []) {
      if (match(r)) total += r.n || 0;
    }
    games = total / 5;
  }
  // Complete-ban denominator (Junie pipeline review #12): ban rates
  // divide by games where this team's bans are complete (5 bans), not
  // by all games in scope. draft_dna.json ships ban_games {all,
  // by_game_side}; older data without it falls back to the pick
  // denominator above.
  let banGames = games;
  const bg = entry.ban_games;
  if (bg && typeof bg.all === "number") {
    if (game === null && side === null) {
      banGames = bg.all;
    } else {
      let total = 0;
      for (const [key, n] of Object.entries(bg.by_game_side || {})) {
        const [gn, sd] = key.split("|");
        if ((game === null || Number(gn) === game)
            && (side === null || sd === side)) total += n || 0;
      }
      banGames = total;
    }
  }
  return {
    picks: agg(entry.picks || []),
    bans: agg(entry.bans || []),
    comfort: entry.comfort || [],
    tendencies: entry.tendencies || {},
    games,
    banGames,
  };
}

// Global pick/ban rates for one champion (all games/sides/patches summed).
// Aggregated once per data object: the pool renders every champion on
// every draft step, and the rate rows number in the thousands.
const ratesCache = new WeakMap();
export function ratesFor(data, champId) {
  let byChampion = ratesCache.get(data);
  if (!byChampion) {
    byChampion = new Map();
    for (const r of data.rates) {
      const cur = byChampion.get(r.champion) || { pickN: 0, banN: 0, games: 0 };
      cur.pickN += r.pick_n || 0;
      cur.banN += r.ban_n || 0;
      cur.games += r.games || 0;
      byChampion.set(r.champion, cur);
    }
    ratesCache.set(data, byChampion);
  }
  return byChampion.get(champId) || { pickN: 0, banN: 0, games: 0 };
}

// How-to-win cards for one opponent and game number. The all-game list
// (game = null, used as the Game 1 fallback) keeps only the first deny
// card per champion: the same champion can carry opposite Game 1
// recommendations from different later games, and showing both reads as
// a contradiction. Cards arrive sorted by shift size, so the first card
// per champion is the strongest signal.
export function cardsFor(data, teamId, game = null) {
  const cards = data.howToWinCards.filter(
    (c) => String(c.opponent_team_id) === String(teamId) && (game === null || c.game === game),
  );
  if (game !== null) return cards;
  const seen = new Set();
  return cards.filter((c) => {
    if (c.type !== "deny" || !c.champion) return true;
    if (seen.has(c.champion)) return false;
    seen.add(c.champion);
    return true;
  });
}

// Jungle archetypes for one team.
export function archetypesFor(data, teamId) {
  return data.jungleArchetypes[String(teamId)] || [];
}

// Objective medians for one team and game number.
export function objectivesFor(data, teamId, game = 1) {
  const entry = data.objectives[String(teamId)];
  if (!entry) return null;
  return (entry.by_game && entry.by_game[String(game)]) || null;
}

export { createSeries };
