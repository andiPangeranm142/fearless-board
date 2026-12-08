"""Champion -> primary role mapping (curated by hand).

The GRID data carries NO role column anywhere (not in rosters.csv, not in
events), so roles are assigned from standard pro-play primary roles.
This file is the versioned reference the pipeline uses; a champion not
listed here maps to ``"unknown"`` and is never silently guessed.

Roles: top, jungle, mid, adc, support.
"""

CHAMPION_ROLE: dict[str, str] = {
    # Top
    "Aatrox": "top", "Ambessa": "top", "Camille": "top",
    "Cho'Gath": "top", "Darius": "top", "Dr. Mundo": "top",
    "Fiora": "top", "Gangplank": "top", "Garen": "top", "Gnar": "top",
    "Gwen": "top", "Irelia": "top", "Jax": "top", "Jayce": "top",
    "K'Sante": "top", "Kennen": "top", "Kled": "top", "Malphite": "top",
    "Mordekaiser": "top", "Nasus": "top", "Olaf": "top", "Ornn": "top",
    "Quinn": "top", "Renekton": "top", "Riven": "top", "Rumble": "top",
    "Sett": "top", "Shen": "top", "Singed": "top", "Sion": "top",
    "Tahm Kench": "top", "Tryndamere": "top", "Urgot": "top",
    "Volibear": "top", "Yorick": "top",
    "Zaahen": "top",  # 2025 champion, Darkin top bruiser (jungle flex)
    # Jungle
    "Amumu": "jungle", "Bel'Veth": "jungle", "Brand": "jungle",
    "Diana": "jungle", "Elise": "jungle", "Fiddlesticks": "jungle",
    "Gragas": "jungle", "Graves": "jungle", "Hecarim": "jungle",
    "Ivern": "jungle",
    "Jarvan IV": "jungle", "Karthus": "jungle", "Kha'Zix": "jungle",
    "Kindred": "jungle", "Lee Sin": "jungle", "Lillia": "jungle",
    "Maokai": "jungle", "Nidalee": "jungle", "Nocturne": "jungle",
    "Pantheon": "jungle", "Poppy": "jungle", "Rammus": "jungle",
    "Rek'Sai": "jungle", "Rell": "jungle", "Sejuani": "jungle",
    "Shyvana": "jungle", "Skarner": "jungle", "Taliyah": "jungle",
    "Trundle": "jungle", "Udyr": "jungle", "Vi": "jungle",
    "Viego": "jungle", "Warwick": "jungle", "Wukong": "jungle",
    "Xin Zhao": "jungle", "Zac": "jungle",
    # Mid
    "Ahri": "mid", "Akali": "mid", "Anivia": "mid", "Annie": "mid",
    "Aurelion Sol": "mid", "Aurora": "mid", "Azir": "mid",
    "Cassiopeia": "mid", "Corki": "mid", "Ekko": "mid", "Galio": "mid",
    "Hwei": "mid", "Kassadin": "mid", "LeBlanc": "mid",
    "Lissandra": "mid", "Lux": "mid", "Malzahar": "mid", "Mel": "mid",
    "Naafiri": "mid", "Orianna": "mid", "Qiyana": "mid", "Ryze": "mid",
    "Swain": "mid", "Sylas": "mid", "Syndra": "mid", "Talon": "mid",
    "Twisted Fate": "mid", "Veigar": "mid", "Vex": "mid",
    "Viktor": "mid", "Vladimir": "mid", "Yasuo": "mid", "Yone": "mid",
    "Xerath": "mid", "Zed": "mid", "Ziggs": "mid", "Zoe": "mid",
    "Locke": "mid",  # 2026 champion, AP mid assassin (Riot-confirmed)
    # ADC
    "Aphelios": "adc", "Ashe": "adc", "Caitlyn": "adc", "Draven": "adc",
    "Ezreal": "adc", "Jhin": "adc", "Jinx": "adc", "Kai'Sa": "adc",
    "Kalista": "adc", "Kog'Maw": "adc", "Lucian": "adc",
    "Miss Fortune": "adc", "Nilah": "adc", "Senna": "adc",
    "Sivir": "adc", "Smolder": "adc", "Tristana": "adc",
    "Twitch": "adc", "Varus": "adc", "Vayne": "adc", "Xayah": "adc",
    "Yunara": "adc", "Zeri": "adc",
    # Support
    "Alistar": "support", "Bard": "support", "Blitzcrank": "support",
    "Braum": "support", "Janna": "support", "Karma": "support",
    "Leona": "support", "Lulu": "support", "Milio": "support",
    "Morgana": "support", "Nami": "support", "Nautilus": "support",
    "Neeko": "support", "Pyke": "support", "Rakan": "support",
    "Renata Glasc": "support", "Seraphine": "support", "Sona": "support",
    "Soraka": "support", "Taric": "support", "Thresh": "support",
    "Yuumi": "support", "Zilean": "support", "Zyra": "support",
}

# Champions that can flex into jungle in pro play even though their
# primary role is elsewhere. Used only as a fallback when a team has no
# primary-role jungler in a game (rare); the game is otherwise skipped
# for jungle-route purposes and counted.
JUNGLE_FLEX: frozenset[str] = frozenset({
    "Gragas", "Pantheon", "Poppy", "Maokai", "Zyra", "Morgana",
    "Brand", "Karthus", "Naafiri", "Sett", "Shen", "Volibear", "Zaahen",
})


def role_of(champion_name: str) -> str:
    """Primary role for a champion name, or "unknown" when unmapped."""
    return CHAMPION_ROLE.get(champion_name, "unknown")
