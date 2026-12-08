"""Quarantine list: series that ended invalid and must be excluded from
training and from every aggregate (DATA_SPEC §5.1).

Rule verified against two independent sources: ``games.csv:
session_valid=False`` matches exactly the set of series whose feed ends
with ``grid-invalidated-series`` and no later re-validation. 47 other
series were invalidated mid-feed and later re-validated; their data is
complete and they are NOT quarantined.

18 series / 44 games.
"""

QUARANTINED_SERIES: frozenset[str] = frozenset({
    "2754536",  # LTA South Split 1 2025, LEVIATAN vs Isurus
    "2782407",  # LCK Split 2 2025, HLE vs KT
    "2782408",  # LCK Split 2 2025, DRX vs T1
    "2782409",  # LCK Split 2 2025, BRION vs BNK FearX
    "2782411",  # LCK Split 2 2025, KT vs DK
    "2782412",  # LCK Split 2 2025, T1 vs Gen.G
    "2782419",  # LCK Split 2 2025, HLE vs T1 (Game 2 never started)
    "2782482",  # LCK Split 2 2025, BRION vs NS
    "2805671",  # LEC Spring 2025, FNC vs G2
    "2810967",  # LEC Spring 2025, KOI vs G2
    "2821010",  # LCK Split 3 2025, HLE vs Gen.G
    "2853511",  # LEC Summer 2025, KOI vs G2 (Game 3 has no draft)
    "2877343",  # LEC Versus 2026, Heretics vs KOI (Game 1 has no draft)
    "2885343",  # LCS Split 1 2026, SR vs TL (2 feed sessions, phantom game)
    "2901030",  # LEC Versus 2026, KC vs G2
    "2904099",  # LEC Versus 2026, Vitality vs KOI (Game 1 has no draft)
    "2914454",  # LEC Spring 2026, NAVI vs SK
    "2914481",  # LEC Spring 2026, Shifters vs NAVI (also no feed-start)
})


def is_quarantined(series_id: str) -> bool:
    """True when the series is quarantined (excluded from aggregates)."""
    return str(series_id) in QUARANTINED_SERIES
