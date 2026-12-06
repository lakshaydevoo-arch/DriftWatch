import { screen } from "@testing-library/react";
import { renderApp } from "./test/renderApp.tsx";

describe("App", () => {
  it("renders the shell with the product name linking home", async () => {
    renderApp("/", { "/api/v1/models?page=0&size=20": "model-page" });

    expect(screen.getByRole("banner")).toHaveTextContent("DriftWatch");
    expect(screen.getByRole("link", { name: "DriftWatch" })).toHaveAttribute("href", "/");
    expect(await screen.findByRole("heading", { name: "Models" })).toBeInTheDocument();
  });

  it("shows a not-found page for unknown addresses without calling the backend", () => {
    const backend = renderApp("/no/such/page", {});

    expect(screen.getByText("This page does not exist.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the models list" })).toHaveAttribute(
      "href",
      "/",
    );
    expect(backend.requests).toEqual([]);
  });
});
