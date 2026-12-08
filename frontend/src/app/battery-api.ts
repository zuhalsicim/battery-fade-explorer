// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Zuhal Karadavut

import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

// The field names are the ones the backend sends (backend/app/main.py).

export interface CellSummary {
  id: string;
  discharges: number;
  first_capacity_ah: number;
  threshold_ah: number;
  end_of_life: number | null;
  min_known: number;
  /** Recent-trend window, copied from the backend constant. The slider default uses this. */
  recent_window: number;
}

export interface Measurement {
  discharge: number;
  capacity_ah: number;
}

export interface CellDetail extends CellSummary {
  capacity: Measurement[];
}

/** A straight line: capacity = intercept + slope * discharge. */
export interface MethodPrediction {
  method: string;
  label: string;
  intercept: number;
  slope: number;
  predicted_end_of_life: number | null;
  /** Predicted minus measured end of life; positive means too late. */
  error: number | null;
}

export interface Prediction {
  cell: string;
  known: number;
  threshold_ah: number;
  measured_end_of_life: number | null;
  methods: MethodPrediction[];
}

export interface BacktestSummary {
  share: number;
  method: string;
  label: string;
  mean_absolute_error: number | null;
  cells_without_prediction: number;
}

export interface BacktestRow {
  cell: string;
  share: number;
  known: number;
  measured_end_of_life: number;
  method: string;
  predicted_end_of_life: number | null;
  error: number | null;
}

export interface Backtest {
  summary: BacktestSummary[];
  rows: BacktestRow[];
}

@Injectable({ providedIn: 'root' })
export class BatteryApi {
  private readonly http = inject(HttpClient);

  cells(): Observable<CellSummary[]> {
    return this.http.get<CellSummary[]>('/api/cells');
  }

  cell(id: string): Observable<CellDetail> {
    return this.http.get<CellDetail>(`/api/cells/${id}`);
  }

  prediction(id: string, known: number): Observable<Prediction> {
    return this.http.get<Prediction>(`/api/cells/${id}/prediction`, { params: { known } });
  }

  backtest(): Observable<Backtest> {
    return this.http.get<Backtest>('/api/backtest');
  }
}
