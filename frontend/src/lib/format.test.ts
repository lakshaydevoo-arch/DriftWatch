import { ProblemError, UnavailableError, UnexpectedResponseError } from "../api/index.ts";
import { describeError } from "./describeError.ts";
import { formatBytes, formatMetric, formatShare, humanize } from "./format.ts";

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
