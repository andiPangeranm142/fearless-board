import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../docs/js/fearless.js";
import {
  nextActions, poolPinch, seriesEquity, compositionCheck, teamSplits,
  seriesPlan, pairEvidenceFor,
} from "../docs/js/decision.js";

const champs = [
  ["a", "Alpha", "top"], ["b", "Bravo", "jungle"], ["c", "Charlie", "mid"],
  ["d", "Delta", "adc"], ["e", "Echo", "support"], ["f", "Foxtrot", "top"],
  ["g", "Golf", "jungle"], ["h", "Hotel", "mid"], ["i", "India", "adc"],
  ["j", "Juliett", "support"], ["k", "Kilo", "top"], ["l", "Lima", "mid"],
].map(([id, name, role]) => ({ id, name, role, picks: 20, bans: 10, wins: 11 }));

function fixtureData() {
  return {
    champions: champs,
    model: { intercept: 0, blue_side: 0.1, team_strength: 1, champion_contrib: { a: 0.4, b: 0.2, f: -0.2 } },
    teamStrength: { blue: 0.1, red: 0 },
    dna: {
      blue: {
        tendencies: { games: 20 },
        picks: [{ champion: "a", n: 10, wins: 7 }],
        comfort: [{ player: "Blue Top", role: "top", champion: "a", n: 10, win_rate: 0.7 }],
      },
      red: {
        tendencies: { games: 20 },
        picks: [{ champion: "c", n: 12, wins: 8 }, { champion: "d", n: 4, wins: 1 }],
        comfort: [
          { player: "Red Mid", role: "mid", champion: "c", n: 12, win_rate: 0.667 },
          { player: "Red Mid", role: "mid", champion: "h", n: 3, win_rate: 0.333 },
          { player: "Red ADC", role: "adc", champion: "d", n: 4, win_rate: 0.25 },
        ],
      },
    },
    howToWinCards: [{
      type: "deny", champion: "Charlie", opponent_team_id: "red", game: 3, delta_winrate: -0.1,
      evidence: { wins_denied: 2, n_denied: 10, wins_available: 6, n_available: 10 },
    }],
  };
}

test("ban recommendations are legal, evidence based, and outside the pick model", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  series.locked.push("d");
  const result = nextActions(data, series);
  assert.equal(result.actions.length, 5);
  assert.equal(result.actions[0].champion, "c");
  assert.equal(result.actions[0].modelDelta, null);
  assert.ok(result.actions.every((a) => a.champion !== "d"));
  assert.match(result.actions[0].reasons.join(" "), /8 wins in 12 games/);
  assert.equal(result.actions[0].components.denyEvidence, 0);
  assert.doesNotMatch(result.actions[0].reasons.join(" "), /deny association/i);
});

test("pick recommendations disclose model shift, role fit, and save or burn", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["f", "g", "h", "i", "j", "k"]) F.applyAction(series, id);
  const result = nextActions(data, series);
  assert.equal(result.step.type, "pick");
  assert.equal(result.actions[0].champion, "a");
  assert.ok(result.actions[0].modelDelta > 0);
  assert.equal(result.actions[0].saveOrBurn.trackedGames, 10);
  assert.match(result.actions[0].reasons.join(" "), /Partial drafts have no validated accuracy/);
});

test("pool pinch counts locked and used tracked comfort with severity", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  F.applyAction(series, "c");
  series.locked.push("d");
  const pinch = poolPinch(series, data.dna.red.comfort, (id) => id.toUpperCase());
  const mid = pinch.find((p) => p.player === "Red Mid");
  assert.equal(mid.unavailableGames, 12);
  assert.equal(mid.trackedGames, 15);
  assert.equal(mid.bestTarget.champion, "h");
  assert.ok(mid.severityScore > 50);
});

test("series equity respects score, target, and later game reach", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO3", blueTeam: "blue", redTeam: "red" });
  const start = seriesEquity(data, series, "blue");
  assert.ok(start.probability > 0.5 && start.probability < 1);
  assert.equal(start.reachLater, 1);
  series.score.blue = 2;
  assert.equal(seriesEquity(data, series, "blue").probability, 1);
});

