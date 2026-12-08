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

test("a locked champion can be banned in the next game but not picked", async () => {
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

  // Game 2 step 1 is a ban: the locked champion must be available.
  const banBtn = doc.querySelector(`#pool button[data-champ="${firstPick}"]`);
  assert.ok(banBtn, "locked champion is in the pool");
  assert.equal(banBtn.disabled, false, "locked champion can be banned in game 2");
  assert.ok(!banBtn.textContent.includes("Locked (Fearless)"),
    "no Locked tag on a ban step");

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
