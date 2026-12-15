#!/usr/bin/env python3
"""Measure how much the per-student correction factor improves the saved model.

Replays each held-out student's semester in due-date order. Every assignment is
predicted with a factor learned only from that student's earlier assignments.

Caveat: the synthetic generator gives each student a speed multiplier by design,
so this shows that the method recovers a known effect. It is not evidence that
real students vary this way.

Usage: python ml/src/evaluate_personalization.py
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import pandas as pd

from ml.src.features import TARGET
from ml.src.personalize import DEFAULT_K, correction_factor, personalize
from ml.src.predict import predict_hours
from ml.src.train import GROUP, MODEL_DIR, load_data, split_by_student

RESULTS_PATH = MODEL_DIR / "personalization_results.csv"
K_VALUES = (0, 1, 3, 5, 10)
ENOUGH_HISTORY = 5  # earlier assignments needed for the "5+" rows of the k sweep
HISTORY_BUCKETS = (  # label, fewest and most earlier assignments
    ("0", 0, 0),
    ("1-2", 1, 2),
    ("3-4", 3, 4),
    ("5-9", 5, 9),
    ("10+", 10, float("inf")),
)


def load_test_predictions():
    """Return the held-out students' rows with the saved model's estimate in `base`."""
    _, test = split_by_student(load_data())
    test["base"] = [predict_hours(row) for row in test.to_dict("records")]
    return test


def replay(test, k=DEFAULT_K):
    """Add `prior` (earlier assignment count) and `personalized` (hours) columns."""
    students = []
    # ISO dates sort correctly as text. A stable sort keeps file order for ties.
    for _, student in test.sort_values("due_date", kind="stable").groupby(GROUP):
        history, personalized = [], []
        for base, actual in zip(student["base"], student[TARGET]):
            personalized.append(personalize(base, correction_factor(history, k=k)))
            history.append((base, actual))
        students.append(student.assign(prior=range(len(student)), personalized=personalized))
    return pd.concat(students)


def _summarize(rows, table, k, prior_label):
    return {
        "table": table,
        "k": k,
        "prior_assignments": prior_label,
        "rows": len(rows),
        "base_mae": (rows["base"] - rows[TARGET]).abs().mean(),
        "personalized_mae": (rows["personalized"] - rows[TARGET]).abs().mean(),
    }


def k_sweep(test):
    """MAE for each k, over all rows and over rows with enough history."""
    rows = []
    for k in K_VALUES:
        replayed = replay(test, k)
        experienced = replayed[replayed["prior"] >= ENOUGH_HISTORY]
        rows.append(_summarize(replayed, "k_sweep", k, "all"))
        rows.append(_summarize(experienced, "k_sweep", k, f"{ENOUGH_HISTORY}+"))
    return pd.DataFrame(rows)


def mae_by_history(test, k=DEFAULT_K):
    """MAE bucketed by how many earlier assignments the student had."""
    replayed = replay(test, k)
    return pd.DataFrame([
        _summarize(replayed[replayed["prior"].between(low, high)], "by_history", k, label)
        for label, low, high in HISTORY_BUCKETS
    ])


def main():
    test = load_test_predictions()
    sweep, by_history = k_sweep(test), mae_by_history(test)
    pd.concat([sweep, by_history]).to_csv(RESULTS_PATH, index=False, float_format="%.4f")

    print(f"Held-out students: {test[GROUP].nunique()}, assignments: {len(test)}")
    for title, table in (("MAE (hours) by k", sweep),
                         (f"MAE (hours) by earlier assignments, k={DEFAULT_K:g}", by_history)):
        print(f"\n{title}")
        print(table.drop(columns="table").round(3).to_string(index=False))
    print(f"\nSaved results to {RESULTS_PATH}")


if __name__ == "__main__":
    main()
