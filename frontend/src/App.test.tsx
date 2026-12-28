import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, test } from "vitest";
import "@testing-library/jest-dom/vitest";
import App from "./App";

test("renders overview navigation", () => {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter><App /></MemoryRouter>
    </QueryClientProvider>,
  );
  expect(screen.getAllByText("Overview").length).toBeGreaterThan(0);
});
