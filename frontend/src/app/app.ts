// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Zuhal Karadavut

import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, debounceTime, switchMap } from 'rxjs';

import { BacktestTable } from './backtest-table';
import { Backtest, BatteryApi, CellDetail, CellSummary, Prediction } from './battery-api';
import { CellPicker } from './cell-picker';
import { FadeChart } from './fade-chart';
import { ResultPanel } from './result-panel';

@Component({
  selector: 'app-root',
  imports: [CellPicker, FadeChart, ResultPanel, BacktestTable],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly api = inject(BatteryApi);
  private readonly predictionRequests = new Subject<{ cellId: string; known: number }>();

  protected readonly cells = signal<CellSummary[]>([]);
  protected readonly selectedId = signal('');
  protected readonly cell = signal<CellDetail | null>(null);
  protected readonly known = signal(0);
  protected readonly prediction = signal<Prediction | null>(null);
  protected readonly backtest = signal<Backtest | null>(null);
  protected readonly apiFailed = signal(false);

  protected readonly sliderMax = computed(() => {
    const cell = this.cell();
    return cell === null ? 0 : maxKnown(cell);
  });

  constructor() {
    this.api.cells().subscribe({
      next: (cells) => {
        this.cells.set(cells);
        if (cells.length > 0) {
          this.selectCell(cells[0].id);
        }
      },
      error: () => this.apiFailed.set(true),
    });

    this.api.backtest().subscribe({
      next: (backtest) => this.backtest.set(backtest),
      error: () => this.apiFailed.set(true),
    });

    // While the slider moves, wait until it rests for a moment, then ask once.
    // switchMap drops the answer to an older question when a newer one goes out.
    this.predictionRequests
      .pipe(
        debounceTime(150),
        switchMap(({ cellId, known }) =>
          this.api.prediction(cellId, known).pipe(
            // Caught in here so that one failed request does not end the outer stream.
            catchError(() => {
              this.apiFailed.set(true);
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((prediction) => {
        if (prediction.cell === this.selectedId()) {
          this.prediction.set(prediction);
        }
      });
  }

  protected selectCell(id: string): void {
    this.selectedId.set(id);
    this.api.cell(id).subscribe({
      next: (cell) => {
        // Another cell may have been picked while this one was loading.
        if (cell.id !== this.selectedId()) {
          return;
        }
        this.cell.set(cell);
        this.prediction.set(null);
        this.setKnown(defaultKnown(cell));
      },
      error: () => this.apiFailed.set(true),
    });
  }

  protected setKnown(known: number): void {
    const cell = this.cell();
    if (cell === null) {
      return;
    }
    this.known.set(known);
    this.predictionRequests.next({ cellId: cell.id, known });
  }
}

/** Past the measured end of life there is nothing left to forecast, so the slider stops just before it. */
function maxKnown(cell: CellSummary): number {
  return cell.end_of_life === null ? cell.discharges : cell.end_of_life - 1;
}

/** Round to the nearest integer, breaking half-way ties to the even integer (matches Python's round). */
export function roundHalfToEven(value: number): number {
  const floor = Math.floor(value);
  const fraction = value - floor;
  if (fraction > 0.5) {
    return floor + 1;
  }
  if (fraction < 0.5) {
    return floor;
  }
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Default half-life discharge for the slider; matches backend/app/backtest.py known_at(0.5, life). */
export function defaultKnown(cell: CellSummary): number {
  const life = cell.end_of_life ?? cell.discharges;
  const halfOfLife = Math.max(cell.recent_window, cell.min_known, roundHalfToEven(0.5 * life));
  return Math.min(halfOfLife, maxKnown(cell));
}
