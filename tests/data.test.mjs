// FEARLESS BOARD - unit tests for the data selectors (data.js).
// Run: node --test tests/data.test.mjs  (from the repo root)
import test from "node:test";
import assert from "node:assert/strict";
import { dnaFor, cardsFor } from "../docs/js/data.js";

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
        // Complete-ban denominators (Junie pipeline review #12).
        ban_games: {
          all: 100,
          by_game_side: { "1|blue": 26, "1|red": 24, "2|blue": 25, "2|red": 25 },
        },
      },
    },
  };
}

test("dnaFor returns the overall game count with no filter", () => {
  const d = dnaFor(fixtureData(), "47363", {});
  assert.equal(d.games, 111);
});

test("dnaFor returns the complete-ban denominator for ban rates", () => {
  const data = fixtureData();
  // Unfiltered: all games with complete bans, not the 111-game total.
  assert.equal(dnaFor(data, "47363", {}).banGames, 100);
  // Game 1 blue: 26 complete-ban games, not 28 games in scope.
  assert.equal(dnaFor(data, "47363", { game: 1, side: "blue" }).banGames, 26);
  // Game 1 both sides: 26 + 24.
  assert.equal(dnaFor(data, "47363", { game: 1, side: null }).banGames, 50);
  // Blue side, all games: 26 + 25.
  assert.equal(dnaFor(data, "47363", { game: null, side: "blue" }).banGames, 51);
});

test("dnaFor falls back to the games denominator without ban_games", () => {
  const data = fixtureData();
  delete data.dna["47363"].ban_games;
  assert.equal(dnaFor(data, "47363", {}).banGames, 111);
  assert.equal(dnaFor(data, "47363", { game: 1, side: "blue" }).banGames, 28);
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

  // cardsFor all-game fallback keeps one deny card per champion: the
  // opposite Azir card from Game 3 is dropped, the stronger Game 2
  // signal stays; per-game lists are untouched.
  const cardData = { howToWinCards: [
    { opponent_team_id: "1", game: 2, type: "deny", champion: "Azir", delta_winrate: -0.18 },
    { opponent_team_id: "1", game: 3, type: "deny", champion: "Azir", delta_winrate: 0.16 },
    { opponent_team_id: "1", game: 3, type: "deny", champion: "Xin Zhao", delta_winrate: -0.15 },
    { opponent_team_id: "2", game: 2, type: "deny", champion: "Azir", delta_winrate: -0.2 },
  ] };
  assert.deepEqual(cardsFor(cardData, "1", null).map((c) => c.champion), ["Azir", "Xin Zhao"]);
  assert.deepEqual(cardsFor(cardData, "1", 3).map((c) => c.champion), ["Azir", "Xin Zhao"]);
});
