// FEARLESS BOARD - unit tests for the pure draft engine + win-rate model.
// Run: node --test tests/fearless.test.mjs  (from the repo root)
import test from "node:test";
import assert from "node:assert/strict";
import {
  DRAFT_STEPS, createSeries, currentStep, gameComplete, applyAction,
  nextGame, recordWinner, canUse, snapshot, restore, seriesOver,
  predictWinRate, winRateForSeries, sigmoid, formatEvidence,
  fmtTime, fmtTimeOrNA, formatCardStats, cardTitle, gameSides, swapGameSides,
  teamScore, sidesDiffer, seriesSlotForTeam,
} from "../docs/js/fearless.js";

const CHAMPS = Array.from({ length: 40 }, (_, i) => `champ-${i}`);

test("draft order is BBBBBBPPPPPPBBBBPPPP with the standard snake", () => {
  assert.equal(DRAFT_STEPS.length, 20);
  const seq = DRAFT_STEPS.map((s) => s.type[0].toUpperCase()).join("");
  assert.equal(seq, "BBBBBBPPPPPPBBBBPPPP");
  assert.deepEqual(DRAFT_STEPS.slice(0, 6).map((s) => s.team),
    ["blue", "red", "blue", "red", "blue", "red"]);
  assert.deepEqual(DRAFT_STEPS.slice(6, 12).map((s) => s.team),
    ["blue", "red", "red", "blue", "blue", "red"]);
  assert.deepEqual(DRAFT_STEPS.slice(12, 16).map((s) => s.team),
    ["red", "blue", "red", "blue"]);
  assert.deepEqual(DRAFT_STEPS.slice(16).map((s) => s.team),
    ["red", "blue", "blue", "red"]);
});

test("a full game accepts 20 actions then reports complete", () => {
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  for (let i = 0; i < 20; i++) {
    const step = currentStep(s);
    assert.ok(step, `step ${i} exists`);
    const res = applyAction(s, CHAMPS[i]);
    assert.ok(res.ok, `step ${i}: ${res.reason || "ok"}`);
    assert.equal(res.step.type, DRAFT_STEPS[i].type);
    assert.equal(res.step.team, DRAFT_STEPS[i].team);
  }
  assert.equal(gameComplete(s), true);
  assert.equal(currentStep(s), null);
  assert.equal(applyAction(s, CHAMPS[20]).ok, false);
});

test("Fearless lock: picks from a finished game cannot be picked again", () => {
  // Series A: a locked pick is out of the pool entirely, so it cannot
  // be BANNED in the next game either.
  const a = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  for (let i = 0; i < 20; i++) applyAction(a, CHAMPS[i]);
  assert.equal(recordWinner(a, "blue").ok, true);
  assert.equal(nextGame(a).ok, true);
  // champ-6 was the first pick (blue, step 7). Step 1 of game 2 is a ban,
  // and the locked champion must be refused there too.
  const banCheck = canUse(a, CHAMPS[6]);
  assert.equal(banCheck.ok, false);
  assert.match(banCheck.reason, /locked/i);
  assert.equal(applyAction(a, CHAMPS[6]).ok, false);
  assert.equal(currentStep(a).type, "ban");

  // Series B: the same locked pick cannot be PICKED in the next game.
  const b = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  for (let i = 0; i < 20; i++) applyAction(b, CHAMPS[i]);
  assert.equal(recordWinner(b, "blue").ok, true);
  assert.equal(nextGame(b).ok, true);
  for (let i = 0; i < 6; i++) assert.equal(applyAction(b, `fresh-ban-${i}`).ok, true);
  assert.equal(currentStep(b).type, "pick");
  const check = canUse(b, CHAMPS[6]);
  assert.equal(check.ok, false);
  assert.match(check.reason, /locked/i);
  // ...but a champion never picked in game 1 is free to pick.
  assert.equal(canUse(b, "fresh-pick-0").ok, true);
});

test("a champion cannot be used twice in the same game", () => {
  const s = createSeries({ format: "BO3", blueTeam: "A", redTeam: "B" });
  assert.equal(applyAction(s, CHAMPS[0]).ok, true); // blue ban
  assert.equal(applyAction(s, CHAMPS[0]).ok, false); // red ban, same champ
  assert.match(applyAction(s, CHAMPS[0]).reason, /already used/i);
});

