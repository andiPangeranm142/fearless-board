// FEARLESS BOARD - browser app. Loads docs/data/*.json, renders the draft
// board, DNA, How to Win cards, macro context and the prep sheet.
import * as F from "./fearless.js";
import {
  nextActions, compositionCheck, teamSplits, seriesPlan,
} from "./decision.js";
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
  renderDecision();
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
  const sides = F.gameSides(series, g);
  $("blue-team-name").textContent = `${teamTag(data, sides.blue)} (Blue)`;
  $("red-team-name").textContent = `${teamTag(data, sides.red)} (Red)`;
  $("blue-score").textContent = F.teamScore(series, sides.blue);
  $("red-score").textContent = F.teamScore(series, sides.red);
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
  const summary = `Game ${g.number}. Blue ${teamTag(data, sides.blue)} ${F.teamScore(series, sides.blue)}, `
    + `Red ${teamTag(data, sides.red)} ${F.teamScore(series, sides.red)}. `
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
  // Sides freeze once this game has a winner (swapping then would
  // relabel a decided game) or the series is decided.
  $("btn-swap-sides").disabled = Boolean(g.winner) || Boolean(series.seriesWinner);
  $("btn-undo").disabled = undoStack.length === 0;
  $("btn-redo").disabled = redoStack.length === 0;

  let status;
  if (series.seriesWinner) {
    status = `<strong>Series decided:</strong> ${teamTag(data, series[series.seriesWinner + "Team"])} wins ${series.score[series.seriesWinner]}-${series.score[series.seriesWinner === "blue" ? "red" : "blue"]}.`;
  } else if (complete) {
    status = g.winner
      ? `<strong>Game ${g.number} complete.</strong> ${teamTag(data, sides[g.winner])} won. Lock the picks to start Game ${g.number + 1}.`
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
  const sides = F.gameSides(series);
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
  const totalPicks = wr.bluePicks + wr.redPicks;
  const cleanGames = data.meta.games_clean || 1695;
  const cleanBlueWins = data.meta.blue_side_wins || 892;
  // The primary accuracy is the trained model on time-held-out completed
  // drafts. The served figure is a retrospective replay with full-season
  // team strength, not a prospective claim. Partial drafts claim neither.
  const servedAcc = v.served && typeof v.served.accuracy === "number"
    ? v.served.accuracy : null;
  $("wr-note").textContent = totalPicks === 0
    ? `No picks yet. With no picks the model estimate is ${F.fmtPct(wr.blue)} from the blue-side edge plus team strength (${teamTag(data, sides.blue)} vs ${teamTag(data, sides.red)}). The observed blue-side win rate across ${cleanGames.toLocaleString()} clean games is ${F.fmtPct(data.baselineBlue)} (${cleanBlueWins} of ${cleanGames.toLocaleString()}).`
    : totalPicks < 10
      ? `Based on ${wr.bluePicks} blue picks and ${wr.redPicks} red picks in Game ${F.currentGameState(series).number}. This partial draft has no validated accuracy claim. The primary ${v.accuracy ? F.fmtPct(v.accuracy) : "reported"} figure was measured on time-held-out completed drafts only. Treat this as decision support, not a prediction.`
      : `Based on ${wr.bluePicks} blue picks and ${wr.redPicks} red picks in Game ${F.currentGameState(series).number}. `
        + `Primary time-held-out accuracy on completed drafts: ${v.accuracy ? F.fmtPct(v.accuracy) : "not reported"}`
        + ` (blue-side-only baseline ${v.baseline_accuracy_blue_only ? F.fmtPct(v.baseline_accuracy_blue_only) : "n/a"}). `
        + (servedAcc !== null ? `Retrospective served-formula replay with full-season team strength: ${F.fmtPct(servedAcc)}, not a prospective accuracy claim. ` : "")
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
    + (v.served ? `A retrospective replay of the exact served formula (full-season team strengths) on the same test games gives ${F.fmtPct(v.served.accuracy)}; future results can contribute to those strengths, so it is not a prospective accuracy claim. Mean probability shift ${(v.served.mean_abs_prob_shift_vs_trained * 100).toFixed(1)} points, ${v.served.rows_shifted_over_5pts}/${v.served.n_test} rows shifted by more than 5 points. ` : "")
    + `Accuracy and calibration were measured on completed drafts; partial-draft estimates carry no validated interval. The dataset is 100% Fearless Draft, so there is no standard-draft baseline to compare against.</p>`
    + (rows ? `<table><thead><tr><th>Decile</th><th class="num">Predicted</th><th class="num">Observed</th><th class="num">n</th></tr></thead><tbody>${rows}</tbody></table>` : "");
}