test("completed draft has no next action and keeps pinch perspective", () => {
  const data = fixtureData();
  data.champions = Array.from({ length: 24 }, (_, i) => ({
    id: `x${i}`, name: `Champion ${i}`, role: "top", picks: 1, bans: 0, wins: 0,
  }));
  const series = F.createSeries({ format: "BO3", blueTeam: "blue", redTeam: "red" });
  for (let i = 0; i < 20; i++) assert.equal(F.applyAction(series, `x${i}`).ok, true);
  const result = nextActions(data, series);
  assert.equal(result.step, null);
  assert.deepEqual(result.actions, []);
  assert.equal(result.targetTeam, "red");
  assert.ok(result.pinch.length > 0);
});

test("Game 1 pick uses shipped deny card names as association evidence", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["f", "g", "h", "i", "j", "k"]) F.applyAction(series, id);
  const charlie = nextActions(data, series, { limit: 20 }).actions.find((a) => a.champion === "c");
  assert.match(charlie.reasons.join(" "), /Game 3 deny association/);
  assert.match(charlie.reasons.join(" "), /2\/10/);
});

test("reply check prices the strongest legal answer into ban ranking", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  const result = nextActions(data, series);
  for (const action of result.actions) {
    assert.ok(action.reply, "every shown ban carries a reply check");
    assert.equal(action.reply.type, "ban");
    assert.notEqual(action.reply.champion, action.champion);
    assert.ok(action.components.lookahead <= 0);
    const parts = Object.values(action.components).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(parts - action.score) < 1e-9, "components sum to the score");
    assert.match(action.reasons.join(" "), /Reply check: the strongest legal answer is ban/);
  }
  // Banning the opponent comfort champion removes it from their reply
  // options and from the target pool at the same time.
  const charlie = result.actions.find((a) => a.champion === "c");
  assert.ok(charlie);
  assert.notEqual(charlie.reply.champion, "c");
});

test("reply check reports net model shift after a pick and its answer", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["f", "g", "h", "i", "j", "k"]) F.applyAction(series, id);
  const result = nextActions(data, series);
  const alpha = result.actions.find((a) => a.champion === "a");
  assert.ok(alpha.reply);
  assert.equal(alpha.reply.type, "pick");
  assert.notEqual(alpha.reply.champion, "a");
  const expected = alpha.modelDelta - alpha.reply.modelDelta;
  assert.ok(Math.abs(alpha.reply.netModelDelta - expected) < 1e-9);
  assert.match(alpha.reasons.join(" "), /Net pick model shift after that reply/);
});

test("reply check fills same-side snake steps before the opponent answer", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  // Six bans, blue pick, then red picks twice in the snake.
  for (const id of ["f", "g", "h", "i", "j", "k", "a"]) F.applyAction(series, id);
  const result = nextActions(data, series);
  assert.equal(result.step.team, "red");
  for (const action of result.actions) {
    assert.equal(action.reply.intervening.length, 1);
    assert.equal(action.reply.intervening[0].type, "pick");
    assert.notEqual(action.reply.intervening[0].champion, action.champion);
    assert.notEqual(action.reply.champion, action.champion);
    assert.notEqual(action.reply.champion, action.reply.intervening[0].champion);
  }
});

test("lookahead can be disabled and then no reply component is added", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  const result = nextActions(data, series, { lookahead: false });
  assert.ok(result.actions.every((a) => a.components.lookahead === undefined));
});

function pairFixtureData() {
  const data = fixtureData();
  data.modelRowChampions = champs.map((c) => c.name);
  const idx = Object.fromEntries(champs.map((c, i) => [c.id, i]));
  const row = (blue, red, blueWon) => [
    "g", "15.1", 1, "blue", "red",
    blue.map((id) => idx[id]), red.map((id) => idx[id]), blueWon, 0,
  ];
  data.modelRows = [];
  // Alpha + Bravo together: 9 wins in 12 games. Alpha vs Charlie: the
  // Alpha team won 8 of 10.
  for (let i = 0; i < 12; i++) {
    data.modelRows.push(row(["a", "b", "d", "e", "f"], ["c", "g", "h", "i", "j"], i < 9 ? 1 : 0));
  }
  return data;
}

