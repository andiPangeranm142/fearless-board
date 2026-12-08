// FEARLESS BOARD - browser app. Loads docs/data/*.json, renders the draft
// board, DNA, How to Win cards, macro context and the prep sheet.
import * as F from "./fearless.js";
import {
  loadData, teamName, teamTag, champName, champRole,
  dnaFor, ratesFor, cardsFor, archetypesFor, objectivesFor,
} from "./data.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const BLUE_TEAM = "47351"; // Cloud9 Kia
const LS_KEY = "fearless-board-scenarios-v1";

let data = null;
let series = null;
let undoStack = [];
let redoStack = [];
let prevWinRate = null;
let roleFilter = "all";
let poolQuery = "";

function announce(msg) {
  $("live-region").textContent = msg;
}

function pushUndo() {
  undoStack.push(F.snapshot(series));
  if (undoStack.length > 100) undoStack.shift();
  redoStack = [];
}

function renderAll() {
  renderBoard();
  renderWinRate();
  renderPool();
  renderDna();
  renderHowToWin();
  renderMacro();
  renderPrepSheet();
  renderScenarios();
}

// --- Board -----------------------------------------------------------------
function renderBoard() {
  const g = F.currentGameState(series);
  $("blue-team-name").textContent = `${teamTag(data, series.blueTeam)} (Blue)`;
  $("red-team-name").textContent = `${teamTag(data, series.redTeam)} (Red)`;
  $("blue-score").textContent = series.score.blue;
  $("red-score").textContent = series.score.red;
  $("game-label").textContent = `Game ${g.number} of ${F.MAX_GAMES[series.format]}${series.seriesWinner ? " - series decided" : ""}`;

  const step = F.currentStep(series);
  const bluePicks = g.steps.filter((s) => s.type === "pick" && s.team === "blue");
  const redPicks = g.steps.filter((s) => s.type === "pick" && s.team === "red");
  const blueBans = g.steps.filter((s) => s.type === "ban" && s.team === "blue");
  const redBans = g.steps.filter((s) => s.type === "ban" && s.team === "red");

  const pickSlots = (picks, team) => {
    let html = "";
    for (let i = 0; i < 5; i++) {
      const p = picks[i];
      const isCurrent = step && step.type === "pick" && step.team === team && picks.length === i;
      html += `<li class="slot ${p ? "filled" : ""} ${isCurrent ? "current" : ""}">`
        + `<span class="slot-no num">${i + 1}</span>`
        + `<span class="slot-kind">Pick</span>`
        + (p ? `<span class="slot-champ">${esc(champName(data, p.champion))}</span><span class="slot-role">${esc(champRole(data, p.champion))}</span>`
             : `<span class="slot-champ">${isCurrent ? "Your pick" : "Empty"}</span>`)
        + `</li>`;
    }
    return html;
  };
  $("blue-picks").innerHTML = pickSlots(bluePicks, "blue");
  $("red-picks").innerHTML = pickSlots(redPicks, "red");
  $("blue-bans").innerHTML = blueBans.map((b) => `<li>${esc(champName(data, b.champion))}</li>`).join("")
    || `<li style="text-decoration:none">No bans yet</li>`;
  $("red-bans").innerHTML = redBans.map((b) => `<li>${esc(champName(data, b.champion))}</li>`).join("")
    || `<li style="text-decoration:none">No bans yet</li>`;

  // Timeline: all 20 steps.
  let tl = "";
  F.DRAFT_STEPS.forEach((s, i) => {
    const done = g.steps[i];
    const cls = done ? "done" : (step && step.index === i ? "now" : "future");
    tl += `<li class="${cls}"><span class="t-no num">${i + 1}</span>`
      + `<span class="t-team">${s.team === "blue" ? "BLU" : "RED"}</span>`
      + `<span>${s.type}</span>`
      + (done ? `<span class="t-champ">${esc(champName(data, done.champion))}</span>` : "")
      + `</li>`;
  });
  $("timeline-list").innerHTML = tl;

  // Text alternative for the board (screen readers).
  const summary = `Game ${g.number}. Blue ${teamTag(data, series.blueTeam)} ${series.score.blue}, `
    + `Red ${teamTag(data, series.redTeam)} ${series.score.red}. `
    + `Blue picks: ${bluePicks.map((p) => champName(data, p.champion)).join(", ") || "none"}. `
    + `Red picks: ${redPicks.map((p) => champName(data, p.champion)).join(", ") || "none"}. `
    + `Blue bans: ${blueBans.map((b) => champName(data, b.champion)).join(", ") || "none"}. `
    + `Red bans: ${redBans.map((b) => champName(data, b.champion)).join(", ") || "none"}. `
    + (step ? `Next step: ${step.team} ${step.type}.` : "Draft phase complete.");
  $("board-summary").textContent = summary;

  const complete = F.gameComplete(series);
  $("btn-next-game").disabled = !complete || !g.winner || Boolean(series.seriesWinner)
    || series.games.length >= F.MAX_GAMES[series.format];
  $("btn-blue-won").disabled = !complete || Boolean(g.winner) || Boolean(series.seriesWinner);
  $("btn-red-won").disabled = !complete || Boolean(g.winner) || Boolean(series.seriesWinner);
  $("btn-undo").disabled = undoStack.length === 0;
  $("btn-redo").disabled = redoStack.length === 0;

  let status;
  if (series.seriesWinner) {
    status = `<strong>Series decided:</strong> ${teamTag(data, series[series.seriesWinner + "Team"])} wins ${series.score[series.seriesWinner]}-${series.score[series.seriesWinner === "blue" ? "red" : "blue"]}.`;
  } else if (complete) {
    status = g.winner
      ? `<strong>Game ${g.number} complete.</strong> ${teamTag(data, series[g.winner + "Team"])} won. Lock the picks to start Game ${g.number + 1}.`
      : `<strong>Game ${g.number} draft complete.</strong> Record the winner, then lock the picks.`;
  } else if (step) {
    status = `<strong>Step ${step.index + 1} of 20:</strong> ${step.team === "blue" ? "Blue" : "Red"} ${step.type}. Pool locked: ${series.locked.length} champion${series.locked.length === 1 ? "" : "s"} from earlier games.`;
  } else {
    status = "Draft not started.";
  }
  $("board-status").innerHTML = status;
}

