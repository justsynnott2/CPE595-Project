"""Per-student correction of the study-time model's estimates.

The model gives every student the same estimate for the same assignment. This
module learns one multiplier per student from their completed assignments:

    r_i    = ln(actual_i) - ln(predicted_i)
    factor = exp(sum(r_i) / (n + k)), clamped to [lo, hi]

A factor of 0.8 means the student tends to need 80% of the model's estimate.

- Why log space: the errors are ratios. Taking twice as long and taking half as
  long are equally large misses, and in logs they cancel out. A plain average of
  hour differences would also let long projects drown out short readings.
- Why shrinkage: k acts as k extra assignments that the model got exactly right.
  With little data this pulls the factor toward 1.0, so one fluke cannot swing
  it. As n grows, the student's own history takes over.
- Why the clamp: mistyped hours (40 instead of 4) should never produce an absurd
  estimate, so the factor stays between half and double the model's estimate.

Always pass the base model's predictions, never personalized ones. Otherwise the
factor would be learned from estimates it had already corrected.
"""
import math

DEFAULT_K = 1.0
MIN_FACTOR = 0.5
MAX_FACTOR = 2.0
# Same as HOURS_STEP in predict.py. Repeated because importing predict.py would
# pull in pandas and joblib; test_personalize.py checks that the two match.
HOURS_STEP = 0.25


def _is_valid(pair):
    return all(hours is not None and hours > 0 for hours in pair)


def correction_factor(pairs, k=DEFAULT_K, lo=MIN_FACTOR, hi=MAX_FACTOR) -> float:
    """Return a student's multiplier from (predicted_hrs, actual_hrs) pairs.

    Pairs where either value is None or not positive are skipped. Returns
    exactly 1.0 when no valid pair is left.
    """
    log_ratios = [
        math.log(actual) - math.log(predicted)
        for predicted, actual in filter(_is_valid, pairs)
    ]
    if not log_ratios:
        return 1.0
    factor = math.exp(sum(log_ratios) / (len(log_ratios) + k))
    return min(hi, max(lo, factor))


def personalize(predicted_hrs, factor) -> float | None:
    """Scale an estimate by factor, rounded to 0.25 with a minimum of 0.25."""
    if predicted_hrs is None:
        return None
    hours = predicted_hrs * factor
    return float(max(HOURS_STEP, round(hours / HOURS_STEP) * HOURS_STEP))