// --- Next Action + Pool Pinch ----------------------------------------------
// The reply check makes nextActions the expensive render step, and the
// prep sheet needs the same result, so both share one computation per
// series state.
let decisionCacheKey = null;
let decisionCache = null;
function getDecision() {
  const key = JSON.stringify(series);
  if (key !== decisionCacheKey) {
    decisionCache = nextActions(data, series, { limit: 5 });
    decisionCacheKey = key;
  }
  return decisionCache;
}

function componentText(components, type) {
  const labels = {
    comfortPressure: "comfort pressure", pickFrequency: "target pick rate",
    pinch: "pinch gain", presence: "global presence", denyEvidence: "deny evidence",
    model: "pick model", comfort: "actor comfort", teamHistory: "team history",
    deny: "deny value", role: "role fit", global: "global record",
    lookahead: "reply lookahead",
  };
  return Object.entries(components)
    .filter(([key]) => !(type === "ban" && key === "denyEvidence"))
    .map(([key, value]) => `${labels[key] || key} ${value >= 0 ? "+" : ""}${value.toFixed(1)}`)
    .join(" · ");
}

function renderDecision() {
  const active = document.activeElement;
  const focusWasInActions = Boolean(active && active.closest && active.closest("#action-list"));
  const result = getDecision();
  const sides = F.gameSides(series);
  const focusEquity = result.equity;
  if (!result.step) {
    const game = F.currentGameState(series);
    $("decision-intro").textContent = series.seriesWinner
      ? "Series decided. No legal next action remains."
      : game.winner
        ? `Game ${game.number} complete and winner recorded. Lock the picks to open the next game.`
        : "Draft complete. Record the winner, then lock the picks to open the next game.";
    $("action-list").innerHTML = `<li>No next action is available in this state.</li>`;
  } else {
    const actor = teamName(data, result.actorTeam);
    const target = teamName(data, result.targetTeam);
    $("decision-intro").textContent = `Game ${result.gameNumber}, step ${result.step.index + 1} of 20: ${actor} ${result.step.type}. `
      + (result.step.type === "ban"
        ? `Bans are ranked by ${target} tracked comfort, pick history, pool pinch, global presence, and the strongest legal reply. Bans do not enter the pick win-rate model, and a ban does not lock a champion for later games.`
        : `Picks are ranked by pick model shift, tracked comfort, team history, deny value, role fit, global record, and the strongest legal reply.`);
    $("action-list").innerHTML = result.actions.map((action, i) => {
      const save = action.saveOrBurn
        ? `<div class="action-components"><strong>Save or burn:</strong> ${esc(action.saveOrBurn.verdict)}. `
          + `Tracked comfort ${action.saveOrBurn.trackedGames} games; reserve value ${action.saveOrBurn.reserveValue.toFixed(1)} points; `
          + `chance the series reaches a later game ${action.saveOrBurn.reachLater === null ? "n/a" : F.fmtPct(action.saveOrBurn.reachLater)}. `
          + `Picking now locks this champion for both teams after the game.</div>`
        : "";
      const pair = action.pairEvidence
        ? `<div class="action-components"><strong>Pair history (not scored):</strong> `
          + [
            action.pairEvidence.synergy
              ? `with ${esc(action.pairEvidence.synergy.withName)}: ${action.pairEvidence.synergy.wins}-${action.pairEvidence.synergy.losses} in ${action.pairEvidence.synergy.n} games together`
              : null,
            action.pairEvidence.counter
              ? `against ${esc(action.pairEvidence.counter.versusName)}: acting team won ${action.pairEvidence.counter.wins} of ${action.pairEvidence.counter.n}`
              : null,
          ].filter(Boolean).join("; ")
          + `. Descriptive association across patches and teams.</div>`
        : "";
      return `<li>
        <div class="action-top">
          <span class="action-rank">#${i + 1}</span>
          <span class="action-name">${esc(action.name)}</span>
          <span>${esc(action.role)} · ${esc(action.type)}</span>
          <span class="action-score num">${action.score.toFixed(1)} ranking points · not %</span>
        </div>
        <ul class="action-reasons">${action.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
        <div class="action-components">Score parts: ${esc(componentText(action.components, action.type))}.</div>
        ${pair}
        ${save}
        <button class="btn small gold action-apply" type="button" data-action-champ="${esc(action.champion)}" aria-label="Use recommended ${esc(action.type)} ${esc(action.name)}">Use this ${esc(action.type)}</button>
      </li>`;
    }).join("") || `<li>No legal action is available.</li>`;
  }
  if (focusEquity) {
    // With no step left, the equity belongs to the series blue team,
    // which may be playing on red side in this game after a swap.
    const actorName = result.step ? teamTag(data, result.actorTeam) : teamTag(data, series.blueTeam);
    $("equity-box").innerHTML = `<span>Series equity estimate for ${esc(actorName)} </span>`
      + `<strong class="num">${F.fmtPct(focusEquity.probability)}</strong>`
      + `<span> Current game ${F.fmtPct(focusEquity.currentGame)} · later games ${F.fmtPct(focusEquity.futureGame)} each. Later games use the no-pick model with current sides. Series-level accuracy and interval are not validated; completed-draft accuracy does not validate this series estimate.</span>`;
  } else {
    $("equity-box").textContent = "Series equity unavailable for this state.";
  }
  $("decision-note").textContent = "Read every score as ranking points, never as a percent or probability. Scores were not fitted to held-out draft outcomes. The reply check prices in the top ranked legal answer. Flex roles, lane matchups, patch form, and player availability are not measured.";
  const pinch = result.pinch || [];
  $("pinch-heading").textContent = `Tracked comfort pool pinch: ${teamName(data, result.targetTeam)}`;
  $("pinch-table").querySelector("tbody").innerHTML = pinch.map((player) => {
    const left = player.remaining.map((r) => `${esc(r.name)} (${r.wins}/${r.n})`).join(", ") || "none";
    const gone = player.unavailable.map((r) => `${esc(r.name)} (${r.wins}/${r.n}, ${esc(r.status)})`).join(", ") || "none";
    return `<tr><td><strong>${esc(player.player)}</strong><br>${esc(player.role)}</td>`
      + `<td><span class="severity ${esc(player.severity)}">${esc(player.severity)} ${player.severityScore.toFixed(1)}</span><br>`
      + `<span class="num">${player.unavailableGames}/${player.trackedGames}</span> tracked comfort games unavailable</td>`
      + `<td>${left}</td><td>${gone}</td>`
      + `<td>${player.bestTarget ? `${esc(player.bestTarget.name)} (${player.bestTarget.wins}/${player.bestTarget.n})` : "none"}</td></tr>`;
  }).join("") || `<tr><td colspan="5">No tracked comfort rows for this opponent.</td></tr>`;
  renderComposition();
  if (focusWasInActions) {
    const next = $("action-list").querySelector("button[data-action-champ]")
      || [$("btn-blue-won"), $("btn-next-game"), $("btn-reset")].find((b) => b && !b.disabled);
    if (next) next.focus();
  }
}

