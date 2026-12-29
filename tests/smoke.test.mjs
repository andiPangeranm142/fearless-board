// FEARLESS BOARD — jsdom smoke test.
// Parses docs/index.html, checks the page skeleton, verifies zero external
// requests (fonts/data are local) and that every referenced local asset exists.
// Run: node --test tests/smoke.test.mjs  (from the repo root)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DOCS = join(ROOT, "docs");

const html = readFileSync(join(DOCS, "index.html"), "utf8");
const css = readFileSync(join(DOCS, "css", "main.css"), "utf8");
const appJs = readFileSync(join(DOCS, "js", "app.js"), "utf8");
const dataJs = readFileSync(join(DOCS, "js", "data.js"), "utf8");
const engineJs = readFileSync(join(DOCS, "js", "fearless.js"), "utf8");

test("page skeleton: board, timeline, pool, DNA, How to Win, macro, prep sheet", () => {
  const dom = new JSDOM(html);
  const doc = dom.window.document;
  for (const id of [
    "start-here", "board-section", "board", "blue-picks", "red-picks", "blue-bans", "red-bans",
    "timeline-list", "game-label", "pool", "pool-search", "role-filter",
    "pool-step", "pool-count", "pool-note",
    "dna-section", "dna-picks", "dna-bans", "dna-comfort",
    "htw-section", "htw-list", "macro-section", "jungle-map", "obj-table",
    "prep", "prep-sheet", "btn-print", "live-region", "board-summary",
    "btn-undo", "btn-redo", "btn-next-game", "btn-blue-won", "btn-red-won",
    "btn-save", "btn-reset", "btn-swap-sides", "wr-blue", "wr-delta", "wr-bar-fill", "wr-calibration",
    "opponent-select", "format-select", "dna-game-select", "dna-side-select",
    "scenario-list", "fixture-flag", "meta-summary",
  ]) {
    assert.ok(doc.getElementById(id), `missing element #${id}`);
  }
  assert.equal(doc.documentElement.lang, "en");
  assert.ok(doc.querySelector('meta[name="viewport"]'), "missing viewport meta");
  assert.ok(doc.querySelector('script[type="module"][src="js/app.js"]'), "app.js not wired");
});

test("ranking score is labelled not percent and prep print is A4", () => {
  assert.match(appJs, /ranking points · not %/);
  assert.match(appJs, /never as a percent or probability/);
  assert.match(html, /Ranking points are not percent/);
  assert.match(html, /three-line menu/);
  assert.match(css, /@page \{ size: A4 portrait; margin: 12mm; \}/);
});

test("no em dash anywhere in the UI text", () => {
  for (const [name, src] of [["index.html", html], ["app.js", appJs], ["main.css", css]]) {
    assert.ok(!src.includes("\u2014"), `${name} contains an em dash`);
  }
});

test("zero external requests: no http(s) URLs in HTML, CSS or JS", () => {
  const external = /(?:src|href)\s*=\s*["']https?:|url\(\s*["']?https?:|fetch\(\s*["']https?:|from\s+["']https?:/i;
  for (const [name, src] of [["index.html", html], ["main.css", css], ["app.js", appJs], ["data.js", dataJs], ["fearless.js", engineJs]]) {
    assert.ok(!external.test(src), `${name} references an external URL`);
  }
  // Fonts are self-hosted woff2 files under docs/fonts/.
  const fontRefs = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(fontRefs.length >= 7, `expected 7 font files, found ${fontRefs.length}`);
  for (const ref of fontRefs) {
    assert.ok(ref.startsWith("../fonts/"), `font ref not local: ${ref}`);
    assert.ok(existsSync(join(DOCS, "css", ref)), `missing font file: ${ref}`);
  }
});

test("all 10 aggregate files exist and parse, and carry the contract keys", async () => {
  const files = [
    "meta.json", "draft_dna.json", "pickban_rates.json", "fearless_pool.json",
    "model.json", "model_rows.json", "jungle_routes.json", "objectives.json",
    "how_to_win.json", "series_index.json",
  ];
  for (const f of files) {
    const p = join(DOCS, "data", f);
    assert.ok(existsSync(p), `missing docs/data/${f}`);
    const d = JSON.parse(readFileSync(p, "utf8"));
    assert.ok(d, `${f} parsed`);
  }
  const meta = JSON.parse(readFileSync(join(DOCS, "data", "meta.json"), "utf8"));
  assert.ok(Array.isArray(meta.teams) && meta.teams.length > 0, "meta.teams");
  assert.ok(Array.isArray(meta.champions) && meta.champions.length > 0, "meta.champions");
  assert.ok(Array.isArray(meta.quarantine.series) && meta.quarantine.series.length === 18, "quarantine has 18 series");
  const model = JSON.parse(readFileSync(join(DOCS, "data", "model.json"), "utf8"));
  assert.ok(model.validation && typeof model.validation.accuracy === "number", "model.validation.accuracy");
  assert.ok(Array.isArray(model.validation.calibration) && model.validation.calibration.length === 10, "calibration deciles");
  const dna = JSON.parse(readFileSync(join(DOCS, "data", "draft_dna.json"), "utf8"));
  assert.ok(dna.teams && dna.teams["47351"], "draft_dna has C9 Kia");
  const htw = JSON.parse(readFileSync(join(DOCS, "data", "how_to_win.json"), "utf8"));
  assert.ok(Array.isArray(htw.cards) && htw.cards.length > 0, "how_to_win cards");
  for (const c of htw.cards) {
    assert.ok(typeof c.n === "number" && c.n > 0, "card has n");
    assert.ok(typeof c.rate === "number", "card has rate");
  }
});

test("no raw data files are committed (only aggregates in docs/data)", async () => {
  const { readdirSync } = await import("node:fs");
  const names = readdirSync(join(DOCS, "data"));
  for (const n of names) {
    assert.ok(!/\.zst$|\.jsonl$|\.parquet$/.test(n), `raw data file present: ${n}`);
  }
  assert.ok(names.filter((n) => n.endsWith(".json")).length === 10, "exactly 10 aggregate JSON files");
});

test("default demo opponent id exists in meta.json teams (regression: fixture id 1234)", () => {
  const m = appJs.match(/oppSel\.value\s*=\s*"([^"]+)"/);
  assert.ok(m, "default opponent assignment found in app.js");
  const oppId = m[1];
  const meta = JSON.parse(readFileSync(join(DOCS, "data", "meta.json"), "utf8"));
  const ids = new Set(meta.teams.map((t) => String(t.id)));
  assert.ok(ids.has(oppId), `default opponent ${oppId} is not a team in meta.json`);
  assert.notEqual(oppId, "47351", "default opponent must not be C9 itself");
  const dna = JSON.parse(readFileSync(join(DOCS, "data", "draft_dna.json"), "utf8"));
  assert.ok(dna.teams && dna.teams[oppId], `draft_dna has no entry for default opponent ${oppId}`);
});

test("model champion_contrib keys are champion ids from meta.json (regression: name keys)", () => {
  const meta = JSON.parse(readFileSync(join(DOCS, "data", "meta.json"), "utf8"));
  const model = JSON.parse(readFileSync(join(DOCS, "data", "model.json"), "utf8"));
  const ids = new Set(meta.champions.map((c) => String(c.id)));
  const keys = Object.keys(model.champion_contrib || {});
  assert.equal(keys.length, meta.champions.length, "contrib covers every champion");
  for (const k of keys) {
    assert.ok(ids.has(k), `champion_contrib key ${k} is not a champion id in meta.json`);
  }
});