// --- Win-rate ---------------------------------------------------------------
function renderWinRate() {
  const wr = F.winRateForSeries(data.model, series, data.teamStrength);
  const delta = prevWinRate === null ? null : wr.blue - prevWinRate;
  $("wr-blue").textContent = `Blue ${F.fmtPct(wr.blue)}`;
  $("wr-red-label").textContent = `Red ${F.fmtPct(wr.red)}`;
  $("wr-bar-fill").style.width = `${(wr.blue * 100).toFixed(1)}%`;
  const dEl = $("wr-delta");
  if (delta === null || Math.abs(delta) < 0.0005) {
    dEl.textContent = "";
    dEl.className = "delta";
  } else {
    dEl.textContent = `${delta > 0 ? "+" : ""}${(delta * 100).toFixed(1)} pts`;
    dEl.className = `delta ${delta > 0 ? "up" : "down"}`;
  }
  const v = data.model.validation || {};
  $("wr-note").textContent = wr.bluePicks + wr.redPicks === 0
    ? `No picks yet. With no picks the model estimate is ${F.fmtPct(wr.blue)} from the blue-side edge plus team strength (${teamTag(data, series.blueTeam)} vs ${teamTag(data, series.redTeam)}). The observed blue-side win rate across 1,739 completed games is ${F.fmtPct(data.baselineBlue)} (919 of 1,739).`
    : `Based on ${wr.bluePicks} blue picks and ${wr.redPicks} red picks in Game ${F.currentGameState(series).number}. `
      + `Model accuracy on held-out completed drafts: ${v.accuracy ? F.fmtPct(v.accuracy) : "not reported"} `
      + `(blue-side-only baseline ${v.baseline_accuracy_blue_only ? F.fmtPct(v.baseline_accuracy_blue_only) : "n/a"}). `
      + `Treat this as decision support, not a prediction.`;
  prevWinRate = wr.blue;

  // Calibration disclosure.
  const cal = v.calibration || [];
  const rows = cal.map((c) => `<tr><td class="num">${c.decile}</td><td class="num">${F.fmtPct(c.predicted)}</td><td class="num">${F.fmtPct(c.observed)}</td><td class="num">${c.n}</td></tr>`).join("");
  $("wr-calibration").innerHTML =
    `<p>Logistic regression over shared champion weights plus historical team strength. No patch feature. `
    + `Validation: ${esc(v.method || "out-of-sample")} (train n=${v.n_train ?? "n/a"}, test n=${v.n_test ?? "n/a"}). `
    + `Accuracy ${v.accuracy ? F.fmtPct(v.accuracy) : "n/a"}, log-loss ${v.log_loss ?? "n/a"}, `
    + `largest held-out decile calibration error +/- ${(v.interval_95 * 100).toFixed(0)} points (a calibration error summary, not a 95% prediction interval). `
    + `Accuracy and calibration were measured on completed drafts; partial-draft estimates carry no validated interval. The dataset is 100% Fearless Draft, so there is no standard-draft baseline to compare against.</p>`
    + (rows ? `<table><thead><tr><th>Decile</th><th class="num">Predicted</th><th class="num">Observed</th><th class="num">n</th></tr></thead><tbody>${rows}</tbody></table>` : "");
}

