import { render, screen } from "@testing-library/react";
import { formatMetric } from "../lib/format.ts";
import type { TrendPoint } from "../lib/trend.ts";
import { TrendChart } from "./TrendChart.tsx";

function point(index: number, value: number | null, flagged = false): TrendPoint {
  return {
    runId: `run-${String(index)}`,
    createdAt: `2026-12-0${String(index + 1)}T10:00:00Z`,
    value,
    threshold: value === null ? null : 0.2,
    flagged,
  };
}

function chart(points: TrendPoint[]) {
  render(
    <TrendChart title="age: PSI per run" points={points} valueName="PSI" format={formatMetric} />,
  );
  return screen.getByRole("figure", { name: "age: PSI per run" });
}

describe("TrendChart", () => {
  it("draws a point per run with a value and fills the ones that drifted", () => {
    const figure = chart([point(0, 0.05), point(1, 0.31, true), point(2, 0.1)]);

    expect(figure.querySelectorAll("circle.trend-point")).toHaveLength(3);
    expect(figure.querySelectorAll("circle.trend-point-flagged")).toHaveLength(1);
    expect(figure.querySelector("circle.trend-point-flagged title")).toHaveTextContent(
      "PSI 0.310, threshold 0.200 (drift)",
    );
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "age: PSI per run: 3 of 3 runs have a value; 1 crossed the threshold. The runs table below lists every run.",
    );
  });

  it("breaks the line where a run has no value", () => {
    const figure = chart([point(0, 0.05), point(1, 0.08), point(2, null), point(3, 0.1)]);

    expect(figure.querySelectorAll("polyline.trend-line")).toHaveLength(2);
    expect(figure.querySelectorAll("polyline.trend-threshold")).toHaveLength(2);
    expect(figure.querySelectorAll("circle.trend-point")).toHaveLength(3);
  });

  it("scales the axis to the largest value or threshold", () => {
    const figure = chart([point(0, 1.48, true)]);

    const ticks = [...figure.querySelectorAll("text.chart-axis")].map((text) => text.textContent);
    expect(ticks).toContain("2.000");
  });
});
