// FEARLESS BOARD - jsdom integration tests for the rendered app.
// Boots the real app.js against docs/index.html with fetch stubbed to
// the real docs/data/*.json, then drives the pool by clicking buttons.
// Run: node --test tests/browser.test.mjs  (from the repo root)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { pathToFileURL } from "node:url";

const REPO = new URL("../", import.meta.url).pathname;

async function boot() {
  const html = readFileSync(`${REPO}docs/index.html`, "utf8");
  const dom = new JSDOM(html, { url: "http://localhost/" });
  const { window } = dom;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = window.localStorage;
  globalThis.fetch = async (url) => {
    const file = String(url).replace(/^data\//, "");
    try {
      const body = readFileSync(`${REPO}docs/data/${file}`, "utf8");
      return { ok: true, json: async () => JSON.parse(body) };
    } catch {
      return { ok: false, status: 404, json: async () => ({}) };
    }
  };
  // Cache-busting query so each boot gets a fresh app.js module instance
  // bound to this boot's document (Node caches plain file URL imports).
  bootCount += 1;
  await import(`${pathToFileURL(`${REPO}docs/js/app.js`).href}?boot=${bootCount}`);
  // init() is async; wait for the pool to render.
  for (let i = 0; i < 100; i++) {
    if (window.document.querySelectorAll("#pool button[data-champ]").length > 0) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  return window;
}

let bootCount = 0;

function poolButtons(doc) {
  return [...doc.querySelectorAll("#pool button[data-champ]")];
}

function firstEnabled(doc) {
  return poolButtons(doc).find((b) => !b.disabled);
}

test("a locked champion can be neither banned nor picked in the next game", async () => {
  const window = await boot();
  const doc = window.document;
  assert.ok(poolButtons(doc).length > 0, "pool rendered");

  // Game 1: play the full 20-step draft, clicking the first enabled
  // button each time. Record the first pick of the game.
  let firstPick = null;
  for (let i = 0; i < 20; i++) {
    const btn = firstEnabled(doc);
    assert.ok(btn, `step ${i + 1} has an enabled champion`);
    if (i === 6) firstPick = btn.getAttribute("data-champ");
    btn.click();
  }
  assert.ok(firstPick, "first pick recorded");
  // Record the winner and start game 2.
  doc.getElementById("btn-blue-won").click();
  doc.getElementById("btn-next-game").click();

  // Game 2 step 1 is a ban: the locked champion is out of the series
  // pool, so it must be disabled and tagged there too.
  const banBtn = doc.querySelector(`#pool button[data-champ="${firstPick}"]`);
  assert.ok(banBtn, "locked champion is in the pool");
  assert.equal(banBtn.disabled, true, "locked champion cannot be banned in game 2");
  assert.ok(banBtn.textContent.includes("Locked (Fearless)"),
    "Locked tag shown on a ban step");

  // Play the 6 bans with other champions, then the first pick step
  // must forbid the locked champion.
  for (let i = 0; i < 6; i++) {
    const btn = poolButtons(doc).find(
      (b) => !b.disabled && b.getAttribute("data-champ") !== firstPick);
    assert.ok(btn, `ban ${i + 1} has another enabled champion`);
    btn.click();
  }
  const pickBtn = doc.querySelector(`#pool button[data-champ="${firstPick}"]`);
  assert.equal(pickBtn.disabled, true, "locked champion cannot be picked in game 2");
  assert.ok(pickBtn.textContent.includes("Locked (Fearless)"),
    "Locked tag shown on a pick step");
});

test("keyboard-only draft keeps focus in the pool after every action", async () => {
  const window = await boot();
  const doc = window.document;
  // Simulate a keyboard user: focus a pool button, activate it, and the
  // board must hand focus to the next playable champion, never drop it
  // to <body> (Junie frontend review #6).
  for (let i = 0; i < 20; i++) {
    const active = doc.activeElement;
    const btn = (active && active.closest && active.closest("#pool"))
      ? active
      : firstEnabled(doc);
    assert.ok(btn, `step ${i + 1} has a focused/enabled champion`);
    btn.focus();
    btn.click();
    const after = doc.activeElement;
    if (i < 19) {
      assert.ok(after && after.closest("#pool"),
        `step ${i + 1}: focus left the pool (now on ${after && after.id || after && after.tagName})`);
      assert.equal(after.disabled, false, `step ${i + 1}: focus landed on a disabled button`);
    }
  }
  // Draft complete: focus moves to a stable control (record the winner).
  assert.equal(doc.activeElement.id, "btn-blue-won",
    `after the draft, focus should be on the winner control, got ${doc.activeElement.id}`);
});

test("pool shows the current step, the observed-only pool note, and lock reasons", async () => {
  const window = await boot();
  const doc = window.document;
  // Compact step indicator next to the pool (Junie frontend #17).
  assert.ok(doc.getElementById("pool-step").textContent.includes("Step 1 of 20"),
    `pool step indicator, got: ${doc.getElementById("pool-step").textContent}`);
  const first = firstEnabled(doc);
  first.focus();
  first.click();
  assert.ok(doc.getElementById("pool-step").textContent.includes("Step 2 of 20"),
    `pool step advances, got: ${doc.getElementById("pool-step").textContent}`);
  // Observed-only pool disclosure (Junie frontend #11).
  assert.ok(doc.getElementById("pool-note").textContent.includes("observed in pro play"),
    `pool note discloses the observed-only pool, got: ${doc.getElementById("pool-note").textContent}`);
  assert.ok(doc.getElementById("pool-note").textContent.includes("not the full League of Legends roster"));
  // Accessible name carries the lock reason (Junie frontend #14):
  // play the rest of Game 1 (one ban already played above), then check
  // the locked pick on a Game 2 pick step.
  let firstPick = null;
  for (let i = 0; i < 19; i++) {
    const btn = firstEnabled(doc);
    if (i === 5) firstPick = btn.getAttribute("data-champ");
    btn.focus();
    btn.click();
  }
  doc.getElementById("btn-blue-won").click();
  doc.getElementById("btn-next-game").click();
  for (let i = 0; i < 6; i++) {
    const btn = poolButtons(doc).find(
      (b) => !b.disabled && b.getAttribute("data-champ") !== firstPick);
    btn.click();
  }
  const pickBtn = doc.querySelector(`#pool button[data-champ="${firstPick}"]`);
  assert.ok(pickBtn.getAttribute("aria-label").includes("locked by Fearless"),
    `aria-label carries the lock reason, got: ${pickBtn.getAttribute("aria-label")}`);
  assert.ok(pickBtn.getAttribute("aria-label").includes("picked"),
    `aria-label carries pick counts, got: ${pickBtn.getAttribute("aria-label")}`);
});

test("How to Win fallback cards say which game they come from", async () => {
  const window = await boot();
  const doc = window.document;
  // Game 1 has no How to Win cards (they describe Game 1 locks), so the
  // board falls back to other games: each card must say so (#9).
  const text = doc.getElementById("htw-list").textContent;
  assert.ok(text.includes("Fallback evidence from Game"),
    `fallback label missing, got: ${text.slice(0, 200)}`);
  assert.ok(text.includes("no Game 1 card exists for this opponent"));
});

test("reset asks before discarding an unsaved draft", async () => {
  const window = await boot();
  const doc = window.document;
  const first = firstEnabled(doc);
  const champ = first.getAttribute("data-champ");
  first.focus();
  first.click();
  assert.equal(doc.querySelector(`#pool button[data-champ="${champ}"]`).disabled, true);
  // Decline: the draft survives.
  window.confirm = () => false;
  doc.getElementById("btn-reset").click();
  assert.equal(doc.querySelector(`#pool button[data-champ="${champ}"]`).disabled, true,
    "declined reset must keep the draft");
  // Accept: the draft is discarded.
  window.confirm = () => true;
  doc.getElementById("btn-reset").click();
  assert.equal(doc.querySelector(`#pool button[data-champ="${champ}"]`).disabled, false,
    "accepted reset must clear the draft");
});

test("scenario actions name the scenario, deletion announces and moves focus", async () => {
  const window = await boot();
  const doc = window.document;
  window.prompt = () => "G3 test";
  doc.getElementById("btn-save").click();
  const loadBtn = doc.querySelector("#scenario-list button[data-load]");
  assert.ok(loadBtn, "saved scenario renders a Load button");
  assert.equal(loadBtn.getAttribute("aria-label"), "Load scenario G3 test");
  const delBtn = doc.querySelector("#scenario-list button[data-del]");
  assert.equal(delBtn.getAttribute("aria-label"), "Delete scenario G3 test");
  delBtn.click();
  assert.ok(doc.getElementById("live-region").textContent.includes('Deleted scenario "G3 test"'),
    `deletion announced, got: ${doc.getElementById("live-region").textContent}`);
  assert.equal(doc.querySelectorAll("#scenario-list button[data-load]").length, 0);
  assert.equal(doc.activeElement.id, "btn-save",
    `focus moves to a surviving control, got ${doc.activeElement.id}`);
});

test("objective table shows real quartiles and the DNA denominator is filtered", async () => {
  const window = await boot();
  const doc = window.document;
  const rows = [...doc.querySelectorAll("#obj-table tbody tr")].map((tr) => tr.textContent);
  assert.equal(rows.length, 4);
  // Team Liquid Game 1 first voidgrub: real p25/p75 413.5-568.2 s.
  assert.ok(rows[1].includes("6:54 - 9:28"),
    `grub quartiles are real, got: ${rows[1]}`);
  assert.ok(rows[1].includes("55.6%"), `grub secure rate shown, got: ${rows[1]}`);
  assert.ok(rows[0].includes("44.7%"), `drake secure rate shown, got: ${rows[0]}`);
  // No-pick win-rate note no longer claims the 52.8% baseline is the start.
  assert.ok(!doc.getElementById("wr-note").textContent.includes("starts from the blue-side baseline"));
  assert.ok(doc.getElementById("wr-note").textContent.includes("observed blue-side win rate"));

  // Filter DNA to Game 1 blue: 28 games in scope, not 111.
  const gameSel = doc.getElementById("dna-game-select");
  gameSel.value = "1";
  gameSel.dispatchEvent(new window.Event("change", { bubbles: true }));
  const sideSel = doc.getElementById("dna-side-select");
  sideSel.value = "blue";
  sideSel.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.ok(doc.getElementById("dna-src").textContent.includes("28 games in scope"),
    `filtered denominator, got: ${doc.getElementById("dna-src").textContent}`);
  const firstPickRow = doc.querySelector("#dna-picks tbody tr");
  assert.ok(firstPickRow.textContent.includes("28.6%"),
    `filtered pick rate, got: ${firstPickRow.textContent}`);
});

// --- Per-game side selector -------------------------------------------------

async function playFullGame(doc) {
  for (let i = 0; i < 20; i++) {
    const btn = firstEnabled(doc);
    assert.ok(btn, `step ${i + 1} has an enabled champion`);
    btn.click();
  }
}

test("swap sides swaps the team names and the win-rate note; default is C9 on blue", async () => {
  const window = await boot();
  const doc = window.document;
  const swapBtn = doc.getElementById("btn-swap-sides");
  assert.ok(swapBtn, "swap button exists");
  assert.equal(swapBtn.disabled, false, "swap is enabled before the draft starts");
  assert.equal(doc.getElementById("blue-team-name").textContent, "C9 (Blue)");
  assert.equal(doc.getElementById("red-team-name").textContent, "TL (Red)");
  assert.ok(doc.getElementById("wr-note").textContent.includes("(C9 vs TL)"),
    `default note names C9 vs TL, got: ${doc.getElementById("wr-note").textContent}`);

  swapBtn.click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "TL (Blue)");
  assert.equal(doc.getElementById("red-team-name").textContent, "C9 (Red)");
  assert.ok(doc.getElementById("wr-note").textContent.includes("(TL vs C9)"),
    `swapped note names TL vs C9, got: ${doc.getElementById("wr-note").textContent}`);
  assert.ok(doc.getElementById("board-summary").textContent.includes("Blue TL"),
    "screen-reader board summary follows the swap");

  // Undo restores the default sides; redo re-applies the swap.
  doc.getElementById("btn-undo").click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "C9 (Blue)");
  doc.getElementById("btn-redo").click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "TL (Blue)");
});