// --- Composition check --------------------------------------------------------
// Role coverage plus pair history among the picks already made. Pair
// records are descriptive and unscored: adding pair terms to the model
// did not improve held-out log-loss, so they carry no ranking points.
function renderComposition() {
  const el = $("composition");
  if (!el) return;
  const check = compositionCheck(data, series);
  const sideLine = (side) => {
    const c = check.coverage[side];
    const picks = c.picks.map((p) => `${esc(p.name)} (${esc(p.role)})`).join(", ") || "no picks yet";
    const open = c.open.length ? ` Open roles: ${c.open.join(", ")}.` : " All five roles covered.";
    const dup = c.duplicated.length
      ? ` Duplicated role: ${c.duplicated.join(", ")} (flex value is not measured).` : "";
    return `<div class="comp-line"><strong>${esc(teamTag(data, c.team))} (${side}):</strong> ${picks}.${open}${dup}</div>`;
  };
  const pairLines = check.pairs.map((p) =>
    `<li>${esc(teamTag(data, p.team))}: ${esc(p.aName)} + ${esc(p.bName)} went ${p.wins}-${p.losses} in ${p.n} games together (${F.fmtPct(p.rate)}).</li>`).join("");
  const counterLines = check.counters.map((p) =>
    `<li>${esc(p.aName)} vs ${esc(p.bName)}: ${esc(p.aName)} team won ${p.aWins} of ${p.n} meetings (${F.fmtPct(p.rate)}), both side orientations pooled.</li>`).join("");
  el.innerHTML = sideLine("blue") + sideLine("red")
    + (pairLines ? `<div class="comp-line"><strong>Strongest pair history on the board</strong> (at least ${check.minN} games together):</div><ul class="comp-list">${pairLines}</ul>` : "")
    + (counterLines ? `<div class="comp-line"><strong>Strongest cross-team pair history</strong> (at least ${check.minN} games):</div><ul class="comp-list">${counterLines}</ul>` : "")
    + (!pairLines && !counterLines
      ? `<div class="comp-line">No pair on the board has ${check.minN} or more shared games in the dataset yet.</div>` : "")
    + `<p class="decision-note">Pair history is a descriptive association across patches, teams, and players. It carries no ranking points: adding pair terms to the win-rate model did not improve held-out log-loss.</p>`;
}