test("series ends at first-to-2 in BO3 and first-to-3 in BO5", () => {
  const s3 = createSeries({ format: "BO3", blueTeam: "A", redTeam: "B" });
  let n = 0;
  for (let g = 0; g < 2; g++) {
    for (let i = 0; i < 20; i++) {
      const id = `g${g}-c${i}`;
      assert.equal(applyAction(s3, id).ok, true, `game ${g + 1} step ${i}`);
      n += 1;
    }
    assert.equal(recordWinner(s3, "blue").ok, true);
    if (g === 0) assert.equal(nextGame(s3).ok, true);
  }
  assert.equal(s3.seriesWinner, "blue");
  assert.equal(s3.score.blue, 2);
  assert.equal(n, 40);
  assert.equal(nextGame(s3).ok, false);
  assert.equal(canUse(s3, "anything").ok, false);

  const s5 = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 20; i++) assert.equal(applyAction(s5, `g${g}-c${i}`).ok, true);
    assert.equal(recordWinner(s5, "red").ok, true);
    if (g < 2) assert.equal(nextGame(s5).ok, true);
  }
  assert.equal(s5.seriesWinner, "red");
});

test("nextGame refuses an unfinished game; winner needs a finished game", () => {
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  assert.equal(nextGame(s).ok, false);
  assert.equal(recordWinner(s, "blue").ok, false);
  applyAction(s, CHAMPS[0]);
  assert.equal(nextGame(s).ok, false);
});

test("snapshot / restore round-trips the whole series", () => {
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  applyAction(s, CHAMPS[0]);
  applyAction(s, CHAMPS[1]);
  const snap = snapshot(s);
  const copy = restore(snap);
  assert.deepEqual(copy, s);
  assert.throws(() => restore({ nope: true }), /invalid scenario/);
});

test("restore rejects invalid scenarios instead of replacing a valid draft", () => {
  // Junie frontend review #13: {games: [], score: {}} must throw.
  assert.throws(() => restore({ games: [], score: {} }), /invalid scenario/);
  assert.throws(() => restore({ format: "BO5", games: [], score: { blue: 0, red: 0 }, locked: [], currentGame: 1 }), /invalid scenario/);
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  const badSteps = snapshot(s);
  badSteps.games[0].steps = Array.from({ length: 21 }, (_, i) => (
    { type: "ban", team: i % 2 ? "red" : "blue", champion: `c${i}`, index: i }));
  assert.throws(() => restore(badSteps), /invalid scenario/);
  const badStep = snapshot(s);
  badStep.games[0].steps = [{ type: "steal", team: "blue", champion: "x", index: 0 }];
  assert.throws(() => restore(badStep), /invalid scenario/);
  const badScore = snapshot(s);
  badScore.score = { blue: "0", red: 0 };
  assert.throws(() => restore(badScore), /invalid scenario/);
  const badFormat = snapshot(s);
  badFormat.format = "BO7";
  assert.throws(() => restore(badFormat), /invalid scenario/);
});

test("win-rate model: empty draft is the blue baseline, picks move it", () => {
  const model = {
    intercept: -0.09, blue_side: 0.11, team_strength: 0.34,
    champion_contrib: { "xin-zhao": 0.18, "kalista": -0.19 },
  };
  const base = predictWinRate(model, { bluePicks: [], redPicks: [] });
  assert.ok(Math.abs(base - sigmoid(0.02)) < 1e-9);
  assert.ok(base > 0.5, "blue side starts above 50%");
  const withPick = predictWinRate(model, { bluePicks: ["xin-zhao"], redPicks: [] });
  assert.ok(withPick > base, "a strong blue pick raises blue win rate");
  const withCounter = predictWinRate(model, { bluePicks: [], redPicks: ["xin-zhao"] });
  assert.ok(withCounter < base, "the same pick on red lowers blue win rate");
  const team = predictWinRate(model, {
    bluePicks: [], redPicks: [], blueTeam: "A", redTeam: "B",
    teamStrength: { A: 0.13, B: -0.05 },
  });
  assert.ok(team > base, "stronger blue team raises blue win rate");
});

