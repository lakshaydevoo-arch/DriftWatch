import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Model, Page } from "../api/index.ts";
import { fixtureBody, renderApp } from "../test/renderApp.tsx";

const FIRST_PAGE = "/api/v1/models?page=0&size=20";
// From the recordings, so re-recording does not break the tests.
const RECORDED_MODEL = fixtureBody("model") as Model;
const MODEL_ID = RECORDED_MODEL.id;

/** A page of `count` models built from the recorded one. */
function modelPage(page: number, count: number, totalItems: number): Page<Model> {
  const model = fixtureBody("model") as Model;
  return {
    items: Array.from({ length: count }, (_, index) => ({
      ...model,
      id: `${model.id.slice(0, -4)}${String(1000 + index)}`,
      name: `model-${String(page)}-${String(index)}`,
    })),
    page,
    size: 20,
    totalItems,
    totalPages: Math.ceil(totalItems / 20),
  };
}

describe("models list", () => {
  it("shows a loading state, then each model with a link to its page", async () => {
    renderApp("/", { [FIRST_PAGE]: "model-page" });

    expect(screen.getByRole("status")).toHaveTextContent("Loading models");

    const link = await screen.findByRole("link", { name: RECORDED_MODEL.name });
    expect(link).toHaveAttribute("href", `/models/${MODEL_ID}`);
    const row = link.closest("tr");
    expect(row).not.toBeNull();
    const cells = within(row as HTMLElement);
    expect(cells.getByText("Binary classification")).toBeInTheDocument();
    expect(cells.getByText("score")).toBeInTheDocument();
    expect(cells.getByText("defaulted")).toBeInTheDocument();
    expect(cells.getByText("application")).toBeInTheDocument();
    expect(row?.querySelector("time")).toHaveAttribute("dateTime", RECORDED_MODEL.createdAt);
    expect(screen.getByRole("navigation", { name: "Pages of models" })).toHaveTextContent(
      "Page 1 of 1 · 1 model",
    );
  });

  it("says 'not set' for optional columns a model does not have", async () => {
    const page = modelPage(0, 1, 1);
    const [model] = page.items;
    page.items = [{ ...(model as Model), predictionColumn: null, recordIdColumn: null }];
    renderApp("/", { [FIRST_PAGE]: { status: 200, body: page } });

    expect(await screen.findAllByText("not set")).toHaveLength(2);
  });

  it("explains what to do when there are no models", async () => {
    renderApp("/", { [FIRST_PAGE]: { status: 200, body: modelPage(0, 0, 0) } });

    expect(await screen.findByText("No models yet.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("reads the page from the URL and links to the pages around it", async () => {
    const user = userEvent.setup();
    const backend = renderApp("/?page=2", {
      "/api/v1/models?page=1&size=20": { status: 200, body: modelPage(1, 20, 45) },
      "/api/v1/models?page=2&size=20": { status: 200, body: modelPage(2, 5, 45) },
    });

    expect(await screen.findByRole("link", { name: "model-1-0" })).toBeInTheDocument();
    const pager = screen.getByRole("navigation", { name: "Pages of models" });
    expect(pager).toHaveTextContent("Page 2 of 3 · 45 models");
    expect(within(pager).getByRole("link", { name: "Previous" })).toHaveAttribute("href", "/");

    await user.click(within(pager).getByRole("link", { name: "Next" }));

    expect(await screen.findByRole("link", { name: "model-2-0" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Pages of models" })).toHaveTextContent(
      "Page 3 of 3",
    );
    expect(screen.getByText("Next")).not.toHaveAttribute("href");
    expect(backend.requests).toEqual([
      "/api/v1/models?page=1&size=20",
      "/api/v1/models?page=2&size=20",
    ]);
  });

  it.each(["abc", "0", "-1", "1.5"])("treats ?page=%s as the first page", async (value) => {
    const backend = renderApp(`/?page=${value}`, { [FIRST_PAGE]: "model-page" });

    await screen.findByRole("link", { name: RECORDED_MODEL.name });
    expect(backend.requests).toEqual([FIRST_PAGE]);
  });

  it("says so when the page is past the last one", async () => {
    renderApp("/?page=5", {
      "/api/v1/models?page=4&size=20": { status: 200, body: modelPage(4, 0, 21) },
    });

    expect(await screen.findByText("There is no page 5.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the first page" })).toHaveAttribute("href", "/");
  });

  it("reports an unreachable backend and loads again on retry", async () => {
    const user = userEvent.setup();
    const backend = renderApp("/", { [FIRST_PAGE]: "refused" });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load models.");
    expect(alert).toHaveTextContent("The DriftWatch backend is unavailable.");

    backend.answer(FIRST_PAGE, "model-page");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("link", { name: RECORDED_MODEL.name })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the backend's own explanation of a problem", async () => {
    renderApp("/", { [FIRST_PAGE]: "problem-invalid-parameter" });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load models.");
    expect(alert).toHaveTextContent(
      (fixtureBody("problem-invalid-parameter") as { title: string }).title,
    );
  });
});
