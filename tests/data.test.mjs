// FEARLESS BOARD - unit tests for the data selectors (data.js).
// Run: node --test tests/data.test.mjs  (from the repo root)
import test from "node:test";
import assert from "node:assert/strict";
import { dnaFor } from "../docs/js/data.js";

// Team Liquid shape: 111 games overall, but Game 1 on blue is 28 games.
function fixtureData() {
  const picks = [];
  // Game 1 blue: 28 games x 5 picks = 140 pick rows.
  for (let i = 0; i < 28; i++) {
    picks.push({ champion: "rumble", game: 1, side: "blue", n: 5, wins: 3 });
  }
  // Game 1 red: 25 games.
  for (let i = 0; i < 25; i++) {
    picks.push({ champion: "yone", game: 1, side: "red", n: 5, wins: 2 });
  }
  // Other games: the rest of the 111.
  for (let i = 0; i < 58; i++) {
    picks.push({ champion: "rumble", game: 2, side: "blue", n: 5, wins: 3 });
  }
  const bans = [
    { champion: "yone", game: 1, side: "blue", n: 13, wins: 0 },
    { champion: "rumble", game: 2, side: "red", n: 4, wins: 0 },
  ];
  return {
    dna: {
      47363: {
        picks, bans,
        comfort: [],
        tendencies: { games: 111, first_pick_rate: 0.5, counter_pick_rate: 0.3 },
      },
    },
  };
}

test("dnaFor returns the overall game count with no filter", () => {
  const d = dnaFor(fixtureData(), "47363", {});
  assert.equal(d.games, 111);
});

test("dnaFor derives the filtered denominator from pick rows", () => {
  const data = fixtureData();
  // Game 1 blue: 28 games, not 111.
  assert.equal(dnaFor(data, "47363", { game: 1, side: "blue" }).games, 28);
  // Game 1 both sides: 28 blue + 25 red = 53 games.
  assert.equal(dnaFor(data, "47363", { game: 1, side: null }).games, 53);
  // Blue side, all games: (140 + 290) / 5 = 86.
  assert.equal(dnaFor(data, "47363", { game: null, side: "blue" }).games, 86);
  // Filtered pick aggregation still sums per champion.
  const d = dnaFor(data, "47363", { game: 1, side: "blue" });
  assert.equal(d.picks.length, 1);
  assert.equal(d.picks[0].champion, "rumble");
  assert.equal(d.picks[0].n, 140);
});