test("winRateForSeries follows the draft as it is played", () => {
  const model = {
    intercept: -0.09, blue_side: 0.11, team_strength: 0,
    champion_contrib: { "xin-zhao": 0.18 },
  };
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  const before = winRateForSeries(model, s, null);
  assert.equal(before.bluePicks, 0);
  // 6 bans first; bans do not change the pick-based model.
  for (let i = 0; i < 6; i++) applyAction(s, `ban-${i}`);
  const afterBans = winRateForSeries(model, s, null);
  assert.ok(Math.abs(afterBans.blue - before.blue) < 1e-9);
  // Step 7 is a blue pick: Xin Zhao.
  applyAction(s, "xin-zhao");
  const afterPick = winRateForSeries(model, s, null);
  assert.equal(afterPick.bluePicks, 1);
  assert.ok(afterPick.blue > before.blue);
});

test("formatEvidence: structured evidence objects render as counts, never [object Object]", () => {
  const deny = formatEvidence({
    n: 23, evidence: { n_denied: 11, wins_denied: 7, n_available: 12, wins_available: 5, rate_available: 0.42 },
  });
  assert.equal(deny, "Evidence: denied 7/11 won; open 5/12 won.");
  const gameNo = formatEvidence({
    n: 5, evidence: { wins: 4, game1_rate: 0.267, game1_n: 15 },
  });
  assert.equal(gameNo, "Evidence: 4 wins in 5 later games; Game 1 rate 26.7% (n=15).");
  assert.equal(formatEvidence({ evidence: "Within-Fearless comparison, n=23." }),
    "Within-Fearless comparison, n=23.");
  assert.equal(formatEvidence({}), "");
  assert.equal(formatEvidence({ evidence: { unknown_shape: 1 } }), "");
  assert.ok(!deny.includes("[object Object]") && !gameNo.includes("[object Object]"));
});

test("nextGame without a recorded winner refuses and mutates nothing", () => {
  const s = createSeries({ format: "BO5", blueTeam: "A", redTeam: "B" });
  for (let i = 0; i < 20; i++) applyAction(s, CHAMPS[i]);
  assert.equal(gameComplete(s), true);
  const res = nextGame(s);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "record the winner before starting the next game");
  assert.deepEqual(s.locked, []);
  assert.equal(s.games.length, 1);
  assert.equal(s.currentGame, 1);
});

test("nextGame on a decided series refuses and mutates nothing", () => {
  const s = createSeries({ format: "BO3", blueTeam: "A", redTeam: "B" });
  for (let g = 0; g < 2; g++) {
    for (let i = 0; i < 20; i++) applyAction(s, CHAMPS[g * 20 + i]);
    assert.equal(recordWinner(s, "blue").ok, true);
    if (g === 0) assert.equal(nextGame(s).ok, true);
  }
  assert.equal(s.seriesWinner, "blue");
  const lockedBefore = [...s.locked];
  assert.equal(nextGame(s).ok, false);
  assert.deepEqual(s.locked, lockedBefore);
  assert.equal(s.games.length, 2);
});

test("seriesOver is false while the final game is undecided", () => {
  const s = createSeries({ format: "BO3", blueTeam: "A", redTeam: "B" });
  for (let i = 0; i < 20; i++) applyAction(s, CHAMPS[i]);
  assert.equal(recordWinner(s, "blue").ok, true);
  assert.equal(nextGame(s).ok, true);
  for (let i = 0; i < 20; i++) applyAction(s, CHAMPS[20 + i]);
  assert.equal(recordWinner(s, "red").ok, true);
  assert.equal(nextGame(s).ok, true);
  // Game 3 (the last allowed game) has started but has no winner yet.
  assert.equal(seriesOver(s), false);
  assert.equal(s.currentGame, 3);
  // Game 3 needs fresh champions: games 1-2 picks are locked by Fearless.
  for (let i = 0; i < 20; i++) applyAction(s, `g3-champ-${i}`);
  assert.equal(recordWinner(s, "blue").ok, true);
  assert.equal(seriesOver(s), true);
});

test("fmtTime rounds the total first, never renders 25:60", () => {
  assert.equal(fmtTime(1559.5), "26:00");
  assert.equal(fmtTime(499.5), "8:20");
  assert.equal(fmtTime(1597), "26:37");
  assert.equal(fmtTime(0), "0:00");
  assert.equal(fmtTimeOrNA(null), "n/a");
  assert.equal(fmtTimeOrNA(undefined), "n/a");
  assert.equal(fmtTimeOrNA(413.5), "6:54");
});

