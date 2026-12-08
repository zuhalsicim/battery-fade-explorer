// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Zuhal Karadavut

import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { Backtest, BatteryApi, CellDetail, CellSummary, Prediction } from './battery-api';

const summary: CellSummary = {
  id: 'B0005',
  discharges: 168,
  first_capacity_ah: 1.85649,
  threshold_ah: 1.48519,
  end_of_life: 101,
  min_known: 10,
  recent_window: 30,
};

describe('BatteryApi', () => {
  let api: BatteryApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(BatteryApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the cells', () => {
    let received: CellSummary[] | undefined;
    api.cells().subscribe((cells) => (received = cells));

    const request = http.expectOne('/api/cells');
    expect(request.request.method).toBe('GET');
    request.flush([summary]);

    expect(received).toEqual([summary]);
  });

  it('fetches one cell with its capacity curve', () => {
    const detail: CellDetail = { ...summary, capacity: [{ discharge: 1, capacity_ah: 1.85649 }] };
    let received: CellDetail | undefined;
    api.cell('B0005').subscribe((cell) => (received = cell));

    const request = http.expectOne('/api/cells/B0005');
    expect(request.request.method).toBe('GET');
    request.flush(detail);

    expect(received).toEqual(detail);
  });

  it('asks for a prediction with the number of known discharges', () => {
    const prediction: Prediction = {
      cell: 'B0005',
      known: 60,
      threshold_ah: 1.48519,
      measured_end_of_life: 101,
      methods: [],
    };
    let received: Prediction | undefined;
    api.prediction('B0005', 60).subscribe((answer) => (received = answer));

    const request = http.expectOne('/api/cells/B0005/prediction?known=60');
    expect(request.request.method).toBe('GET');
    request.flush(prediction);

    expect(received).toEqual(prediction);
  });

  it('fetches the backtest', () => {
    const backtest: Backtest = {
      summary: [
        {
          share: 0.4,
          method: 'whole_history',
          label: 'Whole history',
          mean_absolute_error: 86,
          cells_without_prediction: 0,
        },
      ],
      rows: [],
    };
    let received: Backtest | undefined;
    api.backtest().subscribe((answer) => (received = answer));

    const request = http.expectOne('/api/backtest');
    expect(request.request.method).toBe('GET');
    request.flush(backtest);

    expect(received).toEqual(backtest);
  });

  it('passes an error from the API on to the caller', () => {
    let status: number | undefined;
    api.prediction('B0005', 3).subscribe({
      error: (error: HttpErrorResponse) => (status = error.status),
    });

    http
      .expectOne('/api/cells/B0005/prediction?known=3')
      .flush(
        { detail: 'known must be between 10 and 168' },
        { status: 422, statusText: 'Unprocessable Content' },
      );

    expect(status).toBe(422);
  });
});
