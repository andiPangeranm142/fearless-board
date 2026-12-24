# Reply and composition review

Reviewed the working tree against `main` (`d175eb3`), including the untracked `pipeline/pair_validation.py` and `tests/test_pair_validation.py`. The findings below are ranked by impact. Commands run from the repository root and do not write files. Timing output varies by machine.

## Findings

### Medium: The displayed five can omit a higher-scoring reply-checked action

`docs/js/decision.js:647-660,722-726` reply-checks only the first 12 base-ranked candidates and appends the remaining candidates after that beam. A candidate outside the beam can score above a displayed action after its own reply check. The UI says picks and bans are ranked by the reply, but does not disclose that this is a 12-candidate approximation. The beam itself is documented in `METHODOLOGY.md:214-224`.

Probe, with shipped data and a legal draft:

```sh
node --input-type=module -e '
import fs from "node:fs"; import * as F from "./docs/js/fearless.js";
import {nextActions} from "./docs/js/decision.js";
const load=n=>JSON.parse(fs.readFileSync(`docs/data/${n}.json`));
const m=load("meta"), rows=load("model_rows"), teams=m.teams;
const blue=teams.find(t=>/cloud9/i.test(t.name)), red=teams.find(t=>t.name==="Gen.G Esports");
const d={champions:m.champions,model:load("model"),modelRows:rows.rows,modelRowChampions:rows.champions,teamStrength:Object.fromEntries(teams.map(t=>[String(t.id),t.games<3?0:t.wins/t.games-.5])),dna:load("draft_dna").teams,howToWinCards:load("how_to_win").cards};
const s=F.createSeries({blueTeam:String(blue.id),redTeam:String(red.id)});
for(let i=0;i<15;i++) if(!F.applyAction(s,String(d.champions[i].id)).ok) throw Error("illegal action");
const base=nextActions(d,s,{limit:156,lookahead:false}).actions;
const fmt=a=>a.slice(0,5).map(x=>[x.name,+x.score.toFixed(2)]);
console.log("step",F.currentStep(s));
console.log("default",fmt(nextActions(d,s).actions));
console.log("all candidates",fmt(nextActions(d,s,{limit:156}).actions));
console.log("Renekton base rank",base.findIndex(x=>x.name==="Renekton")+1);
'
```

Output: zero-based step 15 is a blue ban; default is `Gwen 61.47, Galio 54.16, Jhin 47.56, Pantheon -1.20, Jayce -4.08`; checking all candidates yields `Gwen 61.47, Galio 54.16, Jhin 47.56, Renekton 7.18, Pantheon -1.20`. Renekton's base rank was 21.

Fix: evaluate enough candidates to establish the top five under the adjusted score, or clearly label the beam approximation in the UI and avoid presenting the result as the overall top five. Add a regression with more than 12 legal candidates.

### Medium: Cross-team pair denominators silently exclude the reversed sides

`docs/js/decision.js:251-253,317-320,363-368` stores historical blue-versus-red orientations separately. Red candidate wins are correctly flipped within the selected orientation, but the action says only "against" and does not disclose this restriction. `METHODOLOGY.md:236-240` describes all games in which the champions faced each other. The eight-game cutoff can hide a well-observed matchup.

```sh
node --input-type=module -e '
import fs from "node:fs"; import {pairStats} from "./docs/js/decision.js";
const meta=JSON.parse(fs.readFileSync("docs/data/meta.json")), rows=JSON.parse(fs.readFileSync("docs/data/model_rows.json"));
const s=pairStats({champions:meta.champions,modelRows:rows.rows,modelRowChampions:rows.champions});
const id=n=>String(meta.champions.find(c=>c.name===n).id);
for(const [a,b] of [["Taliyah","Azir"],["Xin Zhao","Gwen"]]) {
 const f=s.versus.get(`${id(a)}|${id(b)}`), r=s.versus.get(`${id(b)}|${id(a)}`);
 console.log(a,b,"forward",f,"reverse",r,"all meetings",f.n+r.n,"first champion wins across orientations",f.wins+r.n-r.wins);
}'
```

