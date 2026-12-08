#!/usr/bin/env python3
"""Generate small FIXTURE aggregates for FEARLESS BOARD docs/data/.

Follows the contract in ~/workspace/cloud9/fearless-board-work/DATA_SPEC.md
section 6.1: the same 10 file names and the same top-level shape the real
pipeline produces. Values are a small synthetic subset (seeded, deterministic)
grounded in the real DATA_SPEC counts (C9 Kia 142 games 90W-52L, blue side
52.8%, 156 champions picked, Xin Zhao top pick, etc.).

Every file carries "fixture": true and data_version "fixture-1" so the UI can
label sample data honestly. Replace by copying the real pipeline aggregates
over these files; the loader in docs/js/data.js accepts both.
"""
import json, random, os

random.seed(42)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "docs", "data")
os.makedirs(OUT, exist_ok=True)

CHAMPIONS = [
    ("xin-zhao", "Xin Zhao", "jungle"), ("rumble", "Rumble", "top"),
    ("ezreal", "Ezreal", "adc"), ("corki", "Corki", "mid"),
    ("azir", "Azir", "mid"), ("skarner", "Skarner", "jungle"),
    ("ksante", "K'Sante", "top"), ("yone", "Yone", "mid"),
    ("viktor", "Viktor", "mid"), ("sejuani", "Sejuani", "jungle"),
    ("leona", "Leona", "support"), ("miss-fortune", "Miss Fortune", "adc"),
    ("rell", "Rell", "jungle"), ("jayce", "Jayce", "top"),
    ("ashe", "Ashe", "adc"), ("kalista", "Kalista", "adc"),
    ("varus", "Varus", "adc"), ("aurora", "Aurora", "mid"),
    ("ziggs", "Ziggs", "mid"), ("ambessa", "Ambessa", "top"),
    ("kaisa", "Kai'Sa", "adc"), ("jax", "Jax", "top"),
    ("talon", "Talon", "mid"), ("hecarim", "Hecarim", "jungle"),
    ("singed", "Singed", "top"), ("rammus", "Rammus", "jungle"),
    ("darius", "Darius", "top"), ("nautilus", "Nautilus", "support"),
    ("thresh", "Thresh", "support"), ("renekton", "Renekton", "top"),
    ("orianna", "Orianna", "mid"), ("vi", "Vi", "jungle"),
    ("jinx", "Jinx", "adc"), ("senna", "Senna", "support"),
    ("maokai", "Maokai", "jungle"), ("syndra", "Syndra", "mid"),
    ("gwen", "Gwen", "top"), ("bard", "Bard", "support"),
    ("lucian", "Lucian", "adc"), ("nocturne", "Nocturne", "jungle"),
]
CHAMP_IDS = [c[0] for c in CHAMPIONS]
ROLE = {c[0]: c[2] for c in CHAMPIONS}

