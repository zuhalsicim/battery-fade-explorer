// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Zuhal Karadavut

import { CellDetail, MethodPrediction, Prediction } from './battery-api';
import type { ChartOption } from './echarts-setup';
import { fadeChartOption, lastDischargeOnChart } from './fade-chart-option';

// Ten measured discharges, so the chart may run to discharge 16 at most.
const cell: CellDetail = {
  id: 'B0005',
  discharges: 10,
  first_capacity_ah: 2,
  threshold_ah: 1.6,
  end_of_life: 5,
  min_known: 2,
  recent_window: 30,
  capacity: [2, 1.9, 1.8, 1.7, 1.6, 1.5, 1.4, 1.3, 1.2, 1.13].map((capacity_ah, index) => ({
    discharge: index + 1,
    capacity_ah,
  })),
};

function predictionWith(method: Partial<MethodPrediction>): Prediction {
  return {
    cell: cell.id,
    known: 4,
    threshold_ah: cell.threshold_ah,
    measured_end_of_life: cell.end_of_life,
    methods: [
      {
        method: 'whole_history',
        label: 'Whole history',
        intercept: 2,
        slope: -0.03,
        predicted_end_of_life: 14,
        error: 9,
        ...method,
      },
    ],
  };
}

// Only the parts of the ECharts option that these tests look at.
interface Marker {
  xAxis?: number;
  yAxis?: number;
  label?: { formatter?: string };
}
interface Series {
  name: string;
  data: number[][];
  markLine?: { data: Marker[] };
}
interface Axis {
  min: number;
  max: number;
}

function seriesOf(option: ChartOption): Series[] {
  return option.series as unknown as Series[];
}

describe('lastDischargeOnChart', () => {
  it('is 1.6 times the number of measured discharges, rounded', () => {
    expect(lastDischargeOnChart(10)).toBe(16);
    expect(lastDischargeOnChart(168)).toBe(269);
    expect(lastDischargeOnChart(132)).toBe(211);
  });
});

describe('fadeChartOption', () => {
  it('splits the measurements into known ones and later ones', () => {
    const [known, later] = seriesOf(fadeChartOption(cell, null, 4, false));

    expect(known.name).toBe('Known');
    expect(known.data).toEqual([
      [1, 2],
      [2, 1.9],
      [3, 1.8],
      [4, 1.7],
    ]);
    expect(later.name).toBe('Measured later');
    expect(later.data.length).toBe(6);
    expect(later.data[0]).toEqual([5, 1.6]);
  });

  it('shows only the measurements while there is no prediction', () => {
    const series = seriesOf(fadeChartOption(cell, null, 4, false));

    expect(series.map((one) => one.name)).toEqual(['Known', 'Measured later']);
  });

  it('marks the threshold and the measured end of life', () => {
    const [known] = seriesOf(fadeChartOption(cell, null, 4, false));

    expect(known.markLine?.data[0].yAxis).toBe(1.6);
    const share = Math.round((cell.threshold_ah / cell.first_capacity_ah) * 100);
    expect(known.markLine?.data[0].label?.formatter).toBe(`${share} % of first capacity`);
    expect(known.markLine?.data[1].xAxis).toBe(5);
  });

  it('leaves out the end-of-life marker for a cell that never reached the threshold', () => {
    const neverWornOut = { ...cell, end_of_life: null };
    const [known] = seriesOf(fadeChartOption(neverWornOut, null, 4, false));

    expect(known.markLine?.data.length).toBe(1);
  });

  it('draws a forecast line from discharge 1 to its predicted end of life', () => {
    const option = fadeChartOption(cell, predictionWith({ predicted_end_of_life: 14 }), 4, false);
    const line = seriesOf(option)[2];

    expect(line.name).toBe('Whole history');
    expect(line.data[0][0]).toBe(1);
    expect(line.data[0][1]).toBeCloseTo(1.97);
    expect(line.data[1][0]).toBe(14);
    expect(line.data[1][1]).toBeCloseTo(1.58);
    expect(line.markLine?.data).toEqual([{ xAxis: 14 }]);
    expect((option.xAxis as Axis).max).toBe(14);
  });

  it('runs a forecast line on to the last measurement when its end of life comes earlier', () => {
    const option = fadeChartOption(cell, predictionWith({ predicted_end_of_life: 6 }), 4, false);
    const line = seriesOf(option)[2];

    expect(line.data[1][0]).toBe(10);
    expect(line.markLine?.data).toEqual([{ xAxis: 6 }]);
    expect((option.xAxis as Axis).max).toBe(10);
  });

  it('cuts off a forecast beyond the chart and draws no marker for it', () => {
    const option = fadeChartOption(cell, predictionWith({ predicted_end_of_life: 40 }), 4, false);
    const line = seriesOf(option)[2];

    expect(line.data[1][0]).toBe(16);
    expect(line.markLine).toBeUndefined();
    expect((option.xAxis as Axis).max).toBe(16);
  });

  it('draws a line that does not fall without a marker', () => {
    const noForecast = predictionWith({ slope: 0.01, predicted_end_of_life: null, error: null });
    const option = fadeChartOption(cell, noForecast, 4, false);
    const line = seriesOf(option)[2];

    expect(line.data[1][0]).toBe(10);
    expect(line.data[1][1]).toBeCloseTo(2.1);
    expect(line.markLine).toBeUndefined();
    expect((option.xAxis as Axis).max).toBe(10);
  });

  it('fits the y-axis to the measurements, not to the forecast lines', () => {
    const steepLine = predictionWith({ slope: -0.5, predicted_end_of_life: 3 });
    const yAxis = fadeChartOption(cell, steepLine, 4, false).yAxis as Axis;

    expect(yAxis.min).toBe(1.1);
    expect(yAxis.max).toBe(2);
  });
});