// --- Pool -------------------------------------------------------------------
function renderPool() {
  const step = F.currentStep(series);
  const used = F.usedInGame(series);
  const q = poolQuery.trim().toLowerCase();
  let shown = 0;
  let html = "";
  for (const c of data.champions) {
    const id = String(c.id);
    const role = c.role || "unknown";
    if (roleFilter !== "all" && role !== roleFilter) continue;
    if (q && !c.name.toLowerCase().includes(q) && !id.includes(q)) continue;
    shown += 1;
    const usedNow = used.has(id);
    // The engine is the authority on availability: a champion locked by
    // Fearless may still be banned in a later game, so a blanket "locked"
    // disable would forbid legal later-game bans.
    const check = F.canUse(series, id);
    const disabled = !check.ok;
    const locked = series.locked.includes(id);
    const tag = usedNow ? `<span class="locked-tag">Used this game</span>`
      : (locked && step && step.type === "pick") ? `<span class="locked-tag">Locked (Fearless)</span>` : "";
    const r = ratesFor(data, id);
    // Counts only: the rate rows are per (game, side, patch) cells, so their
    // game denominators overlap and must not be summed into one denominator.
    const meta = r.games
      ? `${role} &middot; picked ${r.pickN}x &middot; banned ${r.banN}x`
      : `${role}`;
    html += `<li><button type="button" data-champ="${esc(id)}" ${disabled ? "disabled" : ""} `
      + `aria-label="${esc(c.name)}, ${esc(role)}${disabled ? ", unavailable" : ""}">`
      + `<span class="champ-name">${esc(c.name)}</span>`
      + `<span class="champ-meta">${meta} ${tag}</span></button></li>`;
  }
  $("pool").innerHTML = html || `<li style="padding:12px">No champions match this filter.</li>`;
  const avail = data.champions.length - series.locked.length;
  $("pool-count").textContent = `Showing ${shown} of ${data.champions.length} champions. `
    + `${avail} available in the series pool; ${series.locked.length} locked by Fearless from earlier games.`;
}

function onPoolClick(ev) {
  const btn = ev.target.closest("button[data-champ]");
  if (!btn || btn.disabled) return;
  const champId = btn.getAttribute("data-champ");
  const before = F.winRateForSeries(data.model, series, data.teamStrength).blue;
  pushUndo();
  const res = F.applyAction(series, champId);
  if (!res.ok) {
    undoStack.pop();
    announce(`Cannot play ${champName(data, champId)}: ${res.reason}.`);
    return;
  }
  const after = F.winRateForSeries(data.model, series, data.teamStrength).blue;
  const d = after - before;
  announce(`${res.step.team} ${res.step.type}: ${champName(data, champId)}. Blue win rate now ${F.fmtPct(after)} (${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)} points).`);
  renderAll();
}

