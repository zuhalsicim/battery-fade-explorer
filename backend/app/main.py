# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2026 Zuhal Karadavut

"""HTTP interface: cells, their capacity curves, predictions and the backtest."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import backtest
from .data import Cell, cells
from .fade import MIN_KNOWN, RECENT_WINDOW, predict

app = FastAPI(title="Battery fade explorer", version="0.1.0")

# The Angular development server runs on another port and calls this API from the browser.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:4200"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


class CellSummary(BaseModel):
    id: str
    discharges: int
    first_capacity_ah: float
    threshold_ah: float
    end_of_life: int | None
    min_known: int
    recent_window: int


class Measurement(BaseModel):
    discharge: int
    capacity_ah: float


class CellDetail(CellSummary):
    capacity: list[Measurement]


class MethodPrediction(BaseModel):
    method: str
    label: str
    intercept: float
    slope: float
    predicted_end_of_life: int | None
    error: int | None


class PredictionResponse(BaseModel):
    cell: str
    known: int
    threshold_ah: float
    measured_end_of_life: int | None
    methods: list[MethodPrediction]


class BacktestRow(BaseModel):
    cell: str
    share: float
    known: int
    measured_end_of_life: int
    method: str
    predicted_end_of_life: int | None
    error: int | None


class BacktestSummary(BaseModel):
    share: float
    method: str
    label: str
    mean_absolute_error: float | None
    cells_without_prediction: int


class FixedDischargeRow(BaseModel):
    cell: str
    known: int
    measured_end_of_life: int
    method: str
    predicted_end_of_life: int | None
    error: int | None


class FixedDischargeSummary(BaseModel):
    known: int
    method: str
    label: str
    active_cells: int
    mean_absolute_error: float | None
    cells_without_prediction: int


class BacktestResponse(BaseModel):
    summary: list[BacktestSummary]
    rows: list[BacktestRow]
    fixed_discharge_summary: list[FixedDischargeSummary]
    fixed_discharge_rows: list[FixedDischargeRow]
    # Signed end-of-life miss of a quadratic fit at half the life, study-cell order.
    # Null when that curve never reaches the threshold.
    quadratic_half_life_errors: list[int | None]


def summary_of(cell: Cell) -> dict[str, Any]:
    discharges = len(cell.capacity_ah)
    first_capacity_ah = cell.capacity_ah[0]
    min_known = MIN_KNOWN
    recent_window = RECENT_WINDOW
    return {
        "id": cell.id,
        "discharges": discharges,
        "first_capacity_ah": first_capacity_ah,
        "threshold_ah": cell.threshold_ah,
        "end_of_life": cell.end_of_life,
        "min_known": min_known,
        "recent_window": recent_window,
    }


def cell_or_404(cell_id: str) -> Cell:
    cell = cells().get(cell_id)
    if cell is None:
        raise HTTPException(status_code=404, detail=f"Unknown cell {cell_id}")
    return cell


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/cells", response_model=list[CellSummary])
def list_cells() -> list[dict[str, Any]]:
    return [summary_of(cell) for cell in cells().values()]


@app.get("/api/cells/{cell_id}", response_model=CellDetail)
def get_cell(cell_id: str) -> dict[str, Any]:
    cell = cell_or_404(cell_id)
    capacity = [{"discharge": number, "capacity_ah": value} for number, value in enumerate(cell.capacity_ah, start=1)]
    return {**summary_of(cell), "capacity": capacity}


@app.get("/api/cells/{cell_id}/prediction", response_model=PredictionResponse)
def get_prediction(
    cell_id: str, known: int = Query(..., description="How many discharges count as known")
) -> dict[str, Any]:
    cell = cell_or_404(cell_id)
    try:
        predictions = predict(cell.capacity_ah, known, cell.threshold_ah, cell.end_of_life)
    except ValueError as problem:
        raise HTTPException(status_code=422, detail=str(problem)) from problem
    methods = [
        {
            "method": prediction.method,
            "label": prediction.label,
            "intercept": prediction.line.intercept,
            "slope": prediction.line.slope,
            "predicted_end_of_life": prediction.predicted_end_of_life,
            "error": prediction.error,
        }
        for prediction in predictions
    ]
    return {
        "cell": cell.id,
        "known": known,
        "threshold_ah": cell.threshold_ah,
        "measured_end_of_life": cell.end_of_life,
        "methods": methods,
    }


@app.get("/api/backtest", response_model=BacktestResponse)
def get_backtest() -> dict[str, Any]:
    loaded = cells()
    rows = backtest.run(loaded)
    fixed_rows = backtest.run_at_discharges(loaded)
    summary = [backtest.summary_row(item) for item in backtest.summarise(rows)]
    fixed_discharge_summary = [
        backtest.fixed_summary_row(item) for item in backtest.summarise_at_discharges(fixed_rows)
    ]
    fixed_discharge_rows = [vars(row) for row in fixed_rows]
    quadratic_half_life_errors = backtest.quadratic_end_of_life_errors(loaded)
    return {
        "summary": summary,
        "rows": [vars(row) for row in rows],
        "fixed_discharge_summary": fixed_discharge_summary,
        "fixed_discharge_rows": fixed_discharge_rows,
        "quadratic_half_life_errors": quadratic_half_life_errors,
    }