// --- Self-scout ---------------------------------------------------------------
// Cloud9 record by game number and side next to the opponent record, from
// the same draft DNA pick rows. Small late-game samples are shown with
// their counts, never as a bare rate.
function splitCell(split) {
  if (!split || !split.games) return "n/a";
  if (!split.exact) return "n/a (incomplete split data)";
  return `${split.wins}-${split.games - split.wins} (${F.fmtPct(split.rate)})`;
}

function renderSelfScout() {
  const el = $("self-scout");
  if (!el) return;
  const own = teamSplits(data, series.blueTeam);
  const foe = teamSplits(data, series.redTeam);
  const ownName = teamName(data, series.blueTeam);
  const foeName = teamName(data, series.redTeam);
  const row = (label, a, b) => `<tr><td>${label}</td><td class="num">${splitCell(a)}</td><td class="num">${splitCell(b)}</td></tr>`;
  const plan = seriesPlan(data, series);
  const ownPinchLine = plan.ownPinch.length
    ? plan.ownPinch.map((p) => `${esc(p.player)} ${esc(p.severity)} (${p.unavailableGames}/${p.trackedGames} tracked comfort games unavailable)`).join("; ")
    : "no tracked comfort rows";
  el.innerHTML =
    `<div class="ledger-wrap"><table class="ledger">
      <caption class="sr-only">Record by game number and side for ${esc(ownName)} and ${esc(foeName)}</caption>
      <thead><tr><th scope="col">Split</th><th scope="col" class="num">${esc(teamTag(data, series.blueTeam))}</th><th scope="col" class="num">${esc(teamTag(data, series.redTeam))}</th></tr></thead>
      <tbody>
        ${row("All games", own.total, foe.total)}
        ${row("Blue side", own.bySide.blue, foe.bySide.blue)}
        ${row("Red side", own.bySide.red, foe.bySide.red)}
        ${[1, 2, 3, 4, 5].map((g) => row(`Game ${g}`, own.byGame[g], foe.byGame[g])).join("")}
      </tbody>
    </table></div>`
    + `<p class="decision-note">${esc(ownName)} tracked comfort pinch right now: ${ownPinchLine}. `
    + `Side and game splits are associations over the full dataset, not side-choice effects: opponent, patch, and series state differ across slices, and Game 4 and Game 5 samples are small.</p>`;
}

// --- Pool -------------------------------------------------------------------
function poolStepText() {
  const step = F.currentStep(series);
  if (series.seriesWinner) return "Series decided.";
  if (!step) return "Draft complete. Record the winner, then lock the picks.";
  const team = step.team === "blue" ? "Blue" : "Red";
  return `Step ${step.index + 1} of 20: ${team} ${step.type}. ${series.locked.length} locked.`;
}

