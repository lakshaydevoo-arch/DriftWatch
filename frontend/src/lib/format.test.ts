import { ProblemError, UnavailableError, UnexpectedResponseError } from "../api/index.ts";
import { describeError } from "./describeError.ts";
import { formatBytes, formatDuration, formatMetric, formatShare, humanize } from "./format.ts";

describe("format", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1024, "1.0 KB"],
    [52315, "51.1 KB"],
    [5 * 1024 * 1024, "5.0 MB"],
  ])("formatBytes(%d) = %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });

  it("shows undefined metrics as a dash", () => {
    expect(formatMetric(null)).toBe("—");
    expect(formatMetric(0.7301069)).toBe("0.730");
  });

  it.each([
    ["2026-12-05T18:18:46.796Z", "2026-12-05T18:18:46.829Z", "33 ms"],
    ["2026-12-05T18:18:46.000Z", "2026-12-05T18:18:58.400Z", "12.4 s"],
    ["2026-12-05T18:18:00.000Z", "2026-12-05T18:21:05.000Z", "3 min 5 s"],
    ["2026-12-05T18:18:01.000Z", "2026-12-05T18:18:00.000Z", "0 ms"],
  ])("formatDuration(%s, %s) = %s", (from, to, text) => {
    expect(formatDuration(from, to)).toBe(text);
  });

  it("formats shares and identifiers", () => {
    expect(formatShare(0.5)).toBe("50%");
    expect(formatShare(0.1234)).toBe("12.3%");
    expect(humanize("record_id")).toBe("Record id");
  });
});

describe("describeError", () => {
  it("tells the user what each kind of failure means", () => {
    expect(describeError(new UnavailableError("down", null)).title).toBe(
      "The DriftWatch backend is unavailable.",
    );
    expect(
      describeError(
        new ProblemError(404, {
          type: "urn:driftwatch:problem:model-not-found",
          title: "Model not found",
          status: 404,
          detail: "No model with id x",
        }),
      ),
    ).toEqual({ title: "Model not found", detail: "No model with id x" });
    expect(describeError(new UnexpectedResponseError("HTML", 200)).detail).toBe("HTML");
    expect(describeError("boom")).toEqual({ title: "Something went wrong.", detail: null });
  });
});