// --- DNA --------------------------------------------------------------------
function dnaFilter() {
  const g = $("dna-game-select").value;
  const s = $("dna-side-select").value;
  return { game: g === "all" ? null : Number(g), side: s === "all" ? null : s };
}

function renderDna() {
  const opp = series.redTeam;
  const f = dnaFilter();
  const d = dnaFor(data, opp, f);
  $("dna-intro").textContent = `Pick and ban tendencies for ${teamName(data, opp)}`
    + (f.game ? ` in Game ${f.game}` : " across all games")
    + (f.side ? ` on ${f.side} side` : " on both sides") + ".";
  $("dna-src").textContent = `Source: draft_dna.json, ${d.games || "n/a"} games in scope.`;
  const t = d.tendencies || {};
  $("dna-tendency").innerHTML = `First-pick rate <strong class="num">${t.first_pick_rate !== undefined ? F.fmtPct(t.first_pick_rate) : "n/a"}</strong> &middot; `
    + `counter-pick rate <strong class="num">${t.counter_pick_rate !== undefined ? F.fmtPct(t.counter_pick_rate) : "n/a"}</strong> (all games, not filtered).`;

  const pickRows = d.picks.slice(0, 10).map((r) => {
    const total = d.games || r.n;
    return `<tr><td class="champ-cell">${esc(champName(data, r.champion))}</td>`
      + `<td class="num">${r.n}</td><td class="num">${total ? F.fmtPct(r.n / total) : "n/a"}</td>`
      + `<td class="num">${r.n ? F.fmtPct(r.wins / r.n) : "n/a"}</td></tr>`;
  }).join("");
  $("dna-picks").querySelector("tbody").innerHTML = pickRows || `<tr><td colspan="4">No picks in this filter.</td></tr>`;

  const banRows = d.bans.slice(0, 10).map((r) => {
    const total = d.games || r.n;
    return `<tr><td class="champ-cell">${esc(champName(data, r.champion))}</td>`
      + `<td class="num">${r.n}</td><td class="num">${total ? F.fmtPct(r.n / total) : "n/a"}</td></tr>`;
  }).join("");
  $("dna-bans").querySelector("tbody").innerHTML = banRows || `<tr><td colspan="3">No bans in this filter.</td></tr>`;

  const comfort = [...(d.comfort || [])].sort((a, b) => b.n - a.n).slice(0, 10);
  $("dna-comfort").querySelector("tbody").innerHTML = comfort.map((c) =>
    `<tr><td>${esc(c.player)}</td><td>${esc(c.role || "")}</td>`
    + `<td class="champ-cell">${esc(champName(data, c.champion))}</td>`
    + `<td class="num">${c.n}</td><td class="num">${F.fmtPct(c.win_rate)}</td></tr>`).join("")
    || `<tr><td colspan="5">No comfort picks recorded.</td></tr>`;
}

// --- How to Win --------------------------------------------------------------
function renderHowToWin() {
  const opp = series.redTeam;
  const game = F.currentGameState(series).number;
  const cards = cardsFor(data, opp, game);
  const list = cards.length ? cards : cardsFor(data, opp, null).slice(0, 5);
  $("htw-list").innerHTML = list.map((c) =>
    `<li><h3>${esc(c.title)}</h3><p>${esc(c.body)}</p>`
    + `<div class="htw-stats">${F.formatCardStats(c)}</div>`
    + (F.formatEvidence(c) ? `<p class="htw-evidence">${esc(F.formatEvidence(c))}</p>` : "")
    + `</li>`).join("")
    || `<li>No How to Win cards for this opponent yet.</li>`;
}