Output: `Taliyah Azir forward { n: 50, wins: 31 } reverse { n: 53, wins: 21 } all meetings 103 first champion wins across orientations 63`; `Xin Zhao Gwen forward { n: 5, wins: 3 } reverse { n: 27, wins: 12 } all meetings 32 first champion wins across orientations 18`. Xin Zhao on blue versus Gwen on red is suppressed despite 32 total meetings.

Fix: pool both orientations, flipping reversed wins, or explicitly label every record and threshold as side-specific and correct the methodology. Revalidate the pair experiment if its definition changes.

### Medium: Game 1 deny targets remain actionable-looking after they become impossible

`docs/js/decision.js:435-453` selects the same cards regardless of the current draft or series state. `docs/js/app.js:620-625,638` continues to present them as "Game 1 deny targets" without saying whether the player can still pick them. A Game 1 ban prevents that champion from being picked in Game 1, and is explicitly not a Fearless lock.

```sh
node --input-type=module -e '
import fs from "node:fs"; import {createSeries,applyAction} from "./docs/js/fearless.js"; import {seriesPlan} from "./docs/js/decision.js";
const load=n=>JSON.parse(fs.readFileSync(`docs/data/${n}.json`));
const m=load("meta"), d={champions:m.champions,dna:load("draft_dna").teams,howToWinCards:load("how_to_win").cards};
const s=createSeries({format:"BO3",blueTeam:"47351",redTeam:"47558"});
console.log("before",seriesPlan(d,s).denyTargets.map(x=>x.champion));
console.log("ban Vi",applyAction(s,String(m.champions.find(c=>c.name==="Vi").id)));
console.log("after",seriesPlan(d,s).denyTargets.map(x=>x.champion));
'
```

Output: `before [ 'Vi', 'Corki', 'Gwen' ]`; ban succeeds at blue step 0; `after [ 'Vi', 'Corki', 'Gwen' ]`.

Fix: distinguish available, already picked, banned, and historical targets, and stop presenting a Game 1 action as prospective after Game 1. Add tests for bans, either team's picks, and a later game.

### Medium: Printed reply omits the intervening snake action

`docs/js/app.js:614-619,637` prints the opponent reply without `reply.intervening` or the assumption disclaimer. In a consecutive same-side turn the printed reply is conditional on another pick, not the next draft action. `tests/browser.test.mjs:321-351` only checks that a reply line exists.

```sh
node --input-type=module -e '
import {readFileSync as read} from "node:fs"; import {JSDOM} from "./tests/node_modules/jsdom/lib/api.js";
const w=new JSDOM(read("docs/index.html","utf8"),{url:"http://localhost/"}).window,d=w.document;
globalThis.window=w; globalThis.document=d; globalThis.localStorage=w.localStorage;
globalThis.fetch=async u=>{try{return {ok:true,json:async()=>JSON.parse(read("docs/"+u,"utf8"))}}catch{return {ok:false,status:404}}};
await import("./docs/js/app.js");
for(let i=0;i<200&&!d.querySelector("#pool button");i++) await new Promise(r=>setTimeout(r,25));
d.querySelector("#btn-swap-sides").click();
for(let i=0;i<7;i++) d.querySelector("#pool button:not([disabled])").click();
console.log("Screen:",[...d.querySelectorAll("#action-list > li:first-child .action-reasons li")].map(e=>e.textContent).find(s=>s.startsWith("Reply check:")));
console.log("Print:",[...d.querySelectorAll("#prep-sheet .prep-line")].map(e=>e.textContent.replace(/\s+/g," ").trim()).find(s=>s.startsWith("Reply check:")));
'
```

Output: screen says `strongest legal answer after your next pick Wukong is pick Rakan ... Assumes the top ranked answer, not a prediction`; print says `Strongest legal reply: pick Rakan ...` without Wukong or the assumption. This probes printable DOM content, not physical pagination.

Fix: print the intervening action and assumption, and add a same-side snake print-content test.

### Medium: Completed swapped draft labels one team's equity as the other's (pre-existing)

