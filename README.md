# Battery fade explorer

[![CI](https://github.com/zuhalsicim/battery-fade-explorer/actions/workflows/ci.yml/badge.svg)](https://github.com/zuhalsicim/battery-fade-explorer/actions/workflows/ci.yml)

How early can you tell when a battery cell is worn out? On these four NASA cells, at about half of its life. With half the life known, a straight line through the last 30 discharges is 13.5 discharges off on average, against 47 for a line through the whole history. A quadratic through those same known discharges is an additional model and is 18 discharges off on average where the curve reaches the threshold; it never does for B0006, so 18 does not replace 13.5 or 47. With 40 % known, both are more than 65 discharges off. The cells lasted 61 to 124 discharges. The table under [What came out](#what-came-out) comes from [`backend/app/backtest.py`](backend/app/backtest.py), and a test checks it against the data in [CI](https://github.com/zuhalsicim/battery-fade-explorer/actions/workflows/ci.yml) on every push.

To reproduce: `cd backend`, `pip install -r requirements-dev.txt`, `pytest`; the running API returns the same table at `GET /api/backtest` (see [Run it](#run-it)).

This project takes four lithium-ion cells that NASA aged in the lab until they wore out. For each cell it makes two simple forecasts of the discharge at which the cell falls to 80 % of its first capacity, and checks every forecast against what was really measured. A battery either ages the way the forecast said or it does not, so the answer can be checked.

- **Backend:** Python, FastAPI, NumPy, tested with pytest
- **Frontend:** Angular, TypeScript, Apache ECharts
- **Data:** NASA Prognostics Center of Excellence, Li-ion Battery Aging Datasets

![The page: one cell with both forecasts against the measured capacity, and the average errors](docs/screenshot.png)

## What you can do with it

- Pick one of the four cells.
- Move a slider to say how many discharges count as known.
- See the measured capacity, both forecast lines, the 80 % threshold, and where each forecast and the measurement put the end of life.
- Read in a table how far off each forecast is on average, depending on how much of the cell's life is known.

## The two forecasts

Both draw a straight line through the capacity values that are already known and follow it down to the threshold. They differ in which values they trust.

| Forecast | How the line is fitted | Idea behind it |
|---|---|---|
| Whole history | Least squares through every known discharge | Use all the data there is |
| Recent trend | Through the last 30 known discharges; the slope is the median of the slopes between all pairs of points (Theil-Sen) | A cell does not age at the same speed all its life, and the median is not thrown by single outliers |

The code is in [`backend/app/fade.py`](backend/app/fade.py).

## What came out

Mean absolute error in discharges over the four cells. "Share of life known" means: the forecast was made with that share of the measured life already seen. Half-way shares round to the nearest even discharge (at 50 %: 50 for B0005, 30 for B0006, 62 for B0007 and 38 for B0018), matching the slider default when a cell opens.

| Share of life known | Whole history | Recent trend |
|---|---|---|
| 40 % | 86.0 | 65.5 |
| 50 % | 47.0 | 13.5 |
| 60 % | 25.8 | 15.0 |
| 70 % | 13.5 | 10.5 |
| 80 % | 10.5 | 18.5 |
| 90 % | 7.8 | 3.0 |

For comparison: the four cells reached their end of life after 61, 75, 101 and 124 discharges.

What I take from it:

- **Early forecasts fail when the fade speeds up.** Cells B0005 and B0007 lose capacity slowly at first and faster later. With 40 % of the life known, both forecasts put the end of B0005 more than 230 discharges too late.
- **From half the life on, the recent trend is usually closer.** It follows the speed the cell has now, not the speed it had at the start.
- **A short window has its own weakness.** A cell recovers some capacity after a rest. Cell B0018 does that around discharge 50 to 60, and at 80 % of its life the recent trend is thrown by it while the whole history is not. That is why the recent trend looks worse in that one row.
- **Four cells are not a statistic.** The table shows how these two methods behave on these four cells and nothing more.

## Run it

You need Python 3.12 or newer and Node 22 or newer.

Backend, from the `backend` folder:

```
python -m venv .venv
.venv\Scripts\activate          (Linux and macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```

The API then answers at `http://localhost:8000/api/cells`, and its description is at `http://localhost:8000/docs`.

Frontend, from the `frontend` folder, in a second terminal:

```
npm install
npm start
```

Then open `http://localhost:4200`. The development server passes every call to `/api` on to the backend.

Tests:

```
cd backend   && pytest
cd frontend  && npm run test:ci
```

Both run on every push through GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

## The API

| Call | Answer |
|---|---|
| `GET /api/cells` | The four cells with number of discharges, first capacity, threshold and measured end of life |
| `GET /api/cells/{id}` | The same, plus the capacity of every discharge |
| `GET /api/cells/{id}/prediction?known=60` | Both forecasts made from the first 60 discharges, each with its line, the forecast end of life and the error |
| `GET /api/backtest` | Every forecast at 40 % to 90 % of each cell's life, the averages in the table above, and `quadratic_half_life_errors` |

## The data

Source: B. Saha and K. Goebel (2007), "Battery Data Set", NASA Prognostics Data Repository, NASA Ames Research Center, Moffett Field, CA. The archive is "5. Battery Data Set.zip" (200 MB) in NASA's public data store.

The archive is not in this repository. [`scripts/prepare_data.py`](scripts/prepare_data.py) reads it and writes one row per discharge into [`backend/data/capacity.csv`](backend/data/capacity.csv) (57 KB), which is in the repository:

```
python scripts/prepare_data.py data/raw/nasa/battery_data_set.zip backend/data/capacity.csv
```

The archive has 34 cells. The project uses four of them: B0005, B0006, B0007 and B0018. These were aged at room temperature with the same discharge until they wore out, so their curves can be compared. The other cells were run at other temperatures and loads, and several have aborted runs with a capacity of zero.

## Layout

```
backend/app/data.py       loads the capacity table, defines threshold and end of life
backend/app/fade.py       the two straight-line forecasts and the quadratic fit
backend/app/backtest.py   checks the forecasts at several points of a cell's life
backend/app/main.py       the HTTP interface
backend/tests/            unit tests and API tests
frontend/src/app/         the Angular page: cell picker, chart, results, backtest table
scripts/prepare_data.py   NASA archive to capacity table
```

## Limits

- A straight line is not a model of how a battery ages. It is the simplest thing that can be checked, which is why the page draws one. A quadratic through the same known discharges is an additional model, reported above; it is not fitted in place of either straight line. When that curve never reaches the threshold there is no end of life to score, so its average is not a four-cell figure and does not replace 13.5 or 47.
- Conditioning on "share of life known" aligns cells of different lifetimes (`61` to `124` discharges) retrospectively using `end_of_life`; `GET /api/backtest` also exposes prospective fixed-discharge checkpoints (`30` to `90` discharges, `fixed_discharge_summary`) evaluated only on cells still above threshold at that cycle.
- The end of life is set at 80 % of the first measured capacity. Other definitions give other numbers.
- All four cells come from one test series at one temperature.

## License

The code is under the Apache-2.0 license ([LICENSE](LICENSE)). The measurements are NASA's; see "The data" above.

**Author:** [Zuhal Karadavut (Zuhal Sicim · @zuhalsicim)](https://zuhalsicimkaradavut.com)
