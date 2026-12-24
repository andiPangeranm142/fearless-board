"""Held-out test of pair synergy and counter terms for the win-rate model.

Reads only the shipped aggregates in docs/data (model.json, meta.json,
model_rows.json), so anyone can reproduce the numbers in VALIDATION.md
without the raw GRID data:

    python3 pipeline/pair_validation.py

Method: same time-based split as the shipped model. Pair records are
built from training games only (patch 15.x, n=1253) and evaluated on the
held-out games (patch 16.x, n=442). Each configuration adds a shrunk
pair term to the shipped model logit:

- synergy: mean over the ten same-team pairs of (shrunk pair win rate
  minus 0.5), blue minus red;
- counter: mean over the 25 cross-team pairs of (shrunk win rate of the
  blue champion's team against the red champion, minus 0.5), pooling
  both side orientations of each meeting, as the demo composition check
  does;
- both: the sum of the two means.

The pair term is multiplied by a weight and added to the logit. The
result, in every configuration tried, was worse held-out log-loss than
the shipped model, so pair history is shown in the demo as descriptive
evidence only and carries no ranking points. Configurations were
explored on the held-out set itself, which is exactly why the only
decision taken from this experiment is the conservative one: do not
adopt pair terms.
"""

import json
import math
import os
from collections import defaultdict

DATA_DIR = os.path.join(os.path.dirname(__file__), "..", "docs", "data")


def load_aggregates(data_dir=DATA_DIR):
    def load(name):
        with open(os.path.join(data_dir, name)) as fh:
            return json.load(fh)

    return load("meta.json"), load("model.json"), load("model_rows.json")


def split_rows(model_rows):
    rows = model_rows["rows"]
    train = [r for r in rows if r[1].startswith("15.")]
    test = [r for r in rows if r[1].startswith("16.")]
    return train, test


def base_logit(row, model, contrib_by_index):
    logit = model["intercept"] + model["blue_side"]
    logit += model["team_strength"] * row[8]
    for idx in row[5]:
        logit += contrib_by_index[idx]
    for idx in row[6]:
        logit -= contrib_by_index[idx]
    return logit


def build_pair_stats(train_rows):
    together = defaultdict(lambda: [0, 0])  # (a, b) sorted -> [wins, n]
    versus = defaultdict(lambda: [0, 0])  # (a, b) sorted -> [a wins, n],
    # pooling both side orientations of the meeting
    for row in train_rows:
        blue_won = row[7] == 1
        for team, won in ((row[5], blue_won), (row[6], not blue_won)):
            for a in range(len(team)):
                for b in range(a + 1, len(team)):
                    key = tuple(sorted((team[a], team[b])))
                    together[key][0] += 1 if won else 0
                    together[key][1] += 1
        for a in row[5]:
            for b in row[6]:
                if a < b:
                    versus[(a, b)][0] += 1 if blue_won else 0
                    versus[(a, b)][1] += 1
                else:
                    versus[(b, a)][0] += 0 if blue_won else 1
                    versus[(b, a)][1] += 1
    return together, versus


def _shrunk_deviation(record, shrink):
    if not record or record[1] == 0:
        return 0.0
    wins, n = record
    return (wins + 0.5 * shrink) / (n + shrink) - 0.5


def pair_term(row, together, versus, shrink, mode):
    term = 0.0
    if mode in ("synergy", "both"):
        total = 0.0
        for team, sign in ((row[5], 1), (row[6], -1)):
            for a in range(len(team)):
                for b in range(a + 1, len(team)):
                    key = tuple(sorted((team[a], team[b])))
                    total += sign * _shrunk_deviation(together.get(key), shrink)
        term += total / 10
    if mode in ("counter", "both"):
        total = 0.0
        for a in row[5]:
            for b in row[6]:
                if a < b:
                    total += _shrunk_deviation(versus.get((a, b)), shrink)
                else:
                    # Stored wins count for b; the deviation for a is
                    # its negation.
                    total -= _shrunk_deviation(versus.get((b, a)), shrink)
        term += total / 25
    return term