test("composition check reports role coverage and unscored pair history", () => {
  const data = pairFixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["k", "l", "f", "g", "h", "i"]) F.applyAction(series, id);
  F.applyAction(series, "a"); // blue pick
  F.applyAction(series, "c"); // red pick
  F.applyAction(series, "j"); // red pick
  F.applyAction(series, "b"); // blue pick
  const check = compositionCheck(data, series);
  assert.equal(check.available, true);
  assert.deepEqual(check.coverage.blue.covered.sort(), ["jungle", "top"]);
  assert.ok(check.coverage.blue.open.includes("mid"));
  const pair = check.pairs.find((p) => p.aName === "Alpha" && p.bName === "Bravo");
  assert.ok(pair);
  assert.equal(pair.n, 12);
  assert.equal(pair.wins, 9);
  const counter = check.counters.find((p) => p.aName === "Alpha" && p.bName === "Charlie");
  assert.ok(counter);
  assert.equal(counter.aWins, 9);
  assert.equal(counter.n, 12);
});

test("pair evidence is attached unscored and flips wins for red", () => {
  const data = pairFixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["k", "l", "f", "g", "h", "i"]) F.applyAction(series, id);
  F.applyAction(series, "b"); // blue pick Bravo
  const evidence = pairEvidenceFor(data, series, "a", "blue");
  assert.ok(evidence.synergy);
  assert.equal(evidence.synergy.withName, "Bravo");
  assert.equal(evidence.synergy.wins, 9);
  // From red's seat, Charlie against Bravo won only 3 of the same 12:
  // the versus record flips so wins count for the acting team.
  const redEvidence = pairEvidenceFor(data, series, "c", "red");
  assert.ok(redEvidence.counter);
  assert.equal(redEvidence.counter.versusName, "Bravo");
  assert.equal(redEvidence.counter.wins, 3);
  assert.equal(redEvidence.counter.n, 12);
  F.applyAction(series, "c");
  const flipped = pairEvidenceFor(data, series, "a", "blue");
  assert.ok(flipped.counter);
  assert.equal(flipped.counter.wins, 9);
  const result = nextActions(data, series, { limit: 5 });
  for (const action of result.actions) {
    assert.equal(action.components.pair, undefined, "pair history carries no points");
  }
});

test("team splits divide pick rows by five and keep exact records", () => {
  const data = fixtureData();
  // Two blue Game 1 wins and one red Game 1 loss, as pick rows.
  data.dna.blue.picks = [
    { champion: "a", game: 1, side: "blue", n: 10, wins: 10 },
    { champion: "b", game: 1, side: "red", n: 5, wins: 0 },
    { champion: "c", game: 5, side: "red", n: 5, wins: 5 },
  ];
  const splits = teamSplits(data, "blue");
  assert.deepEqual(
    { wins: splits.total.wins, games: splits.total.games },
    { wins: 3, games: 4 },
  );
  assert.equal(splits.bySide.blue.wins, 2);
  assert.equal(splits.bySide.red.games, 2);
  assert.equal(splits.byGame[1].wins, 2);
  assert.equal(splits.byGame[5].rate, 1);
  assert.equal(splits.total.exact, true);
});

test("series plan lists deny targets, reserve comfort, and pool arithmetic", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  const plan = seriesPlan(data, series);
  assert.equal(plan.denyTargets.length, 1);
  assert.equal(plan.denyTargets[0].champion, "Charlie");
  assert.equal(plan.reserve[0].player, "Blue Top");
  assert.equal(plan.reserve[0].champion, "Alpha");
  assert.equal(plan.poolLeft, champs.length);
  assert.equal(plan.poolAtFinalGame, champs.length - 40);
});

