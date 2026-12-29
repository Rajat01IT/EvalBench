import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import App from "./App";
import { escapeCsvCell, setStoredToken } from "./services/api";

function renderApp(initialPath = "/") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  setStoredToken(null);
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  setStoredToken(null);
});

test("escapeCsvCell neutralizes formula injection and escapes quotes/commas", () => {
  expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
  expect(escapeCsvCell("+1+2")).toBe("'+1+2");
  expect(escapeCsvCell('model, "v2"')).toBe('"model, ""v2"""');
});

test("shows login screen when unauthenticated and supports switching to register", () => {
  renderApp("/");
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  fireEvent.click(screen.getByText(/Need an account/i));
  expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
});

test("authenticated dashboard renders full navigation and allows multi-model benchmark config", async () => {
  setStoredToken("fake-test-jwt");
  const startMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ id: "run-999", status: "pending", is_demo: true }),
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return { ok: true, json: async () => ({ id: "u1", email: "dev@example.com", display_name: "Dev User" }) };
      }
      if (url.endsWith("/datasets")) {
        return {
          ok: true,
          json: async () => [
            {
              id: "ds-1",
              name: "Demo Reasoning Dataset",
              source_format: "jsonl",
              version: 1,
              is_public_demo: true,
              editable: false,
              test_case_count: 4,
              categories: ["math"],
            },
          ],
        };
      }
      if (url.endsWith("/providers")) return { ok: true, json: async () => [] };
      if (url.endsWith("/models")) {
        return {
          ok: true,
          json: async () => [
            { provider_type: "openai", models: ["gpt-4o-mini"], supports_streaming: true, pricing_configurable: true },
            { provider_type: "gemini", models: ["gemini-1.5-flash"], supports_streaming: true, pricing_configurable: true },
          ],
        };
      }
      if (url.endsWith("/prompts")) return { ok: true, json: async () => [] };
      if (url.endsWith("/benchmarks") && (!init?.method || init.method === "GET")) {
        return { ok: true, json: async () => [] };
      }
      if (url.endsWith("/benchmarks") && init?.method === "POST") {
        return startMock(input, init);
      }
      if (url.includes("/benchmarks/run-999")) {
        return {
          ok: true,
          json: async () => ({
            id: "run-999",
            name: "Two model test",
            status: "completed",
            progress: 100,
            completed_cases: 8,
            failed_cases: 0,
            total_cases: 8,
            is_demo: true,
            created_at: new Date().toISOString(),
            models: [],
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    }),
  );

  renderApp("/run");
  await waitFor(
    () => expect(screen.getByRole("heading", { name: "New Benchmark" })).toBeInTheDocument(),
    { timeout: 10000 },
  );

  // Wait for datasets query to populate <option> before selecting
  await screen.findByRole("option", { name: /Demo Reasoning Dataset/i });
  const datasetSelect = screen.getByLabelText("Dataset");
  fireEvent.change(datasetSelect, { target: { value: "ds-1" } });

  // Change temperature (verifies controlled state bug is fixed!)
  const tempInput = screen.getByLabelText(/Temperature/i);
  fireEvent.change(tempInput, { target: { value: "0.7" } });

  // Submit benchmark with 2 models by default
  fireEvent.click(screen.getByRole("button", { name: "Start benchmark" }));
  await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
  const payload = JSON.parse(String(startMock.mock.calls[0][1].body));
  expect(payload.models).toHaveLength(2);
  expect(payload.temperature).toBe(0.7);
  expect(payload.dataset_id).toBe("ds-1");
}, 20000);
