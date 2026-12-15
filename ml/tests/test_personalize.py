"""Tests for the per-student correction factor."""
import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from ml.src import personalize as personalize_module
from ml.src import predict
from ml.src.personalize import correction_factor, personalize


def test_no_data_returns_exactly_one():
    assert correction_factor([]) == 1.0
    assert correction_factor([], k=0) == 1.0


def test_invalid_pairs_are_skipped():
    invalid = [(None, 2.0), (2.0, None), (0, 2.0), (2.0, 0), (-1.0, 2.0), (2.0, -1.0)]
    assert correction_factor(invalid) == 1.0
    assert correction_factor([*invalid, (4.0, 3.0)]) == correction_factor([(4.0, 3.0)])


def test_two_pairs_match_the_hand_computed_value():
    # Ratios 1/2 and 1/4 multiply to 1/8, and n + k = 3, so the factor is the
    # cube root of 1/8. With k=0 it is the geometric mean, sqrt(1/8).
    pairs = [(4.0, 2.0), (8.0, 2.0)]
    assert correction_factor(pairs, k=1) == pytest.approx(0.5)
    assert correction_factor(pairs, k=0, lo=0.1) == pytest.approx(math.sqrt(1 / 8))


def test_larger_k_pulls_the_factor_toward_one():
    pairs = [(4.0, 3.0)]
    factors = [correction_factor(pairs, k=k) for k in (0, 1, 5)]
    assert factors == sorted(factors)
    assert factors[-1] < 1.0


def test_factor_is_clamped():
    assert correction_factor([(1.0, 100.0)]) == 2.0
    assert correction_factor([(100.0, 1.0)]) == 0.5
    assert correction_factor([(1.0, 100.0)], hi=3.0) == 3.0


def test_personalize_rounds_to_quarter_hours_with_a_minimum():
    assert personalize(6.0, 0.72) == 4.25  # 4.32
    assert personalize(5.0, 1.0) == 5.0
    assert personalize(0.25, 0.5) == 0.25


def test_personalize_passes_none_through():
    assert personalize(None, 0.8) is None


def test_rounding_step_matches_the_model():
    assert personalize_module.HOURS_STEP == predict.HOURS_STEP