// --- Macro -------------------------------------------------------------------
function renderMacro() {
  const opp = series.redTeam;
  const game = F.currentGameState(series).number;
  const arch = archetypesFor(data, opp);
  const colors = ["#0a1428", "#c9a227", "#7f1d1d", "#166534", "#1d4ed8", "#92400e"];
  let paths = "";
  let legend = "";
  arch.slice(0, 6).forEach((a, i) => {
    const pts = (a.waypoints || []).map((w) => `${w[1]},${1000 - w[2]}`).join(" ");
    if (!pts) return;
    const first = a.waypoints[0];
    paths += `<polyline points="${pts}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round" opacity="0.85"/>`
      + `<circle cx="${first[1]}" cy="${1000 - first[2]}" r="16" fill="${colors[i % colors.length]}"/>`;
    legend += `<div><span style="display:inline-block;width:14px;height:4px;background:${colors[i % colors.length]};vertical-align:middle"></span> <b>${esc(a.name)}</b> - ${a.games} games</div>`;
  });
  $("jungle-map").innerHTML =
    `<svg viewBox="0 0 1000 1000" role="img" aria-label="Schematic Summoner's Rift with jungle first-clear routes for ${esc(teamName(data, opp))}. Blue base bottom left, red base top right.">
      <rect x="0" y="0" width="1000" height="1000" fill="#f3ecdd"/>
      <polygon points="0,0 1000,0 1000,1000" fill="#ece2cb"/>
      <polygon points="0,1000 180,820 820,180 1000,0 1000,1000 0,1000" fill="#dbe4f5" opacity="0.55"/>
      <line x1="0" y1="1000" x2="1000" y2="0" stroke="#c9bfa4" stroke-width="6"/>
      <rect x="20" y="820" width="160" height="160" fill="#0a1428"/>
      <rect x="820" y="20" width="160" height="160" fill="#7f1d1d"/>
      <text x="100" y="915" fill="#fff" font-size="34" text-anchor="middle" font-family="Barlow Condensed, sans-serif">BLUE</text>
      <text x="900" y="115" fill="#fff" font-size="34" text-anchor="middle" font-family="Barlow Condensed, sans-serif">RED</text>
      ${paths}
    </svg>`;
  $("jungle-legend").innerHTML = legend || "No jungle archetypes for this opponent."
    + `<br>Schematic map, not to scale. Waypoints are coarse event-driven samples from the first 210 seconds of each game.`;

  const obj = objectivesFor(data, opp, game);
  if (obj) {
    // P25/P75 are the real quartiles from objectives.json; missing values
    // render as "n/a", never "NaN:NaN" or "0.0%".
    const row = (label, med, p25, p75, rate) =>
      `<tr><td>${label}</td><td class="num">${F.fmtTimeOrNA(med)}</td><td class="num">${F.fmtTimeOrNA(p25)} - ${F.fmtTimeOrNA(p75)}</td><td class="num">${rate === null || rate === undefined ? "n/a" : F.fmtPct(rate)}</td></tr>`;
    $("obj-table").querySelector("tbody").innerHTML =
      row("First drake", obj.first_drake_median_s, obj.first_drake_p25_s, obj.first_drake_p75_s, obj.drake_secure_rate)
      + row("First voidgrub", obj.first_grub_median_s, obj.first_grub_p25_s, obj.first_grub_p75_s, obj.grub_secure_rate)
      + row("First herald", obj.first_herald_median_s, obj.first_herald_p25_s, obj.first_herald_p75_s, obj.herald_secure_rate)
      + row("First baron", obj.first_baron_median_s, obj.first_baron_p25_s, obj.first_baron_p75_s, obj.baron_secure_rate);
    $("obj-note").textContent = `Based on n=${obj.games} games for ${teamName(data, opp)} in Game ${game}. Times are in-game clock, not wall clock.`;
  } else {
    $("obj-table").querySelector("tbody").innerHTML = `<tr><td colspan="4">No objective data for this opponent and game.</td></tr>`;
    $("obj-note").textContent = "";
  }
}

