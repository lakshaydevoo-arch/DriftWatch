import { render, screen } from "@testing-library/react";
import { App } from "./App.tsx";

describe("App", () => {
  it("renders the shell with the product name", () => {
    render(<App />);

    expect(screen.getByRole("banner")).toHaveTextContent("DriftWatch");
    expect(screen.getByRole("main")).toBeInTheDocument();
  });
});