`docs/js/app.js:270-274` labels the no-action result with the current blue-side team, while `docs/js/decision.js:479-485` calculates it for the original series blue team. This also reproduces on `main`; it is not introduced by this change, but is relevant to the requested side-swap review.

```sh
node --input-type=module -e '
import {readFileSync as read} from "node:fs"; import {JSDOM} from "./tests/node_modules/jsdom/lib/api.js";
const w=new JSDOM(read("docs/index.html","utf8"),{url:"http://localhost/"}).window,d=w.document;
globalThis.window=w; globalThis.document=d; globalThis.localStorage=w.localStorage;
globalThis.fetch=async u=>{try{return {ok:true,json:async()=>JSON.parse(read("docs/"+u,"utf8"))}}catch{return {ok:false,status:404}}};
await import("./docs/js/app.js");
for(let i=0;i<200&&!d.querySelector("#pool button");i++) await new Promise(r=>setTimeout(r,25));
d.querySelector("#btn-swap-sides").click();
for(let i=0;i<20;i++) d.querySelector("#pool button:not([disabled])").click();
d.querySelector("#btn-red-won").click();
for(const id of ["blue-team-name","red-team-name","board-status","equity-box"]) console.log(id+":",d.getElementById(id).textContent.replace(/\s+/g," ").trim());
'
```

Output: `TL (Blue)`, `C9 (Red)`, `Game 1 complete. C9 won`, followed by `Series equity estimate for TL 69.7% Current game 100.0%`. The current-game result belongs to C9, not TL.

Fix: label the equity's actual owner or calculate it for the displayed team; test swapped completed and recorded games.

### Low: The pair experiment calls trained-feature results the shipped model

`pipeline/pair_validation.py:52-59,134-141` uses the pre-game team-strength feature from each model row, while the board serves full-season strengths (`docs/js/data.js:58-66`). The script and `VALIDATION.md:93-100` call the former the shipped model, although `VALIDATION.md:78-85` correctly explains the distinction elsewhere. The following independent replay confirms that the negative conclusion still holds for the 18 tested configurations under the served formula; the end-of-season strengths can contain future information, so this is not a prospective held-out estimate.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -c '
import importlib.util
spec=importlib.util.spec_from_file_location("pair_validation","pipeline/pair_validation.py")
p=importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
meta, model, rows = p.load_aggregates()
ids = {c["name"]: c["id"] for c in meta["champions"]}
contrib = [model["champion_contrib"].get(ids[n], 0.0) for n in rows["champions"]]
teams = {str(t["id"]): t["wins"]/t["games"]-.5 if t["games"]>=3 else 0 for t in meta["teams"]}
train, test = p.split_rows(rows)
def served(r):
    return p.base_logit(r,model,contrib)+model["team_strength"]*(teams.get(str(r[3]),0)-teams.get(str(r[4]),0)-r[8])
