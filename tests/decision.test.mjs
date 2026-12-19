import test from "node:test";
import assert from "node:assert/strict";
import * as F from "../docs/js/fearless.js";
import { nextActions, poolPinch, seriesEquity } from "../docs/js/decision.js";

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