def metrics(rows, logit_fn):
    log_loss = brier = correct = 0.0
    for row in rows:
        p = 1 / (1 + math.exp(-logit_fn(row)))
        y = row[7]
        log_loss += -(y * math.log(p) + (1 - y) * math.log(1 - p))
        brier += (p - y) ** 2
        correct += 1 if (p >= 0.5) == bool(y) else 0
    n = len(rows)
    return {
        "n": n,
        "accuracy": correct / n,
        "log_loss": log_loss / n,
        "brier": brier / n,
    }


def run(data_dir=DATA_DIR):
    meta, model, model_rows = load_aggregates(data_dir)
    id_by_name = {c["name"]: c["id"] for c in meta["champions"]}
    contrib = model["champion_contrib"]
    contrib_by_index = [
        contrib.get(id_by_name[name], 0.0) for name in model_rows["champions"]
    ]
    train, test = split_rows(model_rows)
    together, versus = build_pair_stats(train)
    # The board serves full-season team strengths, while each model row
    # carries the pre-game strength used in training. Both replays are
    # reported. The served replay can contain future information (end of
    # season strengths applied to earlier games), so it is not a
    # prospective held-out estimate; it only checks that the negative
    # pair conclusion also holds for the numbers the board shows.
    served_strength = {
        str(t["id"]): (t["wins"] / t["games"] - 0.5 if t["games"] >= 3 else 0.0)
        for t in meta["teams"]
    }

    def served_logit(row):
        diff = served_strength.get(str(row[3]), 0.0) - served_strength.get(
            str(row[4]), 0.0
        )
        return (
            base_logit(row, model, contrib_by_index)
            + model["team_strength"] * (diff - row[8])
        )

    results = []
    base = metrics(test, lambda r: base_logit(r, model, contrib_by_index))
    results.append({"config": "trained-feature model (no pair term)", **base})
    for mode in ("synergy", "counter", "both"):
        for shrink in (20, 40):
            for weight in (0.5, 1.0, 2.0):
                def logit_fn(row, mode=mode, shrink=shrink, weight=weight):
                    return base_logit(row, model, contrib_by_index) + weight * pair_term(
                        row, together, versus, shrink, mode
                    )

                results.append({
                    "config": f"{mode} shrink={shrink} weight={weight}",
                    **metrics(test, logit_fn),
                })
    served_base = metrics(test, served_logit)
    served_worse = 0
    served_total = 0
    for mode in ("synergy", "counter", "both"):
        for shrink in (20, 40):
            for weight in (0.5, 1.0, 2.0):
                def served_fn(row, mode=mode, shrink=shrink, weight=weight):
                    return served_logit(row) + weight * pair_term(
                        row, together, versus, shrink, mode
                    )

                served_total += 1
                if metrics(test, served_fn)["log_loss"] > served_base["log_loss"]:
                    served_worse += 1
    return {
        "n_train": len(train),
        "n_test": len(test),
        "results": results,
        "served_base": served_base,
        "served_pair_configs_worse": served_worse,
        "served_pair_configs_total": served_total,
    }


def main():
    out = run()
    print(f"train n={out['n_train']} (patch 15.x), test n={out['n_test']} (patch 16.x)")
    print(f"{'config':38s} {'accuracy':>9s} {'log-loss':>9s} {'brier':>8s}")
    for r in out["results"]:
        print(
            f"{r['config']:38s} {r['accuracy']:9.4f} "
            f"{r['log_loss']:9.4f} {r['brier']:8.4f}"
        )
    served = out["served_base"]
    print(
        f"{'served-feature replay (no pair term)':38s} "
        f"{served['accuracy']:9.4f} {served['log_loss']:9.4f} "
        f"{served['brier']:8.4f}"
    )
    print(
        "served pair configurations with worse log-loss: "
        f"{out['served_pair_configs_worse']} of "
        f"{out['served_pair_configs_total']}"
    )


if __name__ == "__main__":
    main()