function renderPool() {
  const step = F.currentStep(series);
  const used = F.usedInGame(series);
  const q = poolQuery.trim().toLowerCase();
  // Keyboard focus must survive the pool re-render (Junie frontend
  // review #6): remember which champion had focus, and restore it to
  // the same champion if it is still playable, else to the next
  // available champion in the pool.
  const active = document.activeElement;
  const focusWasInPool = active && active.closest
    && active.closest("#pool") && active.dataset
    && active.dataset.champ;
  const focusedChamp = focusWasInPool ? active.dataset.champ : null;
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
    // Fearless is out of the series pool for bans and picks alike.
    const check = F.canUse(series, id);
    const disabled = !check.ok;
    const locked = series.locked.includes(id);
    const tag = usedNow ? `<span class="locked-tag">Used this game</span>`
      : locked ? `<span class="locked-tag">Locked (Fearless)</span>` : "";
    const r = ratesFor(data, id);
    // Counts only: the rate rows are per (game, side, patch) cells, so their
    // game denominators overlap and must not be summed into one denominator.
    const meta = r.games
      ? `${role} &middot; picked ${r.pickN}x &middot; banned ${r.banN}x`
      : `${role}`;
    // Accessible name carries the visible counts plus the specific lock
    // reason when unavailable (Junie frontend review #14), never a
    // generic "unavailable".
    const label = `${c.name}, ${role}, picked ${r.pickN} times, banned ${r.banN} times`
      + (disabled ? `, unavailable: ${check.reason}` : ", available");
    html += `<li><button type="button" data-champ="${esc(id)}" ${disabled ? "disabled" : ""} `
      + `aria-label="${esc(label)}">`
      + `<span class="champ-name">${esc(c.name)}</span>`
      + `<span class="champ-meta">${meta} ${tag}</span></button></li>`;
  }
  $("pool").innerHTML = html || `<li style="padding:12px">No champions match this filter.</li>`;
  const avail = data.champions.length - series.locked.length;
  $("pool-count").textContent = `Showing ${shown} of ${data.champions.length} champions. `
    + `${avail} available in the series pool; ${series.locked.length} locked by Fearless from earlier games.`;
  $("pool-step").textContent = poolStepText();
  if (shown === 0) {
    announce("No champions match this filter.");
  }
  if (focusedChamp) {
    const buttons = [...document.querySelectorAll("#pool button")];
    const target = buttons.find((b) => b.dataset.champ === focusedChamp && !b.disabled)
      || buttons.find((b) => !b.disabled);
    if (target) {
      target.focus();
    } else {
      // Draft complete: no pool button is playable. Move focus to a
      // stable control (record the winner) instead of dropping it.
      const stable = [$("btn-blue-won"), $("btn-red-won"),
        $("btn-next-game"), $("btn-reset")].find((b) => b && !b.disabled);
      if (stable) stable.focus();
    }
  }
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
  $("dna-src").textContent = `Source: draft_dna.json, ${d.games || "n/a"} games in scope (${d.banGames ?? d.games ?? "n/a"} with complete ban data).`;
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
    // Ban rates divide by games with complete ban data (Junie pipeline
    // review #12), never by all games in scope.
    const total = d.banGames || d.games || r.n;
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
  renderSelfScout();
}

// --- How to Win --------------------------------------------------------------
function renderHowToWin() {
  const opp = series.redTeam;
  const game = F.currentGameState(series).number;
  const cards = cardsFor(data, opp, game);
  const isFallback = cards.length === 0;
  const list = isFallback ? cardsFor(data, opp, null).slice(0, 5) : cards;
  $("htw-list").innerHTML = list.map((c) =>
    `<li><h3>${esc(F.cardTitle(c))}</h3>`
    // Fallback cards come from other games: say so on the card itself
    // (Junie frontend review #9), never silently mix games.
    + (isFallback ? `<p class="htw-fallback">Fallback evidence from Game ${c.game}: no Game ${game} card exists for this opponent.</p>` : "")
    + `<p>${esc(c.body)}</p>`
    + `<div class="htw-stats">${F.formatCardStats(c)}</div>`
    + (F.formatEvidence(c) ? `<p class="htw-evidence">${esc(F.formatEvidence(c))}</p>` : "")
    + `</li>`).join("")
    || `<li>No How to Win cards for this opponent yet.</li>`;
}

