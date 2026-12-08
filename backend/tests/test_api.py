# SPDX-License-Identifier: Apache-2.0
# Copyright (c) 2026 Zuhal Karadavut

import re
from pathlib import Path

from fastapi.testclient import TestClient

from app.backtest import quadratic_end_of_life_errors
from app.data import cells
from app.fade import RECENT_WINDOW
from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/api/health").json() == {"status": "ok"}


def test_cells_lists_the_four_study_cells():
    body = client.get("/api/cells").json()
    assert [cell["id"] for cell in body] == ["B0005", "B0006", "B0007", "B0018"]
    first = body[0]
    assert first["threshold_ah"] == round(0.8 * first["first_capacity_ah"], 5)
    assert first["end_of_life"] is not None
    assert first["recent_window"] == RECENT_WINDOW


def test_frontend_source_does_not_hard_code_the_recent_window():
    """Frontend source must not contain a literal recent window of 30."""
    root = Path(__file__).resolve().parents[2] / "frontend" / "src"
    sources = list(root.rglob("*.ts"))
    assert sources
    constant = re.compile(r"\bRECENT_WINDOW\s*=")
    literal = re.compile(r"(?:recent_window|recentWindow)\s*[:=]\s*30\b")
    for path in sources:
        text = path.read_text(encoding="utf-8")
        assert constant.search(text) is None, path
        if path.name.endswith(".spec.ts"):
            continue
        assert literal.search(text) is None, path
    app = (root / "app" / "app.ts").read_text(encoding="utf-8")
    assert re.search(r"\b30\b", app) is None


def test_cell_detail_has_one_measurement_per_discharge():
    body = client.get("/api/cells/B0005").json()
    assert len(body["capacity"]) == body["discharges"]
    assert body["capacity"][0] == {"discharge": 1, "capacity_ah": body["first_capacity_ah"]}


def test_unknown_cell_is_404():
    assert client.get("/api/cells/B9999").status_code == 404
    assert client.get("/api/cells/B9999/prediction", params={"known": 40}).status_code == 404


def test_prediction_returns_both_methods_with_errors():
    body = client.get("/api/cells/B0005/prediction", params={"known": 60}).json()
    assert body["known"] == 60
    assert [item["method"] for item in body["methods"]] == ["whole_history", "recent_trend"]
    for item in body["methods"]:
        assert item["slope"] < 0
        assert item["predicted_end_of_life"] > 60
        assert item["error"] == item["predicted_end_of_life"] - body["measured_end_of_life"]


def test_prediction_rejects_a_known_count_outside_the_data():
    assert client.get("/api/cells/B0005/prediction", params={"known": 3}).status_code == 422
    assert client.get("/api/cells/B0005/prediction", params={"known": 100000}).status_code == 422
    assert client.get("/api/cells/B0005/prediction").status_code == 422


def test_backtest_has_a_summary_line_per_share_and_method():
    body = client.get("/api/backtest").json()
    assert len(body["summary"]) == 6 * 2
    assert len(body["rows"]) == 4 * 6 * 2
    assert {item["method"] for item in body["summary"]} == {"whole_history", "recent_trend"}
    assert len(body["fixed_discharge_summary"]) == 6 * 2
    assert all(row["known"] < row["measured_end_of_life"] for row in body["fixed_discharge_rows"])
    assert body["quadratic_half_life_errors"] == quadratic_end_of_life_errors(cells())