test("sides are per game: game 2 inherits game 1 sides; winner credits the team", async () => {
  const window = await boot();
  const doc = window.document;
  window.confirm = () => true;
  doc.getElementById("btn-swap-sides").click();
  assert.equal(doc.getElementById("red-team-name").textContent, "C9 (Red)");

  await playFullGame(doc);
  // C9 is on red in game 1: record the red win.
  doc.getElementById("btn-red-won").click();
  assert.equal(doc.getElementById("red-score").textContent, "1", "C9 win shows on the red column");
  assert.equal(doc.getElementById("blue-score").textContent, "0");
  assert.ok(doc.getElementById("board-status").textContent.includes("C9 won"),
    `status names C9 as the winner, got: ${doc.getElementById("board-status").textContent}`);
  // Sides freeze once the game has a winner.
  assert.equal(doc.getElementById("btn-swap-sides").disabled, true, "swap locked after the winner");

  doc.getElementById("btn-next-game").click();
  // Game 2 inherits the swapped sides (TL blue, C9 red).
  assert.equal(doc.getElementById("game-label").textContent, "Game 2 of 5");
  assert.equal(doc.getElementById("blue-team-name").textContent, "TL (Blue)");
  assert.equal(doc.getElementById("red-team-name").textContent, "C9 (Red)");
  assert.equal(doc.getElementById("btn-swap-sides").disabled, false, "swap available again in game 2");
  // Swap back for game 2: C9 returns to blue, and the game 1 score stays with C9.
  doc.getElementById("btn-swap-sides").click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "C9 (Blue)");
  assert.equal(doc.getElementById("blue-score").textContent, "1", "C9 keeps its game 1 win on blue");
  assert.equal(doc.getElementById("red-score").textContent, "0");
});