print("trained",p.metrics(test,lambda r:p.base_logit(r,model,contrib)))
base=p.metrics(test,served); print("served",base)
together,versus=p.build_pair_stats(train)
results=[p.metrics(test,lambda r:served(r)+weight*p.pair_term(r,together,versus,shrink,mode)) for mode in ("synergy","counter","both") for shrink in (20,40) for weight in (.5,1.,2.)]
print("served configurations with worse log loss",sum(x["log_loss"]>base["log_loss"] for x in results),"of",len(results))
'
```

Output: trained accuracy `0.5973`, log-loss `0.6759`, Brier `0.2404`; served accuracy `0.6380`, log-loss `0.6411`, Brier `0.2252`; `served configurations with worse log loss 18 of 18`.

Fix: name the reported baseline trained-feature replay and report the served-feature replay separately with its future-information caveat.

### Low: Inexact split records are rendered as fractional wins and losses

`docs/js/decision.js:407-420` flags non-divisible pick-row sums with `exact: false`, but `docs/js/app.js:330-332` ignores the flag. All shipped buckets currently divide exactly, so this is an aggregate-integrity edge case, not a demonstrated problem with the shipped Cloud9 record. Divisibility alone also cannot prove that incomplete rows represent complete games.

```sh
node --input-type=module -e '
import {readFileSync} from "node:fs"; import {teamSplits} from "./docs/js/decision.js"; import * as F from "./docs/js/fearless.js";
const src=readFileSync("docs/js/app.js","utf8"), text=src.match(/function splitCell\(split\) \{[\s\S]*?\n\}/)[0];
const splitCell=Function("F",`return (${text});`)(F);
const s=teamSplits({dna:{team:{picks:[{game:1,side:"blue",n:6,wins:4}]} }},"team").total;
console.log("split:",JSON.stringify(s)); console.log("rendered:",splitCell(s));
'
```

Output: `split: {"wins":0.8,"games":1.2,"rate":0.6666666666666667,"exact":false}`; `rendered: 0.8-0.3999999999999999 (66.7%)`.

Fix: suppress or explicitly label inexact records and validate completeness upstream rather than treating integer divisibility as proof of exactness. Add a non-divisible-slice rendering test.

### Low: The final-game pool projection persists after a series is decided

`docs/js/decision.js:464-472` always projects through the format's maximum game; `docs/js/app.js:641` calls that the final possible game even after a sweep. Before a decision, the arithmetic correctly subtracts ten picks per future finished game.

```sh
node --input-type=module -e '
import {createSeries,applyAction,recordWinner,nextGame} from "./docs/js/fearless.js"; import {seriesPlan} from "./docs/js/decision.js";
const champions=Array.from({length:60},(_,i)=>({id:String(i),name:`C${i}`}));
const d={champions,dna:{a:{},b:{}},howToWinCards:[]}, s=createSeries({format:"BO3",blueTeam:"a",redTeam:"b"});
function finish(start){for(let i=start;i<start+20;i++) applyAction(s,String(i)); recordWinner(s,"blue");}
console.log("G1",seriesPlan(d,s).poolAtFinalGame); finish(0); nextGame(s);
console.log("G2",seriesPlan(d,s).poolAtFinalGame); finish(20);
console.log("winner",s.seriesWinner,"after sweep",seriesPlan(d,s).poolAtFinalGame,"future games",seriesPlan(d,s).gamesLeftAfterThis);
'
```

Output: `G1 40`, `G2 40`, `winner blue after sweep 40 future games 1`. There is no possible Game 3 after a 2-0 sweep.

Fix: suppress or explicitly mark the maximum-length projection as counterfactual once the series is decided; test both sweep and deciding-game paths.

### Low: Pair tests can pass with an incorrect pair term

`tests/test_pair_validation.py:15-30` checks the split, baseline metrics, and only the direction of log-loss changes, not pair construction or calculations. This in-memory mutation mirrors all its assertions without changing files:

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -c '
import importlib.util
spec=importlib.util.spec_from_file_location("pair_validation","pipeline/pair_validation.py")
p=importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
p.pair_term=lambda *args: .05
out=p.run(); base=out["results"][0]
checks={"split":out["n_train"]==1253 and out["n_test"]==442,
 "baseline":all(abs(base[k]-v)<=.0005 for k,v in (("accuracy",.5973),("log_loss",.6759),("brier",.2404))),
 "all_pair_log_losses_worse":all(c["log_loss"]>base["log_loss"] for c in out["results"][1:])}
print(checks); print("all pass:",all(checks.values()))
'
```

Output: `{'split': True, 'baseline': True, 'all_pair_log_losses_worse': True}` and `all pass: True`, despite a constant pair term.

Fix: retain the aggregate regression and add deterministic small fixtures for orientation, count, shrinkage, unseen pairs, and each mode.

### Low: Reply checking adds substantial synchronous work

`docs/js/decision.js:661-680` recursively runs the full scorer for each beam candidate and any intervening step. An 11-sample Node benchmark using shipped 156-champion data, two warmups, and `main` loaded in memory measured median step-7 time `0.85 ms` on `main` versus `17.71 ms` on the working tree; step 11 was `0.89 ms` versus `12.06 ms`. This is not a browser or low-end-device benchmark and does not by itself establish an unacceptable UI delay.