test("formatCardStats labels the interval as the denied-group rate interval", () => {
  const card = {
    n: 23, rate: 7 / 11, delta_winrate: 0.22,
    interval: [0.354, 0.848],
    evidence: { n_denied: 11, wins_denied: 7, n_available: 12, wins_available: 5, rate_available: 0.42 },
  };
  const stats = formatCardStats(card);
  assert.ok(stats.includes("95% interval on denied rate"));
  assert.ok(stats.includes("35.4% to 84.8%"));
  assert.ok(stats.includes("Denied <strong class=\"num\">7/11</strong>"));
  assert.ok(stats.includes("open <strong class=\"num\">5/12</strong>"));
  assert.ok(stats.includes("+22.0 pts"));
  assert.equal(formatCardStats({ n: 5 }), "");
  // The card title must follow the sign of the deny shift: denying
  // only helps when the opponent win rate is lower with the champion
  // locked than left open.
  const base = { type: "deny", champion: "Azir", title: "Deny Azir in Game 1" };
  assert.equal(cardTitle({ ...base, delta_winrate: -0.2 }), "Pick-lock Azir in Game 1 to deny it");
  assert.equal(cardTitle({ ...base, delta_winrate: 0.2 }), "Do not pick-lock Azir in Game 1 to deny it");
  assert.equal(cardTitle({ ...base, delta_winrate: 0 }), "No clear deny signal on Azir");
  assert.equal(cardTitle({ type: "game_number", title: "Game 2 vs Game 1" }), "Game 2 vs Game 1");
});

// --- Per-game side selector -------------------------------------------------

function playFullGame(s, winner) {
  for (let i = 0; i < 20; i++) {
    assert.equal(applyAction(s, `g${s.currentGame}-c${i}`).ok, true);
  }
  assert.equal(recordWinner(s, winner).ok, true);
}

test("gameSides defaults to the series assignment; swapGameSides swaps only the current game", () => {
  const s = createSeries({ format: "BO5", blueTeam: "C9", redTeam: "FLY" });
  assert.deepEqual(gameSides(s), { blue: "C9", red: "FLY" });
  assert.equal(sidesDiffer(s), false);
  assert.equal(teamScore(s, "C9"), 0);
  assert.equal(seriesSlotForTeam(s, "C9"), "blue");
  assert.equal(seriesSlotForTeam(s, "FLY"), "red");
  assert.equal(seriesSlotForTeam(s, "TL"), null);

  assert.equal(swapGameSides(s).ok, true);
  assert.deepEqual(gameSides(s), { blue: "FLY", red: "C9" });
  assert.equal(sidesDiffer(s), true);
  // The series-level assignment is unchanged: only the game moved.
  assert.equal(s.blueTeam, "C9");
  assert.equal(s.redTeam, "FLY");
  // Swapping back restores the default.
  assert.equal(swapGameSides(s).ok, true);
  assert.deepEqual(gameSides(s), { blue: "C9", red: "FLY" });
  assert.equal(sidesDiffer(s), false);
});

test("sides are per game: game 2 inherits game 1 sides until swapped back", () => {
  const s = createSeries({ format: "BO5", blueTeam: "C9", redTeam: "FLY" });
  assert.equal(swapGameSides(s).ok, true); // game 1: FLY blue, C9 red
  playFullGame(s, "red"); // C9 (red slot) wins game 1
  assert.equal(nextGame(s).ok, true);
  // Game 2 inherits the swapped sides.
  assert.deepEqual(gameSides(s), { blue: "FLY", red: "C9" });
  assert.equal(swapGameSides(s).ok, true); // swap back for game 2
  assert.deepEqual(gameSides(s), { blue: "C9", red: "FLY" });
  playFullGame(s, "blue"); // C9 (blue slot) wins game 2
  assert.equal(nextGame(s).ok, true);
  // Game 3 inherits game 2 sides (C9 blue); game 1 still records FLY blue.
  assert.deepEqual(gameSides(s), { blue: "C9", red: "FLY" });
  assert.deepEqual(gameSides(s, s.games[0]), { blue: "FLY", red: "C9" });
  assert.deepEqual(gameSides(s, s.games[1]), { blue: "C9", red: "FLY" });
});

