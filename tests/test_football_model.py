import sys
from pathlib import Path
import math

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import match_intelligence as mi


def sample_results():
    rows = []
    for i in range(40):
        rows.append({
            "date": f"2026-{(i % 12) + 1:02d}-{(i % 27) + 1:02d}",
            "competition": "Premier League",
            "home": "Home FC" if i % 2 == 0 else f"Team {i}",
            "away": "Away FC" if i % 2 == 0 else "Home FC",
            "homeGoals": str((i % 4) + (1 if i % 3 == 0 else 0)),
            "awayGoals": str(i % 3),
            "halfHome": str(i % 2),
            "halfAway": "0"
        })
    return rows


def test_goal_interval_allow_list():
    expected = {"1-3", "1-4", "1-5", "2-4", "2-5", "2-6", "3-5", "3-6"}
    assert set(mi.ALLOWED_GOAL_RANGES) == expected
    for value in expected:
        assert mi.market_matches("GOAL_INTERVAL", "goal range", value + " goals")
    for value in ("0-1", "1-2", "1-6", "2-7", "3-7"):
        assert not mi.market_matches("GOAL_INTERVAL", "goal range", value + " goals")


def test_no_handicap_market_in_catalog_or_matching():
    names = [name.lower() for _, name in mi.MARKETS]
    assert not any("handicap" in name or "spread" in name for name in names)
    assert not mi.market_matches("GOAL_INTERVAL", "asian handicap", "1-3")
    assert len(mi.MARKETS) >= 40


def test_poisson_dixon_coles_probabilities_are_valid():
    results = sample_results()
    context = mi.build_model_context(results)
    model = mi.goal_model("Home FC", "Away FC", results, "Premier League", context)
    assert model["modelVersion"] == "poisson-dixon-coles-v1"
    assert abs(sum(model["oneXTwo"].values()) - 1.0) < 1e-8
    assert abs(sum(model["halfFullTime"].values()) - 1.0) < 1e-8
    assert set(model["goalIntervals"]) == set(mi.ALLOWED_GOAL_RANGES)
    assert set(model["halfTime"]["goalIntervals"]) == set(mi.ALLOWED_GOAL_RANGES)
    assert set(model["secondHalf"]["goalIntervals"]) == set(mi.ALLOWED_GOAL_RANGES)
    assert abs(sum(model["halfTime"]["oneXTwo"].values()) - 1.0) < 1e-8
    assert abs(sum(model["secondHalf"]["oneXTwo"].values()) - 1.0) < 1e-8
    assert all(0.0 <= p <= 1.0 for p in model["goalIntervals"].values())
    assert abs(sum(model["homeGoals"].values()) - 1.0) < 1e-8
    assert abs(sum(model["awayGoals"].values()) - 1.0) < 1e-8
    assert model["expectedGoals"]["home"] > 0
    assert model["expectedGoals"]["away"] > 0


def test_goal_model_uses_league_priors_when_team_history_is_missing():
    context = mi.build_model_context(sample_results())
    model = mi.goal_model("Unknown Home", "Unknown Away", [], "Unknown League", context)
    assert abs(sum(model["oneXTwo"].values()) - 1.0) < 1e-8
    assert model["modelContext"]["leagueResults"] >= 0

def test_provider_team_aliases_match_same_club():
    assert mi.same_team("Sevilla", "Sevilla FC")
    assert mi.same_team("Málaga", "Malaga CF")
    assert mi.same_team("Man Utd", "Manchester United")
    assert mi.same_team("Athletic", "Athletic Club")
