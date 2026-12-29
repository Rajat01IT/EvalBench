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

test("4-step Benchmark Wizard submits 2 models and controlled temperature", async () => {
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
      if (url.endsWith("/providers") || url.endsWith("/prompts") || url.endsWith("/pricing")) {
        return { ok: true, json: async () => [] };
      }
      if (url.endsWith("/models")) {
        return {
          ok: true,
          json: async () => [
            { provider_type: "openai", models: ["gpt-4o-mini"], supports_streaming: true, pricing_configurable: true },
            { provider_type: "gemini", models: ["gemini-2.5-flash"], supports_streaming: true, pricing_configurable: true },
          ],
        };
      }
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
    () => expect(screen.getByRole("heading", { name: "Compare AI Models" })).toBeInTheDocument(),
    { timeout: 10000 },
  );

  // Step 1 -> Step 2
  fireEvent.click(screen.getByRole("button", { name: /Next/i }));
  expect(screen.getByText(/Select AI providers & models \(2\)/i)).toBeInTheDocument();

  // Step 2 -> Step 3
  fireEvent.click(screen.getByRole("button", { name: /Next/i }));
  const dsCard = await screen.findByText("Demo Reasoning Dataset");
  fireEvent.click(dsCard);

  // Step 3 -> Step 4
  fireEvent.click(screen.getByRole("button", { name: /Next/i }));
  fireEvent.click(screen.getByText(/Show advanced settings/i));
  const tempInput = screen.getByLabelText(/Temperature/i);
  fireEvent.change(tempInput, { target: { value: "0.7" } });

  fireEvent.click(screen.getByRole("button", { name: /Start Demo Benchmark/i }));
  await waitFor(() => expect(startMock).toHaveBeenCalledTimes(1));
  const payload = JSON.parse(String(startMock.mock.calls[0][1].body));
  expect(payload.models).toHaveLength(2);
  expect(payload.temperature).toBe(0.7);
  expect(payload.dataset_id).toBe("ds-1");
  expect(payload.is_demo).toBe(true);
}, 20000);

test("Help Center searches beginner guides and plain-English glossary", async () => {
  setStoredToken("fake-test-jwt");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return { ok: true, json: async () => ({ id: "u1", email: "dev@example.com", display_name: "Dev User" }) };
      }
      return { ok: true, json: async () => [] };
    }),
  );

  renderApp("/docs");
  await waitFor(() => expect(screen.getByRole("heading", { name: "Documentation & Help Center" })).toBeInTheDocument(), {
    timeout: 10000,
  });

  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "P95" } });
  expect(screen.getByText("P95")).toBeInTheDocument();
  expect(screen.getByText(/95th-percentile response time/i)).toBeInTheDocument();
}, 15000);