test("recordWinner credits the team, not the slot, after a swap", () => {
  const s = createSeries({ format: "BO3", blueTeam: "C9", redTeam: "FLY" });
  assert.equal(swapGameSides(s).ok, true); // game 1: C9 on red
  playFullGame(s, "red"); // C9 wins on the red slot
  assert.equal(s.score.blue, 1, "C9 is the series blue team, so its win lands in score.blue");
  assert.equal(s.score.red, 0);
  assert.equal(teamScore(s, "C9"), 1);
  assert.equal(teamScore(s, "FLY"), 0);
  assert.equal(nextGame(s).ok, true);
  // Game 2 still swapped: FLY on blue wins, and it must land in score.red.
  playFullGame(s, "blue");
  assert.equal(s.score.blue, 1);
  assert.equal(s.score.red, 1);
  assert.equal(teamScore(s, "FLY"), 1);
  assert.equal(nextGame(s).ok, true);
  // Game 3: swap back, C9 on blue wins the series.
  assert.equal(swapGameSides(s).ok, true);
  playFullGame(s, "blue");
  assert.equal(s.seriesWinner, "blue", "seriesWinner names the series slot of C9");
  assert.equal(s.score.blue, 2);
});

test("swapGameSides is blocked once the game has a winner or the series is decided", () => {
  const s = createSeries({ format: "BO3", blueTeam: "C9", redTeam: "FLY" });
  playFullGame(s, "blue");
  const blocked = swapGameSides(s);
  assert.equal(blocked.ok, false);
  assert.match(blocked.reason, /locked/i);
  assert.deepEqual(gameSides(s), { blue: "C9", red: "FLY" });
  // After the series is decided, swapping is refused too.
  assert.equal(nextGame(s).ok, true);
  playFullGame(s, "blue");
  assert.equal(s.seriesWinner, "blue");
  assert.equal(swapGameSides(s).ok, false);
});

test("winRateForSeries applies team strength by current-game sides", () => {
  const model = {
    intercept: 0, blue_side: 0, team_strength: 1,
    champion_contrib: {},
  };
  const strength = { C9: 0.2, FLY: -0.1 };
  const s = createSeries({ format: "BO5", blueTeam: "C9", redTeam: "FLY" });
  const normal = winRateForSeries(model, s, strength);
  assert.equal(swapGameSides(s).ok, true);
  const swapped = winRateForSeries(model, s, strength);
  // Swapped: blue is FLY (-0.1) and red is C9 (0.2), so the blue win
  // rate must fall by exactly the strength swing (0.6 logit points).
  assert.ok(swapped.blue < normal.blue, "swapped sides flip the team-strength edge");
  const expected = sigmoid((strength.FLY - strength.C9));
  assert.ok(Math.abs(swapped.blue - expected) < 1e-9);
});

test("snapshot/restore round-trips sides; old snapshots without sides still load", () => {
  const s = createSeries({ format: "BO5", blueTeam: "C9", redTeam: "FLY" });
  assert.equal(swapGameSides(s).ok, true);
  applyAction(s, "champ-0");
  const copy = restore(snapshot(s));
  assert.deepEqual(copy, s);
  assert.deepEqual(gameSides(copy), { blue: "FLY", red: "C9" });

  // An old snapshot (no per-game side fields) loads and falls back to
  // the series assignment.
  const old = createSeries({ format: "BO5", blueTeam: "C9", redTeam: "FLY" });
  delete old.games[0].blueTeam;
  delete old.games[0].redTeam;
  const loaded = restore(snapshot(old));
  assert.deepEqual(gameSides(loaded), { blue: "C9", red: "FLY" });
  assert.equal(swapGameSides(loaded).ok, true);

  // Invalid sides are rejected instead of replacing a valid draft.
  const badSame = snapshot(s);
  badSame.games[0].blueTeam = "C9";
  badSame.games[0].redTeam = "C9";
  assert.throws(() => restore(badSame), /invalid scenario/);
  const badTeam = snapshot(s);
  badTeam.games[0].blueTeam = "TL";
  assert.throws(() => restore(badTeam), /invalid scenario/);
});
