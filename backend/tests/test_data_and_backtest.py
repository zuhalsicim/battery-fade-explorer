# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Zuhal Karadavut

from app import backtest
from app.backtest import quadratic_end_of_life_errors
from app.data import STUDY_CELLS, Cell, cells, read_cells
from app.fade import METHODS, RECENT_WINDOW


def test_the_four_study_cells_are_loaded_in_order():
    loaded = cells()
    assert tuple(loaded) == STUDY_CELLS
    assert all(len(cell.capacity_ah) > 100 for cell in loaded.values())


def test_threshold_is_80_percent_of_the_first_capacity():
    cell = Cell("X", (2.0, 1.9, 1.7, 1.6, 1.5))
    assert cell.threshold_ah == 1.6
    assert cell.end_of_life == 4  # the first discharge at or below 1.6 Ah


def test_end_of_life_is_none_for_a_cell_that_never_gets_there():
    assert Cell("X", (2.0, 1.9, 1.8)).end_of_life is None


def test_quadratic_miss_is_none_when_the_cell_has_no_end_of_life():
    unworn = Cell("UNWORN", tuple(2.0 - 0.001 * step for step in range(40)))
    assert unworn.end_of_life is None
    assert quadratic_end_of_life_errors({"UNWORN": unworn}) == [None]


def test_every_study_cell_reaches_its_end_of_life_in_the_data():
    for cell in cells().values():
        assert cell.end_of_life is not None
        assert cell.end_of_life < len(cell.capacity_ah)


def test_read_cells_skips_cells_that_were_not_asked_for(tmp_path):
    table = tmp_path / "capacity.csv"
    table.write_text(
        "cell,discharge,capacity_ah,ambient_temp_c\nA,1,2.0,24\nB,1,1.9,24\nA,2,1.8,24\n", encoding="utf-8"
    )
    loaded = read_cells(table, wanted=("A",))
    assert list(loaded) == ["A"]
    assert loaded["A"].capacity_ah == (2.0, 1.8)


def test_backtest_has_one_row_per_cell_share_and_method():
    rows = backtest.run(cells())
    assert len(rows) == len(STUDY_CELLS) * len(backtest.SHARES) * len(METHODS)
    assert all(row.known >= RECENT_WINDOW for row in rows)
    assert all(row.known < row.measured_end_of_life for row in rows)


def test_half_life_known_discharges_use_round_half_to_even_and_match_published_means():
    loaded = cells()
    expected_known = {"B0005": 50, "B0006": 30, "B0007": 62, "B0018": 38}
    actual_known = {
        cell_id: backtest.known_at(0.5, cell.end_of_life)
        for cell_id, cell in loaded.items()
        if cell.end_of_life is not None
    }
    assert actual_known == expected_known

    half_life_rows = [row for row in backtest.run(loaded) if row.share == 0.5]
    for row in half_life_rows:
        assert row.known == expected_known[row.cell]

    by_method = {
        method: {row.cell: abs(row.error) for row in half_life_rows if row.method == method and row.error is not None}
        for method in ("whole_history", "recent_trend")
    }
    assert by_method["whole_history"] == {"B0005": 128, "B0006": 11, "B0007": 38, "B0018": 11}
    assert by_method["recent_trend"] == {"B0005": 25, "B0006": 2, "B0007": 12, "B0018": 15}


def test_backtest_summary_averages_absolute_errors():
    rows = [
        backtest.BacktestRow("A", 0.5, 30, 100, "whole_history", 110, 10),
        backtest.BacktestRow("B", 0.5, 30, 80, "whole_history", 60, -20),
        backtest.BacktestRow("A", 0.5, 30, 100, "recent_trend", None, None),
        backtest.BacktestRow("B", 0.5, 30, 80, "recent_trend", 82, 2),
    ]
    summary = {(item.share, item.method): item for item in backtest.summarise(rows)}
    assert summary[(0.5, "whole_history")].mean_absolute_error == 15.0
    assert summary[(0.5, "recent_trend")].mean_absolute_error is None
    assert summary[(0.5, "recent_trend")].cells_without_prediction == 1


def test_late_in_life_both_methods_are_close_on_the_real_cells():
    """With 90 % of the life known, neither method should be far off on these four cells."""
    summary = backtest.summarise(backtest.run(cells()))
    late = [item for item in summary if item.share == 0.9]
    assert all(item.mean_absolute_error is not None and item.mean_absolute_error < 15 for item in late)


def test_fixed_discharge_backtest_evaluates_only_cells_still_alive():
    loaded = {
        **cells(),
        "UNWORN": Cell("UNWORN", (2.0,) * 40),
    }
    rows = backtest.run_at_discharges(loaded)
    assert all(row.known < row.measured_end_of_life for row in rows)
    assert all(row.cell != "UNWORN" for row in rows)
    summaries = {(item.known, item.method): item for item in backtest.summarise_at_discharges(rows)}
    # At 30 discharges all 4 study cells (EOL 61..124) are still active; at 90 only the 2 longer-lived cells remain.
    assert summaries[(30, "recent_trend")].active_cells == 4
    assert summaries[(90, "recent_trend")].active_cells == 2
    empty = backtest.summarise_at_discharges([], checkpoints=(200,))
    assert all(item.active_cells == 0 and item.mean_absolute_error is None for item in empty)