```sh
node --input-type=module -e '
import fs from "node:fs"; import {performance} from "node:perf_hooks"; import {execFileSync} from "node:child_process"; import {pathToFileURL} from "node:url";
import * as F from "./docs/js/fearless.js"; import {nextActions as current} from "./docs/js/decision.js";
const source=execFileSync("git",["show","main:docs/js/decision.js"],{encoding:"utf8"}).replace("\"./fearless.js\"",JSON.stringify(pathToFileURL(process.cwd()+"/docs/js/fearless.js").href));
const {nextActions:baseline}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const load=n=>JSON.parse(fs.readFileSync(`docs/data/${n}.json`)), m=load("meta"),rows=load("model_rows"),teams=m.teams;
const blue=teams.find(t=>/cloud9/i.test(t.name)),red=teams.find(t=>/karmine corp/i.test(t.name));
const d={champions:m.champions,model:load("model"),modelRows:rows.rows,modelRowChampions:rows.champions,teamStrength:Object.fromEntries(teams.map(t=>[String(t.id),t.games<3?0:t.wins/t.games-.5])),dna:load("draft_dna").teams,howToWinCards:load("how_to_win").cards};
const s=F.createSeries({blueTeam:String(blue.id),redTeam:String(red.id)});
for(let n=0;n<20;n++){if([7,11].includes(n)){const result={step:n}; for(const [label,fn] of [["baseline",baseline],["current",current]]){for(let i=0;i<2;i++)fn(d,s);const times=[];for(let i=0;i<11;i++){const t=performance.now();fn(d,s);times.push(performance.now()-t)} times.sort((a,b)=>a-b);result[label]=+times[5].toFixed(2)} console.log(result)} if(!F.applyAction(s,String(d.champions[n].id)).ok)throw Error("illegal action")}
'
```

Fix: reuse immutable indexes and shared scoring state, avoid assembling unused evidence in simulations, and profile real browsers at snake states before setting a performance budget.

## Confirmed and coverage

- An independent 20-step replay confirmed legal strongest base-ranked replies, same-side intervening actions, no reuse of champions, no mutation of the original series, and no reply after the final step. A separate red-side probe reproduced the net pick-model shift. `tests/decision.test.mjs:116-170` covers a snake case and disabled lookahead, but its 12-champion fixture cannot expose the beam finding.
- Bans do not enter the pick win-rate model: a ban-to-pick probe gave `0.5` before and after the ban and `0.7310585786300049` after the pick. Ban `modelDelta` was null. Reply and action scores are labeled ranking points, not probabilities; pick-model shifts and series equity are separately identified as estimates with their validation limitations.
- Same-team pair records pool both sides, red wins are flipped correctly for the retained versus orientation, and the threshold uses at least eight recorded games. Changing only pair rows changed evidence but left ranks and scores unchanged: pair history is unscored. The Python experiment uses training-only pair records and disjoint train/test game IDs.
- Shipped Cloud9 split: 90 wins in 142 games, blue 50-19, red 40-33, Game 4 4-6 and Game 5 2-4. Every shipped split bucket was divisible by five. Series-pool arithmetic is correct for undecided BO3/BO5 paths, subject to the decided-series caveat above.
- Browser probes exercised swaps, undo/redo, reset, scenario load, and recommendation focus through the draft; no stale decision cache or focus loss was found in those paths. The print button called `window.print`, and print CSS selects the prep section. Actual paginated browser or PDF layout was not verified.
- `node --test tests/decision.test.mjs`: 14 passed. `node --test tests/browser.test.mjs`: 11 passed. `node --test tests/fearless.test.mjs tests/data.test.mjs tests/smoke.test.mjs`: 33 passed. `PYTHONDONTWRITEBYTECODE=1 ~/workspace/cloud9/venv/bin/python -m pytest -p no:cacheprovider -q tests/`: 49 passed, including three pair-validation tests. The system Python lacks pytest; the documented project virtual environment was used instead.