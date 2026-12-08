# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Zuhal Karadavut

"""Checks forecasts against the measured end of life, by life share and by fixed discharge count.

The summary table is the two straight lines only. A quadratic on the same known
discharges is reported separately: it can miss the threshold, and folding that
into the table would drop the published averages.
"""

from __future__ import annotations

from dataclasses import dataclass
from statistics import mean

from .data import Cell
from .fade import METHODS, MIN_KNOWN, RECENT_WINDOW, predict, quadratic_crossing, quadratic_history

# Share of the measured life that is treated as already known (retrospective comparison across cell lifetimes).
SHARES = (0.4, 0.5, 0.6, 0.7, 0.8, 0.9)

# Fixed discharge checkpoints (prospective online evaluation without conditioning on future end_of_life).
DISCHARGE_CHECKPOINTS = (30, 40, 50, 60, 75, 90)


@dataclass(frozen=True)
class BacktestRow:
    cell: str
    share: float
    known: int
    measured_end_of_life: int
    method: str
    predicted_end_of_life: int | None
    error: int | None


@dataclass(frozen=True)
class BacktestSummary:
    share: float
    method: str
    label: str
    mean_absolute_error: float | None  # None when a method gave no prediction for some cell
    cells_without_prediction: int


@dataclass(frozen=True)
class FixedDischargeRow:
    cell: str
    known: int
    measured_end_of_life: int
    method: str
    predicted_end_of_life: int | None
    error: int | None


@dataclass(frozen=True)
class FixedDischargeSummary:
    known: int
    method: str
    label: str
    active_cells: int
    mean_absolute_error: float | None
    cells_without_prediction: int


def known_at(share: float, end_of_life: int) -> int:
    """Discharges known at this share of life; never fewer than the recent-trend window.

    Uses Python's round-half-to-even so the backtest checkpoints and the page slider default
    (`defaultKnown` in frontend/src/app/app.ts) agree on odd lifetimes.
    """
    return max(round(share * end_of_life), RECENT_WINDOW, MIN_KNOWN)


def quadratic_end_of_life_errors(loaded: dict[str, Cell], share: float = 0.5) -> list[int | None]:
    """Signed end-of-life miss of a quadratic fit at this share of life, in `loaded` order.

    Predicted minus measured. None when the curve never reaches the threshold, or the
    cell has no measured end of life. The fit sees only the known prefix, the same
    discharges the whole-history line uses at this checkpoint.
    """
    errors: list[int | None] = []
    for cell in loaded.values():
        end_of_life = cell.end_of_life
        if end_of_life is None:
            errors.append(None)
            continue
        known = known_at(share, end_of_life)
        predicted = quadratic_crossing(quadratic_history(cell.capacity_ah[:known]), cell.threshold_ah, known)
        errors.append(None if predicted is None else predicted - end_of_life)
    return errors


def run(cells: dict[str, Cell]) -> list[BacktestRow]:
    rows: list[BacktestRow] = []
    for cell in cells.values():
        end_of_life = cell.end_of_life
        if end_of_life is None:
            continue
        for share in SHARES:
            known = known_at(share, end_of_life)
            for prediction in predict(cell.capacity_ah, known, cell.threshold_ah, end_of_life):
                rows.append(
                    BacktestRow(
                        cell.id,
                        share,
                        known,
                        end_of_life,
                        prediction.method,
                        prediction.predicted_end_of_life,
                        prediction.error,
                    )
                )
    return rows


def summarise(rows: list[BacktestRow]) -> list[BacktestSummary]:
    summaries: list[BacktestSummary] = []
    for share in SHARES:
        for method in METHODS:
            errors = [row.error for row in rows if row.share == share and row.method == method.key]
            valid = [abs(error) for error in errors if error is not None]
            missing = len(errors) - len(valid)
            average = None if missing or not valid else round(mean(valid), 1)
            summaries.append(BacktestSummary(share, method.key, method.label, average, missing))
    return summaries


def run_at_discharges(
    cells: dict[str, Cell], checkpoints: tuple[int, ...] = DISCHARGE_CHECKPOINTS
) -> list[FixedDischargeRow]:
    """Evaluate forecasts at fixed discharge counts on cells that have not yet reached end of life."""
    rows: list[FixedDischargeRow] = []
    for cell in cells.values():
        end_of_life = cell.end_of_life
        if end_of_life is None:
            continue
        for known in checkpoints:
            if known >= end_of_life or known > len(cell.capacity_ah):
                continue
            for prediction in predict(cell.capacity_ah, known, cell.threshold_ah, end_of_life):
                rows.append(
                    FixedDischargeRow(
                        cell.id,
                        known,
                        end_of_life,
                        prediction.method,
                        prediction.predicted_end_of_life,
                        prediction.error,
                    )
                )
    return rows


def summarise_at_discharges(
    rows: list[FixedDischargeRow], checkpoints: tuple[int, ...] = DISCHARGE_CHECKPOINTS
) -> list[FixedDischargeSummary]:
    summaries: list[FixedDischargeSummary] = []
    for known in checkpoints:
        for method in METHODS:
            matching = [row for row in rows if row.known == known and row.method == method.key]
            valid = [abs(row.error) for row in matching if row.error is not None]
            missing = len(matching) - len(valid)
            average = None if missing or not valid else round(mean(valid), 1)
            summaries.append(FixedDischargeSummary(known, method.key, method.label, len(matching), average, missing))
    return summaries