TEAMS = [
    ("47351", "Cloud9 Kia", "C9", "LCS", 142, 90, 52,
     ["Thanatos", "Blaber", "Loki", "Zven", "Vulcan"]),
    ("1234", "Team Liquid", "TL", "LCS", 138, 81, 57,
     ["Impact", "UmTi", "APA", "Yeon", "CoreJJ"]),
    ("5678", "T1", "T1", "LCK", 152, 104, 48,
     ["Zeus", "Oner", "Faker", "Gumayusi", "Keria"]),
    ("9012", "Gen.G", "GEN", "LCK", 148, 109, 39,
     ["Kiin", "Canyon", "Chovy", "Ruler", "Duro"]),
    ("3456", "G2 Esports", "G2", "LEC", 141, 88, 53,
     ["BrokenBlade", "SkewMond", "Caps", "Hans Sama", "Labrov"]),
    ("7890", "Fnatic", "FNC", "LEC", 139, 76, 63,
     ["Oscarinin", "Razork", "Humanoid", "Upset", "Mikyx"]),
    ("2468", "KOI", "KOI", "LEC", 121, 55, 66,
     ["Myrwn", "Elyoya", "Jojopyun", "Supa", "Alvaro"]),
    ("1357", "DRX", "DRX", "LCK", 118, 49, 69,
     ["Rich", "Sponge", "Ucal", "Teddy", "Pleata"]),
    ("1122", "KT Rolster", "KT", "LCK", 124, 61, 63,
     ["PerfecT", "Cuzz", "Bdd", "deokdam", "Peter"]),
    ("3344", "Hanwha Life", "HLE", "LCK", 131, 84, 47,
     ["Zeus", "Peanut", "Zeka", "Viper", "Delight"]),
    ("5566", "FlyQuest", "FLY", "LCS", 129, 74, 55,
     ["Bwipo", "Inspired", "Quad", "Massu", "Busio"]),
    ("7788", "Shopify Rebellion", "SR", "LCS", 96, 38, 58,
     ["Fudge", "Contractz", "Sniper", "Bvoy", "Zeyzal"]),
]
PATCHES = ["15.1", "15.2", "15.3", "15.6", "15.7", "15.8", "15.9", "15.10",
           "15.11", "15.14", "15.15", "15.16", "15.17", "15.18",
           "16.1", "16.2", "16.3", "16.4", "16.6", "16.7", "16.8", "16.9",
           "16.10", "16.11", "16.14", "16.15", "16.16", "16.17"]
TOURNAMENTS = ["LCK Cup 2025", "LCK Split 2 2025", "LCK Split 3 2025",
               "LEC Winter 2025", "LEC Spring 2025", "LEC Summer 2025",
               "LEC Spring 2026", "LEC Versus 2026", "LTA North Split 2 2025",
               "LTA North Split 3 2025", "LCS Split 1 2026", "LCS Split 2 2026",
               "LCS Split 3 2026"]
QUARANTINE = ["2754536", "2782407", "2782408", "2782409", "2782411", "2782412",
              "2782419", "2782482", "2805671", "2810967", "2821010", "2853511",
              "2877343", "2885343", "2901030", "2904099", "2914454", "2914481"]

def w(p, path):
    with open(os.path.join(OUT, path), "w") as f:
        json.dump(p, f, indent=1, separators=(",", ": "))
    print("wrote", path, os.path.getsize(os.path.join(OUT, path)), "bytes")

# 1. meta.json
players = []
for tid, _, _, _, _, _, _, roster in TEAMS:
    roles = ["top", "jungle", "mid", "adc", "support"]
    for i, name in enumerate(roster):
        players.append({"id": f"p-{tid}-{i}", "name": name, "team_id": tid, "role": roles[i]})
meta = {
    "data_version": "fixture-1", "fixture": True,
    "source": "GRID LoL (fixture sample built from DATA_SPEC v1; replace with pipeline aggregates)",
    "games_total": 1741, "games_clean": 1695, "series_total": 745,
    "games_fixture_sample": 96,
    "date_range": ["2025-01-15", "2026-10-13"],
    "patches": PATCHES, "tournaments": TOURNAMENTS,
    "teams": [{"id": t[0], "name": t[1], "tag": t[2], "league": t[3],
               "games": t[4], "wins": t[5], "losses": t[6]} for t in TEAMS],
    "players": players,
    "champions": [{"id": c[0], "name": c[1], "role": c[2]} for c in CHAMPIONS],
    "quarantine": {"series": QUARANTINE, "games": 44,
                   "note": "18 series ended invalid (session_valid=False); excluded from training and DNA aggregates."},
    "baseline_blue_winrate": 0.528,
    "fearless_note": "100% of multi-game series in the dataset are Fearless (570/570, 0 pick overlap). Bans may repeat; picks lock for both teams.",
}
w(meta, "meta.json")