test("save/load keeps the swapped sides; prep sheet follows the current game", async () => {
  const window = await boot();
  const doc = window.document;
  window.confirm = () => true;
  window.prompt = () => "swapped sides";
  doc.getElementById("btn-swap-sides").click();
  doc.getElementById("btn-save").click();
  assert.ok(doc.querySelector("#scenario-list button[data-load]"), "swapped scenario saved");
  assert.ok(doc.getElementById("prep-sheet").textContent.includes("TL vs C9"),
    `prep sheet header follows the swap, got: ${doc.getElementById("prep-sheet").textContent.slice(0, 80)}`);

  // Reset clears the swap; loading the scenario brings it back.
  doc.getElementById("btn-reset").click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "C9 (Blue)");
  doc.querySelector("#scenario-list button[data-load]").click();
  assert.equal(doc.getElementById("blue-team-name").textContent, "TL (Blue)");
  assert.equal(doc.getElementById("red-team-name").textContent, "C9 (Red)");
  assert.ok(doc.getElementById("prep-sheet").textContent.includes("TL vs C9"),
    "prep sheet follows the loaded swap");
});

test("reply check, composition check, self-scout, and series plan render", async () => {
  const window = await boot();
  const doc = window.document;
  // Default state: Game 1 step 1, C9 ban against Team Liquid.
  const actions = doc.getElementById("action-list").textContent;
  assert.match(actions, /Reply check: the strongest legal answer is ban/);
  assert.match(actions, /reply lookahead/);
  const composition = doc.getElementById("composition").textContent;
  assert.match(composition, /C9 \(blue\): no picks yet/);
  assert.match(composition, /carries no ranking points/);
  const scout = doc.getElementById("self-scout").textContent;
  // Shipped aggregates: C9 90-52 overall, 50-19 on blue, 2-4 in Game 5.
  assert.match(scout, /90-52/);
  assert.match(scout, /50-19/);
  assert.match(scout, /2-4/);
  const prep = doc.getElementById("prep-sheet").textContent;
  assert.match(prep, /Reply check:/);
  assert.match(prep, /Game 1 deny targets:/);
  assert.match(prep, /Tracked comfort to protect \(C9\):/);
  assert.match(prep, /Self-scout \(C9\): blue side 50-19/);
  assert.match(prep, /Series pool plan: 156 champions left/);
  // Play the six bans and two picks through the recommendation buttons;
  // the composition check must then name real picks and pair history.
  for (let i = 0; i < 8; i++) {
    const btn = doc.querySelector("#action-list button[data-action-champ]");
    assert.ok(btn, `recommendation button at step ${i + 1}`);
    btn.click();
  }
  const after = doc.getElementById("composition").textContent;
  assert.doesNotMatch(after, /no picks yet/);
  assert.match(doc.getElementById("action-list").textContent, /Reply check:/);
});

test("swapped completed draft labels series equity for its owner", async () => {
  const window = await boot();
  const doc = window.document;
  doc.getElementById("btn-swap-sides").click();
  for (let i = 0; i < 20; i++) {
    const btn = poolButtons(doc).find((b) => !b.disabled);
    assert.ok(btn, `enabled champion at step ${i + 1}`);
    btn.click();
  }
  doc.getElementById("btn-red-won").click();
  // C9 played on red side and won; equity is calculated for C9 and must
  // be labelled for C9, not for the team on blue side.
  assert.match(doc.getElementById("board-status").textContent, /C9 won/);
  assert.match(doc.getElementById("equity-box").textContent,
    /Series equity estimate for C9/);
});

test("prep sheet reply line names the intervening snake action", async () => {
  const window = await boot();
  const doc = window.document;
  doc.getElementById("btn-swap-sides").click();
  for (let i = 0; i < 7; i++) {
    const btn = poolButtons(doc).find((b) => !b.disabled);
    btn.click();
  }
  const prep = doc.getElementById("prep-sheet").textContent;
  assert.match(prep, /Reply check: Strongest legal reply after your next pick/);
  assert.match(prep, /Assumes the top ranked answer, not a prediction/);
});
