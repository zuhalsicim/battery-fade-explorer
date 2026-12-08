// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Zuhal Karadavut

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { App, defaultKnown, roundHalfToEven } from './app';
import { CellDetail, CellSummary, Prediction } from './battery-api';
import { FadeChart } from './fade-chart';

@Component({ selector: 'app-fade-chart', template: '' })
class FadeChartStub {
  readonly cell = input.required<CellDetail>();
  readonly prediction = input.required<Prediction | null>();
  readonly known = input.required<number>();
}

function summary(id: string, discharges: number, end_of_life: number | null): CellSummary {
  return {
    id,
    discharges,
    first_capacity_ah: 2.0,
    threshold_ah: 1.6,
    end_of_life,
    min_known: 10,
    recent_window: 30,
  };
}

describe('App', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.overrideComponent(App, {
      remove: { imports: [FadeChart] },
      add: { imports: [FadeChartStub] },
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders the title', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Battery fade explorer');
  });

  it('asks the API for the cells and the backtest when it starts', () => {
    TestBed.createComponent(App);

    http.expectOne('/api/cells');
    http.expectOne('/api/backtest');
  });

  it('shows a message when the API cannot be reached', () => {
    const fixture = TestBed.createComponent(App);
    http.expectOne('/api/cells').error(new ProgressEvent('error'));
    fixture.detectChanges();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'The API cannot be reached',
    );
  });

  it('requests the round-half-to-even half-life prediction when opening B0005 and B0006', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(App);

    const b0005 = summary('B0005', 168, 101);
    const b0006 = summary('B0006', 168, 61);
    http.expectOne('/api/cells').flush([b0005, b0006]);
    http.expectOne('/api/backtest');
    http.expectOne('/api/cells/B0005').flush({ ...b0005, capacity: [] });

    vi.advanceTimersByTime(150);
    http.expectOne('/api/cells/B0005/prediction?known=50');

    fixture.detectChanges();
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    buttons.find((button) => button.textContent?.includes('B0006'))?.click();
    http.expectOne('/api/cells/B0006').flush({ ...b0006, capacity: [] });

    vi.advanceTimersByTime(150);
    http.expectOne('/api/cells/B0006/prediction?known=30');
  });
});

describe('roundHalfToEven', () => {
  it('breaks half-way ties to the nearest even integer', () => {
    expect(roundHalfToEven(30.5)).toBe(30);
    expect(roundHalfToEven(37.5)).toBe(38);
    expect(roundHalfToEven(50.5)).toBe(50);
    expect(roundHalfToEven(62)).toBe(62);
    expect(roundHalfToEven(30.4)).toBe(30);
    expect(roundHalfToEven(30.6)).toBe(31);
  });
});

describe('defaultKnown', () => {
  it('matches backend known_at(0.5, end_of_life) on all four study cells', () => {
    expect(defaultKnown(summary('B0005', 168, 101))).toBe(50);
    expect(defaultKnown(summary('B0006', 168, 61))).toBe(30);
    expect(defaultKnown(summary('B0007', 168, 124))).toBe(62);
    expect(defaultKnown(summary('B0018', 132, 75))).toBe(38);
  });

  it('falls back to discharges when end_of_life is null and clamps to maxKnown', () => {
    expect(defaultKnown(summary('UNWORN', 81, null))).toBe(40);
    expect(defaultKnown(summary('SHORT', 40, 25))).toBe(24);
  });
});