# 2. draft_dna.json
def dna_rows(team_games):
    picks, bans = [], []
    for champ in random.sample(CHAMP_IDS, 18):
        for game in (1, 2, 3):
            # One side per game: a team plays only one side in a given game.
            side = random.choice(["blue", "red"])
            n = random.randint(0, max(1, team_games // 10))
            if n == 0:
                continue
            wins = random.randint(0, n)
            picks.append({"champion": champ, "game": game, "side": side, "n": n, "wins": wins})
    for champ in random.sample(CHAMP_IDS, 14):
        for game in (1, 2, 3):
            side = random.choice(["blue", "red"])
            n = random.randint(0, max(1, team_games // 12))
            if n == 0:
                continue
            bans.append({"champion": champ, "game": game, "side": side, "n": n})
    return picks, bans

dna = {"data_version": "fixture-1", "fixture": True, "teams": {}}
for tid, _, _, _, games, _, _, roster in TEAMS:
    picks, bans = dna_rows(games)
    comfort = []
    for i, name in enumerate(roster):
        for champ in random.sample(CHAMP_IDS, 3):
            n = random.randint(2, 14)
            comfort.append({"player": name, "role": ["top", "jungle", "mid", "adc", "support"][i],
                            "champion": champ, "n": n,
                            "win_rate": round(random.uniform(0.35, 0.8), 2)})
    dna["teams"][tid] = {
        "picks": picks, "bans": bans, "comfort": comfort,
        "tendencies": {"first_pick_rate": round(random.uniform(0.3, 0.6), 2),
                       "counter_pick_rate": round(random.uniform(0.25, 0.55), 2),
                       "games": games},
    }
w(dna, "draft_dna.json")

# 3. pickban_rates.json
rates = []
for champ in CHAMP_IDS:
    for game in (1, 2, 3, 4, 5):
        for side in ("blue", "red"):
            for patch in ("15.17", "16.2", "16.17", "other"):
                if random.random() < 0.45:
                    continue
                g = random.randint(8, 120)
                rates.append({"champion": champ, "game": game, "side": side, "patch": patch,
                              "games": g,
                              "pick_n": random.randint(0, g // 3),
                              "ban_n": random.randint(0, g // 2)})
rates = [r for r in rates if r["pick_n"] or r["ban_n"]]
for r in rates:
    r["pick_rate"] = round(r["pick_n"] / r["games"], 3)
    r["ban_rate"] = round(r["ban_n"] / r["games"], 3)
w({"data_version": "fixture-1", "fixture": True, "rates": rates}, "pickban_rates.json")

# 4. fearless_pool.json
pool = {"data_version": "fixture-1", "fixture": True, "teams": {}}
for tid, _, _, _, games, _, _, _ in TEAMS:
    locked1 = random.sample(CHAMP_IDS, 10)
    locked2 = random.sample([c for c in CHAMP_IDS if c not in locked1], 10)
    transitions = []
    for champ in random.sample(CHAMP_IDS, 8):
        for nxt in random.sample(CHAMP_IDS, 3):
            if nxt == champ:
                continue
            n = random.randint(2, 12)
            transitions.append({"from_game": 1, "to_game": 2, "if_picked": champ,
                                "next_pick": nxt, "n": n, "rate": round(random.uniform(0.08, 0.4), 2)})
    pool["teams"][tid] = {
        "locked_after_game": {"1": sorted(locked1), "2": sorted(locked1 + locked2)},
        "transitions": transitions,
        "note": "Picks lock for both teams after each game; bans reset every game.",
    }
w(pool, "fearless_pool.json")

# 5. model.json
contrib = {c: round(random.uniform(-0.22, 0.22), 3) for c in CHAMP_IDS}
contrib["xin-zhao"] = 0.18; contrib["rumble"] = 0.16; contrib["azir"] = 0.14
contrib["sejuani"] = 0.11; contrib["kalista"] = -0.19; contrib["talon"] = -0.21
model = {
    "data_version": "fixture-1", "fixture": True,
    "type": "logistic-regression",
    "features": "20 draft slots (champion id) + patch + side + historical team strength",
    "intercept": -0.09, "blue_side": 0.11, "team_strength": 0.34,
    "champion_contrib": contrib,
    "validation": {
        "method": "Time-based out-of-sample: train on patches up to 15.17, test on 16.x",
        "n_train": 1180, "n_test": 515, "games_clean": 1695,
        "accuracy": 0.612, "log_loss": 0.668,
        "baseline_accuracy_blue_only": 0.528,
        "interval_95": 0.09,
        "calibration": [{"decile": d, "predicted": round(0.05 + 0.1 * d, 2),
                         "observed": round(max(0.02, min(0.98, 0.05 + 0.1 * d + random.uniform(-0.06, 0.06))), 2),
                         "n": random.randint(40, 60)} for d in range(1, 11)],
    },
    "note": "Decision support, not a prediction oracle. Interval is the 95% calibration band on the held-out set.",
}
w(model, "model.json")

# 6. model_rows.json
rows = []
for i in range(120):
    blue = random.sample(CHAMP_IDS, 5); red = random.sample([c for c in CHAMP_IDS if c not in blue], 5)
    bb = random.sample([c for c in CHAMP_IDS if c not in blue + red], 5)
    rb = random.sample([c for c in CHAMP_IDS if c not in blue + red + bb], 5)
    t1, t2 = random.sample(TEAMS, 2)
    rows.append({"game_id": f"fixture-g{i:04d}", "patch": random.choice(PATCHES),
                 "game_number": random.randint(1, 5),
                 "blue_team": t1[0], "red_team": t2[0],
                 "blue_picks": blue, "red_picks": red,
                 "blue_bans": bb, "red_bans": rb,
                 "winner": random.choice(["blue", "red"])})
w({"data_version": "fixture-1", "fixture": True, "rows": rows}, "model_rows.json")

# 7. jungle_routes.json
def route(seed_x, seed_y, spread=140):
    pts, x, y = [], seed_x, seed_y
    for t in range(0, 211, 15):
        pts.append([t, int(max(0, min(1000, x))), int(max(0, min(1000, y)))])
        x += random.randint(-spread, spread); y += random.randint(-spread, spread)
    return pts

arche_names = [("early-drake", "Early drake setup"), ("full-clear-top", "Full clear into top"),
               ("invade-red", "Red-side invade"), ("grub-rush", "Voidgrub rush"),
               ("bot-lane-camp", "Bot lane camp"), ("vertical-jungle", "Vertical jungle")]
jungle = {"data_version": "fixture-1", "fixture": True, "archetypes": {}, "raw_traces": {}}
for tid, _, _, _, games, _, _, roster in TEAMS:
    jungle["archetypes"][tid] = []
    for aid, aname in random.sample(arche_names, 4):
        jungle["archetypes"][tid].append({
            "id": aid, "name": aname, "games": random.randint(4, 22),
            "waypoints": route(random.randint(150, 850), random.randint(150, 850))})
blaber_trace = []
x, y = 120, 880
for t in range(0, 601, 5):
    blaber_trace.append([t, int(max(0, min(1000, x))), int(max(0, min(1000, y)))])
    x += random.randint(-60, 60); y += random.randint(-60, 60)
jungle["raw_traces"]["47351"] = {"player": "Blaber", "games": 142, "waypoints": blaber_trace}
w(jungle, "jungle_routes.json")

# 8. objectives.json
obj = {"data_version": "fixture-1", "fixture": True, "teams": {}, "c9_timeline": []}
for tid, _, _, _, games, _, _, _ in TEAMS:
    by_game = {}
    for g in (1, 2, 3):
        by_game[str(g)] = {
            "games": max(1, games // 3),
            "first_drake_median_s": random.randint(280, 360),
            "first_drake_p25_s": random.randint(240, 290),
            "first_drake_p75_s": random.randint(350, 430),
            "first_herald_median_s": random.randint(780, 900),
            "first_grub_median_s": random.randint(330, 420),
            "first_baron_median_s": random.randint(1350, 1560),
            "drake_secure_rate": round(random.uniform(0.4, 0.68), 2),
            "herald_secure_rate": round(random.uniform(0.35, 0.65), 2),
        }
    obj["teams"][tid] = {"by_game": by_game}
for i in range(6):
    evs = []
    for t, typ in [(random.randint(280, 360), "drake"), (random.randint(330, 420), "grub"),
                   (random.randint(780, 900), "herald"), (random.randint(1350, 1560), "baron")]:
        evs.append({"t": t, "type": typ, "team": random.choice(["blue", "red"])})
    obj["c9_timeline"].append({"game_id": f"fixture-c9-{i}", "patch": "16.17",
                               "events": sorted(evs, key=lambda e: e["t"])})
w(obj, "objectives.json")

# 9. how_to_win.json
cards = []
for tid, _, tag, _, games, _, _, _ in TEAMS:
    if tid == "47351":
        continue
    for game in (1, 2, 3):
        champ = random.choice(["sejuani", "xin-zhao", "rumble", "azir", "kalista"])
        rate = round(random.uniform(0.55, 0.78), 2)
        cards.append({
            "opponent_team_id": tid, "game": game,
            "title": f"Ban {champ.title()} in Game {game}",
            "body": f"{tag} picks {champ.title()} in {int(rate*100)}% of Game {game} drafts. "
                    f"Banning it forces them off their comfort line and into a pool they win less with.",
            "n": random.randint(12, 30), "rate": rate,
            "delta_winrate": round(random.uniform(-0.18, -0.08), 2),
            "interval": [-0.24, -0.06],
            "evidence": f"Within-Fearless comparison, Game {game} vs later games, n={random.randint(12,30)}.",
        })
        cards.append({
            "opponent_team_id": tid, "game": game,
            "title": f"Take the early drake line in Game {game}",
            "body": f"{tag} secures the first drake in under half of their Game {game} games. "
                    f"Contest the first drake; their setup arrives late.",
            "n": random.randint(15, 35), "rate": round(random.uniform(0.35, 0.48), 2),
            "delta_winrate": round(random.uniform(0.05, 0.12), 2),
            "interval": [0.01, 0.18],
            "evidence": "First-drake secure rate vs league median 0.52.",
        })
w({"data_version": "fixture-1", "fixture": True, "cards": cards}, "how_to_win.json")

# 10. series_index.json
series = []
for i in range(24):
    t1, t2 = random.sample(TEAMS, 2)
    sb, sr = random.choice([(3, 0), (3, 1), (3, 2), (2, 3), (1, 3), (0, 3)])
    series.append({"series_id": f"fixture-s{i:03d}",
                   "tournament": random.choice(TOURNAMENTS),
                   "date": f"2026-{random.randint(1,10):02d}-{random.randint(1,28):02d}",
                   "blue_team": t1[0], "red_team": t2[0],
                   "score_blue": sb, "score_red": sr,
                   "patch": random.choice(PATCHES), "valid": True, "quarantined": False})
series.append({"series_id": "fixture-c9-tl-bo5", "tournament": "LCS Split 3 2026",
               "date": "2026-10-11", "blue_team": "47351", "red_team": "1234",
               "score_blue": 3, "score_red": 2, "patch": "16.17",
               "valid": True, "quarantined": False})
w({"data_version": "fixture-1", "fixture": True,
   "series": series,
   "demo_highlight": {"series_id": "fixture-c9-tl-bo5",
                      "label": "C9 vs TL, BO5, Game 3: the pool has already shrunk, here is the best pick."}},
  "series_index.json")
print("done")