test("reply beam is exact: a candidate outside the base top twelve can enter", async () => {
  const { readFileSync } = await import("node:fs");
  const load = (name) => JSON.parse(readFileSync(new URL(`../docs/data/${name}.json`, import.meta.url), "utf8"));
  const meta = load("meta");
  const rows = load("model_rows");
  const data = {
    champions: meta.champions,
    model: load("model"),
    modelRows: rows.rows,
    modelRowChampions: rows.champions,
    teamStrength: Object.fromEntries(meta.teams.map((t) => [
      String(t.id), t.games < 3 ? 0 : t.wins / t.games - 0.5,
    ])),
    dna: load("draft_dna").teams,
    howToWinCards: load("how_to_win").cards,
  };
  const series = F.createSeries({ format: "BO5", blueTeam: "47351", redTeam: "47558" });
  for (let i = 0; i < 15; i++) {
    assert.equal(F.applyAction(series, String(data.champions[i].id)).ok, true);
  }
  const base = nextActions(data, series, { limit: 156, lookahead: false }).actions;
  assert.ok(base.findIndex((a) => a.name === "Renekton") >= 12,
    "Renekton starts outside the base top twelve");
  const shown = nextActions(data, series).actions;
  assert.ok(shown.some((a) => a.name === "Renekton"),
    "reply check lifts Renekton into the shown five");
  const all = nextActions(data, series, { limit: 156 }).actions;
  assert.deepEqual(shown.map((a) => a.champion), all.slice(0, 5).map((a) => a.champion));
});

test("deny target status tracks bans, picks, and later games", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  assert.equal(seriesPlan(data, series).denyTargets[0].status,
    "still available to pick in Game 1");
  F.applyAction(series, "c"); // blue bans Charlie
  assert.match(seriesPlan(data, series).denyTargets[0].status, /banned in Game 1/);
  const picked = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["f", "g", "h", "i", "j", "k"]) F.applyAction(picked, id);
  F.applyAction(picked, "c"); // blue picks Charlie in Game 1
  assert.match(seriesPlan(data, picked).denyTargets[0].status, /already picked/);
  picked.games.push({ number: 2, steps: [], winner: null, blueTeam: "blue", redTeam: "red" });
  assert.match(seriesPlan(data, picked).denyTargets[0].status, /historical/);
});

test("pool projection stops once the series is decided", () => {
  const data = fixtureData();
  const series = F.createSeries({ format: "BO3", blueTeam: "blue", redTeam: "red" });
  assert.equal(seriesPlan(data, series).seriesDecided, false);
  series.seriesWinner = "blue";
  const plan = seriesPlan(data, series);
  assert.equal(plan.seriesDecided, true);
  assert.equal(plan.poolAtFinalGame, null);
});

test("cross-team pair history pools both side orientations", () => {
  const data = pairFixtureData();
  const idx = Object.fromEntries(champs.map((c, i) => [c.id, i]));
  const row = (blue, red, blueWon) => [
    "g", "15.1", 1, "blue", "red",
    blue.map((id) => idx[id]), red.map((id) => idx[id]), blueWon, 0,
  ];
  // Five more meetings with Charlie on blue and Alpha on red; the
  // Charlie team won four of them. Pooled: Alpha team 10 wins in 17.
  for (let i = 0; i < 5; i++) {
    data.modelRows.push(row(["c", "g", "h", "i", "j"], ["a", "b", "d", "e", "f"], i < 4 ? 1 : 0));
  }
  const series = F.createSeries({ format: "BO5", blueTeam: "blue", redTeam: "red" });
  for (const id of ["k", "l", "f", "g", "h", "i"]) F.applyAction(series, id);
  F.applyAction(series, "a");
  F.applyAction(series, "c");
  const check = compositionCheck(data, series);
  const counter = check.counters.find((p) => p.aName === "Alpha" && p.bName === "Charlie");
  assert.ok(counter);
  assert.equal(counter.n, 17);
  assert.equal(counter.aWins, 10);
});