// --- Prep sheet ---------------------------------------------------------------
function renderPrepSheet() {
  const opp = series.redTeam;
  const game = F.currentGameState(series).number;
  const d = dnaFor(data, opp, { game: null, side: null });
  const topBans = d.bans.slice(0, 3);
  const topPicks = d.picks.slice(0, 3);
  const gameCards = cardsFor(data, opp, game);
  // How to Win cards only exist for games 2-5 (they describe the effect of
  // a Game 1 lock), so Game 1 falls back to the all-game cards, same as the
  // How to Win section above. Without this the prep sheet always read n/a.
  const cards = (gameCards.length ? gameCards : cardsFor(data, opp, null)).slice(0, 3);
  const obj = objectivesFor(data, opp, game);
  const locked = series.locked;
  $("prep-sheet").innerHTML =
    `<h3>${esc(teamTag(data, series.blueTeam))} vs ${esc(teamTag(data, series.redTeam))} - ${series.format} prep sheet</h3>`
    + `<p>Game ${game} of ${F.MAX_GAMES[series.format]}. Series score: Blue ${series.score.blue} - ${series.score.red} Red.</p>`
    + `<div class="prep-line"><b>Priority bans:</b> ${topBans.map((r) => `${esc(champName(data, r.champion))} (${r.n} games)`).join(", ") || "n/a"}</div>`
    + `<div class="prep-line"><b>Priority picks to take or deny:</b> ${topPicks.map((r) => `${esc(champName(data, r.champion))} (${r.n} games, ${F.fmtPct(r.n ? r.wins / r.n : 0)} win rate)`).join(", ") || "n/a"}</div>`
    + `<div class="prep-line"><b>How to win:</b> ${cards.map((c) => esc(c.title)).join("; ") || "n/a"}</div>`
    + `<div class="prep-line"><b>Macro note:</b> ${obj && obj.first_drake_median_s !== null && obj.first_drake_median_s !== undefined ? `${teamName(data, opp)} takes its first drake at a median of ${F.fmtTime(obj.first_drake_median_s)} (n=${obj.games}) and secures ${obj.drake_secure_rate === null || obj.drake_secure_rate === undefined ? "n/a" : F.fmtPct(obj.drake_secure_rate)} of first drakes.` : "No objective data."}</div>`
    + `<div class="prep-line"><b>Fearless pool locked (${locked.length}):</b> ${locked.map((c) => esc(champName(data, c))).join(", ") || "none yet"}</div>`
    + `<div class="prep-line"><b>Data:</b> GRID LoL, 1,741 games, patches 15.1-16.17. 44 games from 18 invalid series are quarantined and excluded.${data.fixture ? " This sheet uses fixture aggregates (sample data)." : ""}</div>`;
}

// --- Scenarios ----------------------------------------------------------------
function getScenarios() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch { return []; }
}
function setScenarios(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
}
function renderScenarios() {
  const list = getScenarios();
  $("scenario-list").innerHTML = list.length ? list.map((s, i) =>
    `<li><span class="sc-name">${esc(s.name)}</span><span>${esc(s.format)} &middot; Game ${s.currentGame} &middot; ${new Date(s.savedAt).toLocaleString()}</span>`
    + `<button class="btn small ghost" type="button" data-load="${i}">Load</button>`
    + `<button class="btn small ghost" type="button" data-del="${i}">Delete</button></li>`).join("")
    : `<li>No saved scenarios yet. Save the current draft to keep it.</li>`;
}

