import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import learning_engine as le


def test_settle_previous_model_prediction_into_learning_samples():
    previous = {
        "2026-12-06|Home FC|Away FC": {
            "model": {
                "oneXTwo": {"home": 0.6, "draw": 0.2, "away": 0.2},
                "btts": {"yes": 0.55, "no": 0.45},
                "goalIntervals": {"1-3": 0.7}
            }
        }
    }
    results = {
        ("2026-12-06", "home fc", "away fc"): {
            "date": "2026-12-06", "home": "Home FC", "away": "Away FC",
            "homeGoals": "2", "awayGoals": "1"
        }
    }
    samples = []
    added = le._settle_one(previous, results, samples, set())
    assert added == 6
    assert any(x["family"] == "ft_1x2_home" and x["hit"] == 1 for x in samples)
    assert any(x["family"] == "ft_btts_yes" and x["hit"] == 1 for x in samples)
    assert any(x["family"] == "ft_interval_1-3" and x["hit"] == 1 for x in samples)


def test_calibration_waits_for_minimum_sample_and_shrinks_toward_observed_rate():
    samples = [{"family": "ft_btts_yes", "p": 0.8, "hit": 0, "fixture": str(i), "date": "2026-12-01"} for i in range(30)]
    calibration = le.build_calibration(samples)
    adjusted = le.calibrate(0.8, "ft_btts_yes", calibration)
    assert abs(adjusted - 0.52) < 1e-8
    small = le.build_calibration(samples[:10])
    assert le.calibrate(0.8, "ft_btts_yes", small) == 0.8


def test_calibration_preserves_probability_distribution_sums():
    samples = []
    for family, p, hit in [
        ("ft_1x2_home", 0.6, 1), ("ft_1x2_draw", 0.2, 0), ("ft_1x2_away", 0.2, 0)
    ]:
        samples.extend([{"family": family, "p": p, "hit": hit, "fixture": f"{family}-{i}", "date": "2026-12-01"} for i in range(30)])
    calibration = le.build_calibration(samples)
    model = {
        "oneXTwo": {"home": 0.6, "draw": 0.2, "away": 0.2},
        "doubleChance": {"1X": 0.8, "12": 0.8, "X2": 0.4},
        "goalIntervals": {"1-3": 0.7}
    }
    calibrated = le.apply_model_calibration(model, calibration)
    assert abs(sum(calibrated["oneXTwo"].values()) - 1.0) < 1e-8
    assert abs(calibrated["doubleChance"]["1X"] - calibrated["oneXTwo"]["home"] - calibrated["oneXTwo"]["draw"]) < 1e-8

def test_calibration_ignores_stale_samples_older_than_one_year():
    stale = [{"family": "ft_btts_yes", "p": 0.8, "hit": 1, "fixture": "old", "date": "2024-01-01"}]
    assert le.build_calibration(stale)["sampleCount"] == 0