// Text equivalent for a jungle route (Junie frontend review #15):
// routes must not be distinguished by color alone. Waypoints are on a
// 0-1000 grid where high y is the top side of the map and low y the bot
// side; the description names the start quadrant, a mid-route point and
// the end quadrant, with times.
function routeRegion(x, y) {
  const side = y >= 667 ? "top side" : y <= 333 ? "bot side" : "middle";
  const half = x <= 333 ? "blue half" : x >= 667 ? "red half" : "centre";
  return `${side}, ${half}`;
}
function routeDescription(a) {
  const wps = a.waypoints || [];
  if (!wps.length) return "No waypoints recorded.";
  const first = wps[0];
  const last = wps[wps.length - 1];
  const mid = wps.reduce((best, w) => Math.abs(w[0] - 90) < Math.abs(best[0] - 90) ? w : best, wps[0]);
  return `Path: starts ${routeRegion(first[1], first[2])} at ${first[0]}s, `
    + `passes ${routeRegion(mid[1], mid[2])} around ${mid[0]}s, `
    + `ends ${routeRegion(last[1], last[2])} at ${last[0]}s.`;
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
    legend += `<div><span style="display:inline-block;width:14px;height:4px;background:${colors[i % colors.length]};vertical-align:middle"></span> <b>${esc(a.name)}</b> - ${a.games} games. ${esc(routeDescription(a))}</div>`;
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
  const sides = F.gameSides(series);
  const d = dnaFor(data, opp, { game: null, side: null });
  const topBans = d.bans.slice(0, 3);
  const topPicks = d.picks.slice(0, 3);
  const gameCards = cardsFor(data, opp, game);
  // How to Win cards only exist for games 2-5 (they describe the effect of
  // a Game 1 lock), so Game 1 falls back to the all-game cards, same as the
  // How to Win section above. Without this the prep sheet always read n/a.
  // Fallback cards carry their real game number (Junie frontend #9).
  const cards = (gameCards.length ? gameCards : cardsFor(data, opp, null)).slice(0, 3);
  const cardTitles = cards.map((c) => gameCards.length ? esc(F.cardTitle(c)) : `${esc(F.cardTitle(c))} (Game ${c.game})`);
  const obj = objectivesFor(data, opp, game);
  const locked = series.locked;
  const decision = getDecision();
  const topAction = decision.actions[0];
  const topPinch = decision.pinch?.[0];
  const plan = seriesPlan(data, series);
  const ownSplits = teamSplits(data, series.blueTeam);
  const replyLine = topAction?.reply
    ? `Strongest legal reply`
      + (topAction.reply.intervening.length
        ? ` after your next ${topAction.reply.intervening.map((a) => `${a.type} ${esc(a.name)}`).join(", ")}`
        : "")
      + `: ${topAction.reply.type} ${esc(topAction.reply.name)} (${topAction.reply.score.toFixed(1)} ranking points)`
      + (topAction.reply.netModelDelta !== null && topAction.type === "pick" && topAction.reply.type === "pick"
        ? `; net pick model shift after that reply ${topAction.reply.netModelDelta >= 0 ? "+" : ""}${(topAction.reply.netModelDelta * 100).toFixed(1)} points.`
        : ".")
      + " Assumes the top ranked answer, not a prediction."
    : "No opponent reply follows in this draft state.";
  const denyLine = plan.denyTargets.length
    ? plan.denyTargets.map((t) => {
      const ev = t.evidence || {};
      return `${esc(t.champion)} (${esc(t.status)}; Game ${t.game} association: opponent won ${ev.wins_denied}/${ev.n_denied} when locked in Game 1, ${ev.wins_available}/${ev.n_available} when open)`;
    }).join("; ")
    : "no negative deny association on record for this opponent";
  const reserveLine = plan.reserve.length
    ? plan.reserve.map((r) => `${esc(r.player)} ${esc(r.champion)} (${r.wins}/${r.n})`).join(", ")
    : "no tracked comfort remaining";
  $("prep-sheet").innerHTML =
    `<h3>${esc(teamTag(data, sides.blue))} vs ${esc(teamTag(data, sides.red))} - ${series.format} prep sheet</h3>`
    + `<p>Game ${game} of ${F.MAX_GAMES[series.format]}. Series score: Blue ${F.teamScore(series, sides.blue)} - ${F.teamScore(series, sides.red)} Red.</p>`
    + `<div class="prep-line"><b>Most banned against ${esc(teamName(data, opp))} in tracked history (not the current recommendation; see Next action):</b> ${topBans.map((r) => `${esc(champName(data, r.champion))} (${r.n} games)`).join(", ") || "n/a"}</div>`
    + `<div class="prep-line"><b>Priority picks to take or deny:</b> ${topPicks.map((r) => `${esc(champName(data, r.champion))} (${r.n} games, ${F.fmtPct(r.n ? r.wins / r.n : 0)} win rate)`).join(", ") || "n/a"}</div>`
    + `<div class="prep-line"><b>How to win:</b> ${cardTitles.join("; ") || "n/a"}. Deny here means pick-locking in Game 1; a ban does not lock a champion, so a ban recommendation can still name a champion this line says not to pick-lock.</div>`
    + `<div class="prep-line"><b>Next action:</b> ${topAction ? `${esc(teamName(data, decision.actorTeam))} on ${esc(decision.step.team)} side: ${esc(topAction.type)} ${esc(topAction.name)} (${topAction.score.toFixed(1)} ranking points, not a percent). ${esc(topAction.reasons[0] || "")}` : "none in this state"}</div>`
    + `<div class="prep-line"><b>Pool pinch (${esc(teamName(data, decision.targetTeam))}):</b> ${topPinch ? `${esc(topPinch.player)} is ${esc(topPinch.severity)} at ${topPinch.severityScore.toFixed(1)} points, with ${topPinch.unavailableGames} of ${topPinch.trackedGames} tracked comfort games unavailable. Best tracked target: ${topPinch.bestTarget ? esc(topPinch.bestTarget.name) : "none"}.` : "no tracked comfort rows"}</div>`
    + `<div class="prep-line"><b>Reply check:</b> ${replyLine}</div>`
    + `<div class="prep-line"><b>${game === 1 ? "Game 1 deny targets" : "Game 1 deny record (historical)"}:</b> ${denyLine}. Association, not a causal effect; a ban does not lock a champion, only a Game 1 pick does.</div>`
    + `<div class="prep-line"><b>Tracked comfort to protect (${esc(teamTag(data, series.blueTeam))}):</b> ${reserveLine}.</div>`
    + `<div class="prep-line"><b>Self-scout (${esc(teamTag(data, series.blueTeam))}):</b> blue side ${splitCell(ownSplits.bySide.blue)}, red side ${splitCell(ownSplits.bySide.red)}; Game 4 ${splitCell(ownSplits.byGame[4])}, Game 5 ${splitCell(ownSplits.byGame[5])}. Associations with small late-game samples.</div>`
    + `<div class="prep-line"><b>Series pool plan:</b> ${plan.poolLeft} champions left in the series pool. ${plan.seriesDecided ? "The series is decided, so no final game remains." : `Each finished game locks 10 more, so the final possible game would start with ${plan.poolAtFinalGame}.`}</div>`
    + `<div class="prep-line"><b>Macro note:</b> ${obj && obj.first_drake_median_s !== null && obj.first_drake_median_s !== undefined ? `${teamName(data, opp)} takes its first drake at a median of ${F.fmtTime(obj.first_drake_median_s)} (n=${obj.games}) and secures ${obj.drake_secure_rate === null || obj.drake_secure_rate === undefined ? "n/a" : F.fmtPct(obj.drake_secure_rate)} of first drakes.` : "No objective data."}</div>`
    + `<div class="prep-line"><b>Fearless pool locked (${locked.length}):</b> ${locked.map((c) => esc(champName(data, c))).join(", ") || "none yet"}</div>`
    + `<div class="prep-line"><b>Data:</b> GRID LoL, 1,741 games, patches 15.1-16.17. 44 games from 18 invalid series were set aside and excluded because their records were not valid.${data.fixture ? " This sheet uses fixture aggregates (sample data)." : ""}</div>`;
}