// --- Boot ---------------------------------------------------------------------
async function init() {
  try {
    data = await loadData("data/");
  } catch (err) {
    $("loading").outerHTML = `<div class="error-box" role="alert"><strong>Could not load the draft data.</strong><br>${esc(err.message)}<br>Check that docs/data/*.json is deployed alongside this page.</div>`;
    return;
  }

  // Masthead provenance.
  const m = data.meta;
  $("meta-summary").textContent = `GRID LoL: ${m.games_total?.toLocaleString() ?? "1,741"} games / ${m.series_total ?? 745} series, patches 15.1-16.17, 15 Jan 2025 - 13 Oct 2026. ${m.quarantine?.games ?? 44} games quarantined.`;
  $("meta-note").textContent = data.fixture
    ? "Fixture aggregates in use (small sample). Full pipeline aggregates replace them without a code change."
    : "Full pipeline aggregates loaded.";
  $("fixture-flag").classList.toggle("hidden", !data.fixture);

  // Opponent select (every team except C9).
  const oppSel = $("opponent-select");
  oppSel.innerHTML = data.teams.filter((t) => String(t.id) !== BLUE_TEAM)
    .map((t) => `<option value="${esc(t.id)}">${esc(t.name)} (${esc(t.tag)})</option>`).join("");
  oppSel.value = "47363"; // Team Liquid (GRID team id), the demo series

  series = F.createSeries({ format: "BO5", blueTeam: BLUE_TEAM, redTeam: oppSel.value });
  prevWinRate = null;

  // Events.
  oppSel.addEventListener("change", () => {
    series = F.createSeries({ format: $("format-select").value, blueTeam: BLUE_TEAM, redTeam: oppSel.value });
    undoStack = []; redoStack = []; prevWinRate = null;
    renderAll();
  });
  $("format-select").addEventListener("change", () => {
    series = F.createSeries({ format: $("format-select").value, blueTeam: BLUE_TEAM, redTeam: series.redTeam });
    undoStack = []; redoStack = []; prevWinRate = null;
    renderAll();
  });
  $("dna-game-select").addEventListener("change", renderDna);
  $("dna-side-select").addEventListener("change", renderDna);
  $("pool").addEventListener("click", onPoolClick);
  $("pool-search").addEventListener("input", (e) => { poolQuery = e.target.value; renderPool(); });
  $("role-filter").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-role]");
    if (!b) return;
    roleFilter = b.getAttribute("data-role");
    document.querySelectorAll("#role-filter button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    renderPool();
  });
  $("btn-undo").addEventListener("click", () => {
    if (!undoStack.length) return;
    redoStack.push(F.snapshot(series));
    series = F.restore(undoStack.pop());
    announce("Undid the last draft step.");
    renderAll();
  });
  $("btn-redo").addEventListener("click", () => {
    if (!redoStack.length) return;
    undoStack.push(F.snapshot(series));
    series = F.restore(redoStack.pop());
    announce("Redid the draft step.");
    renderAll();
  });
  $("btn-next-game").addEventListener("click", () => {
    pushUndo();
    const res = F.nextGame(series);
    if (!res.ok) { undoStack.pop(); announce(res.reason); return; }
    announce(`Picks locked. Game ${F.currentGameState(series).number} draft starts now.`);
    renderAll();
  });
  $("btn-blue-won").addEventListener("click", () => { pushUndo(); F.recordWinner(series, "blue"); announce("Blue won this game."); renderAll(); });
  $("btn-red-won").addEventListener("click", () => { pushUndo(); F.recordWinner(series, "red"); announce("Red won this game."); renderAll(); });
  $("btn-reset").addEventListener("click", () => {
    series = F.createSeries({ format: $("format-select").value, blueTeam: BLUE_TEAM, redTeam: series.redTeam });
    undoStack = []; redoStack = []; prevWinRate = null;
    announce("Series reset.");
    renderAll();
  });
  $("btn-save").addEventListener("click", () => {
    const def = `${teamTag(data, series.blueTeam)} vs ${teamTag(data, series.redTeam)}, Game ${F.currentGameState(series).number}`;
    const name = window.prompt("Scenario name:", def);
    if (!name) return;
    const list = getScenarios();
    list.push({ name, format: series.format, currentGame: F.currentGameState(series).number, savedAt: new Date().toISOString(), series: F.snapshot(series) });
    setScenarios(list);
    announce(`Scenario "${name}" saved.`);
    renderScenarios();
  });
  $("scenario-list").addEventListener("click", (e) => {
    const loadBtn = e.target.closest("button[data-load]");
    const delBtn = e.target.closest("button[data-del]");
    const list = getScenarios();
    if (loadBtn) {
      const item = list[Number(loadBtn.getAttribute("data-load"))];
      if (!item) return;
      series = F.restore(item.series);
      $("format-select").value = series.format;
      $("opponent-select").value = series.redTeam;
      undoStack = []; redoStack = []; prevWinRate = null;
      announce(`Loaded scenario "${item.name}".`);
      renderAll();
    } else if (delBtn) {
      list.splice(Number(delBtn.getAttribute("data-del")), 1);
      setScenarios(list);
      renderScenarios();
    }
  });
  $("btn-print").addEventListener("click", () => window.print());

  $("loading").remove();
  for (const id of ["board-section", "dna-section", "htw-section", "macro-section", "prep"]) {
    $(id).hidden = false;
  }
  renderAll();
}

init();
