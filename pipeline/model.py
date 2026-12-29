"""Win-rate model: L2-regularised logistic regression in pure Python.

No numpy/sklearn is installed in the project venv, and the feature space
is small and sparse, so the model is implemented directly: full-batch
gradient descent over sparse feature dicts. This keeps the pipeline
dependency-free and the training exactly reproducible.

Features (per game, target = blue side wins):
* one shared champion weight per champion: +1 when blue picks the
  champion, -1 when red picks it. The browser model
  (``docs/js/fearless.js``) applies exactly this form, so the demo
  reproduces the trained model instead of a lookalike.
* pre-game centred win-rate difference (blue minus red). Same definition
  the demo uses at inference time (see ``compute_winrate_strength``).
* the constant term is the blue-side edge, stored as ``blue_side``.

Patch is deliberately NOT a feature: the live model has no patch input,
so a patch-weighted model could not be reproduced in the browser.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import datetime


def validate_evaluation_split(train_rows: list[dict], test_rows: list[dict],
                              split_date: str, served_metadata: dict) -> None:
    """Validate row metadata and the canonical served replay note.

    Timestamps must include timezones; the note must begin with the
    retrospective, full-season label and must not claim prospective accuracy.
    """
    def timestamp(value: str) -> datetime:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (AttributeError, TypeError, ValueError) as exc:
            raise ValueError("invalid evaluation timestamp") from exc
        if parsed.utcoffset() is None:
            raise ValueError("evaluation timestamp must include a timezone")
        return parsed

    split = timestamp(split_date)
    ids = []
    for name, rows in (("train", train_rows), ("test", test_rows)):
        game_ids = set()
        for row in rows:
            game_id = row.get("game_id")
            if not isinstance(game_id, str) or not game_id.strip():
                raise ValueError(f"{name} row requires a game_id")
            started_at = timestamp(row.get("started_at"))
            if (name == "train" and started_at >= split
                    or name == "test" and started_at < split):
                raise ValueError(f"{name} row is on the wrong side of the split")
            game_ids.add(game_id)
        ids.append(game_ids)
    if ids[0] & ids[1]:
        raise ValueError("train and test game_id overlap")

    note = served_metadata.get("note")
    if (not isinstance(note, str)
            or not note.lower().startswith(
                "retrospective replay with full-season team strength:")
            or re.search(r"\bprospective\b", note, re.IGNORECASE)):
        raise ValueError("served replay must be labeled retrospective with "
                         "full-season team strength")


def wilson_interval(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """Wilson score interval for a binomial proportion (95% by default)."""
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    denom = 1.0 + z * z / n
    centre = p + z * z / (2.0 * n)
    margin = z * math.sqrt(p * (1.0 - p) / n + z * z / (4.0 * n * n))
    return (max(0.0, (centre - margin) / denom),
            min(1.0, (centre + margin) / denom))


def sigmoid(x: float) -> float:
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    ex = math.exp(x)
    return ex / (1.0 + ex)


@dataclass
class LogisticModel:
    """Sparse logistic regression trained by full-batch gradient descent."""
    n_features: int
    l2: float = 1.0
    lr: float = 0.5
    epochs: int = 600
    weights: list[float] = field(default_factory=list)
    bias: float = 0.0

    def __post_init__(self) -> None:
        self.weights = [0.0] * self.n_features

    def _score(self, x: dict[int, float]) -> float:
        s = self.bias
        w = self.weights
        for i, v in x.items():
            s += w[i] * v
        return s

    def predict_proba(self, x: dict[int, float]) -> float:
        return sigmoid(self._score(x))

    def fit(self, rows: list[tuple[dict[int, float], int]]) -> dict[str, float]:
        """Train; returns the final train loss (mean log-loss)."""
        n = len(rows)
        w = self.weights
        for _ in range(self.epochs):
            grad = [0.0] * self.n_features
            grad_b = 0.0
            loss = 0.0
            for x, y in rows:
                p = sigmoid(self._score(x))
                err = p - y
                loss += -(y * math.log(max(p, 1e-12))
                         + (1 - y) * math.log(max(1 - p, 1e-12)))
                grad_b += err
                for i, v in x.items():
                    grad[i] += err * v
            inv_n = 1.0 / n
            for i in range(self.n_features):
                w[i] -= self.lr * (grad[i] * inv_n + self.l2 * w[i] / n)
            self.bias -= self.lr * grad_b * inv_n
        return {"train_log_loss": loss / n}


def evaluate(model: LogisticModel,
             rows: list[tuple[dict[int, float], int, dict]]) -> dict:
    """Accuracy / log-loss / Brier / calibration deciles on held-out rows.

    Each row is (features, label, meta). Calibration is reported per
    predicted-probability decile with a Wilson interval on the observed
    rate, so the demo can show honest uncertainty instead of a single
    accuracy number.
    """
    n = len(rows)
    correct = 0
    log_loss = 0.0
    brier = 0.0
    scored: list[tuple[float, int]] = []
    for x, y, _meta in rows:
        p = model.predict_proba(x)
        scored.append((p, y))
        correct += int((p >= 0.5) == bool(y))
        log_loss += -(y * math.log(max(p, 1e-12))
                     + (1 - y) * math.log(max(1 - p, 1e-12)))
        brier += (p - y) ** 2
    scored.sort(key=lambda t: t[0])
    deciles = []
    per = max(1, n // 10)
    for d in range(10):
        chunk = scored[d * per:(d + 1) * per if d < 9 else n]
        if not chunk:
            continue
        m = len(chunk)
        mean_pred = sum(p for p, _ in chunk) / m
        observed = sum(y for _, y in chunk) / m
        lo, hi = wilson_interval(sum(y for _, y in chunk), m)
        deciles.append({
            "decile": d + 1,
            "n": m,
            "mean_predicted": round(mean_pred, 3),
            "observed": round(observed, 3),
            "wilson_lo": round(lo, 3),
            "wilson_hi": round(hi, 3),
        })
    baseline = sum(y for _, y, _ in rows) / n if n else 0.0
    return {
        "n": n,
        "accuracy": round(correct / n, 4) if n else 0.0,
        "log_loss": round(log_loss / n, 4) if n else 0.0,
        "brier": round(brier / n, 4) if n else 0.0,
        "baseline_blue_win_rate": round(baseline, 4),
        "calibration_deciles": deciles,
    }


def compute_winrate_strength(games: list[dict]) -> dict[str, float]:
    """Pre-game centred win-rate difference per game, in chronological order.

    ``games`` must be sorted by ``started_at``. Returns a mapping
    game_id -> (blue win rate - 0.5) - (red win rate - 0.5) measured
    BEFORE that game, so no result leaks into its own feature. A team
    with fewer than 3 prior games counts as 0.0 (no history yet).

    This is the same strength definition the demo uses at inference time
    (``docs/js/data.js`` derives team strength from win rates), so the
    browser reproduces the trained model exactly. The demo applies the
    model with each team's full-season win rate while training used
    pre-game rates; that small train/serve skew is documented in
    METHODOLOGY.md.
    """
    wins: dict[str, int] = {}
    played: dict[str, int] = {}
    diff_by_game: dict[str, float] = {}
    for g in games:
        blue = g["blue_team_id"]
        red = g["red_team_id"]

        def strength(team: str) -> float:
            n = played.get(team, 0)
            if n < 3:
                return 0.0
            return wins.get(team, 0) / n - 0.5

        diff_by_game[g["game_id"]] = strength(blue) - strength(red)
        played[blue] = played.get(blue, 0) + 1
        played[red] = played.get(red, 0) + 1
        if g["blue_won"]:
            wins[blue] = wins.get(blue, 0) + 1
        else:
            wins[red] = wins.get(red, 0) + 1
    return diff_by_game