// --- Scenarios ----------------------------------------------------------------
function getScenarios() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch { return []; }
}
function setScenarios(list) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    announce(`Could not save scenarios: ${err.message}. Your current draft was kept.`);
    return false;
  }
}
function renderScenarios() {
  const list = getScenarios();
  $("scenario-list").innerHTML = list.length ? list.map((s, i) =>
    `<li><span class="sc-name">${esc(s.name)}</span><span>${esc(s.format)} &middot; Game ${s.currentGame} &middot; ${new Date(s.savedAt).toLocaleString()}</span>`
    // Action labels carry the scenario name (Junie frontend review
    // #20): repeated bare "Load" / "Delete" buttons are ambiguous.
    + `<button class="btn small ghost" type="button" data-load="${i}" aria-label="Load scenario ${esc(s.name)}">Load</button>`
    + `<button class="btn small ghost" type="button" data-del="${i}" aria-label="Delete scenario ${esc(s.name)}">Delete</button></li>`).join("")
    : `<li>No saved scenarios yet. Save the current draft to keep it.</li>`;
}

// A draft counts as unsaved work once any step was played, a game was
// locked, or a score was recorded. Changing opponent, format, reset or
// loading a scenario discards it, so confirm first (Junie frontend
// review #12). In environments without window.confirm (tests), proceed.
function hasUnsavedDraft() {
  return series.games.some((g) => g.steps.length > 0)
    || series.locked.length > 0
    || series.score.blue > 0 || series.score.red > 0
    || F.sidesDiffer(series);
}
function confirmDiscard() {
  if (!hasUnsavedDraft()) return true;
  if (typeof window.confirm !== "function") return true;
  return window.confirm("This will discard your current unsaved draft. Continue?");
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
  $("meta-summary").textContent = `GRID LoL: ${m.games_total?.toLocaleString() ?? "1,741"} games / ${m.series_total ?? 745} series, patches 15.1-16.17, 15 Jan 2025 - 13 Oct 2026. ${m.quarantine?.games ?? 44} games set aside as invalid.`;
  $("meta-note").textContent = data.fixture
    ? "Fixture aggregates in use (small sample). Full pipeline aggregates replace them without a code change."
    : "";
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
    if (!confirmDiscard()) { oppSel.value = series.redTeam; return; }
    series = F.createSeries({ format: $("format-select").value, blueTeam: BLUE_TEAM, redTeam: oppSel.value });
    undoStack = []; redoStack = []; prevWinRate = null;
    renderAll();
  });
  $("format-select").addEventListener("change", () => {
    if (!confirmDiscard()) { $("format-select").value = series.format; return; }
    series = F.createSeries({ format: $("format-select").value, blueTeam: BLUE_TEAM, redTeam: series.redTeam });
    undoStack = []; redoStack = []; prevWinRate = null;
    renderAll();
  });
  $("dna-game-select").addEventListener("change", renderDna);
  $("dna-side-select").addEventListener("change", renderDna);
  $("pool").addEventListener("click", onPoolClick);
  $("action-list").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action-champ]");
    if (!btn) return;
    onPoolClick({ target: { closest: () => ({ disabled: false, getAttribute: () => btn.getAttribute("data-action-champ") }) } });
  });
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
  $("btn-swap-sides").addEventListener("click", () => {
    pushUndo();
    const res = F.swapGameSides(series);
    if (!res.ok) { undoStack.pop(); announce(res.reason); return; }
    const sides = F.gameSides(series);
    announce(`Sides swapped for Game ${F.currentGameState(series).number}: ${teamTag(data, sides.blue)} on blue, ${teamTag(data, sides.red)} on red.`);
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
    if (!confirmDiscard()) return;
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
      if (!confirmDiscard()) return;
      // Validate before assignment: an invalid scenario must not
      // replace a valid current draft (Junie frontend review #13).
      let restored;
      try {
        restored = F.restore(item.series);
      } catch (err) {
        announce(`Could not load scenario "${item.name}": ${err.message}. Your current draft was kept.`);
        return;
      }
      series = restored;
      $("format-select").value = series.format;
      $("opponent-select").value = series.redTeam;
      undoStack = []; redoStack = []; prevWinRate = null;
      announce(`Loaded scenario "${item.name}".`);
      renderAll();
    } else if (delBtn) {
      const idx = Number(delBtn.getAttribute("data-del"));
      const removed = list[idx];
      list.splice(idx, 1);
      if (!setScenarios(list)) return;
      announce(`Deleted scenario "${removed ? removed.name : ""}".`);
      renderScenarios();
      // Move focus to a surviving control, never leave it on a removed
      // button (Junie frontend review #20).
      const next = document.querySelector("#scenario-list button[data-load]")
        || $("btn-save");
      if (next) next.focus();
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
