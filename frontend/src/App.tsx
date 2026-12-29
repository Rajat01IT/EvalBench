import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "./components/Layout";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { ToastProvider } from "./context/ToastContext";
import { AuthPage } from "./pages/AuthPage";

const DashboardPage = lazy(() =>
  import("./pages/DashboardAndAnalyticsPages").then((m) => ({ default: m.DashboardPage })),
);
const HistoryPage = lazy(() =>
  import("./pages/DashboardAndAnalyticsPages").then((m) => ({ default: m.HistoryPage })),
);
const ModelComparisonPage = lazy(() =>
  import("./pages/DashboardAndAnalyticsPages").then((m) => ({ default: m.ModelComparisonPage })),
);
const AnalyticsPage = lazy(() =>
  import("./pages/DashboardAndAnalyticsPages").then((m) => ({ default: m.AnalyticsPage })),
);
const ProvidersPage = lazy(() =>
  import("./pages/ProvidersAndPricingPages").then((m) => ({ default: m.ProvidersPage })),
);
const PricingPage = lazy(() =>
  import("./pages/ProvidersAndPricingPages").then((m) => ({ default: m.PricingPage })),
);
const SettingsPage = lazy(() =>
  import("./pages/ProvidersAndPricingPages").then((m) => ({ default: m.SettingsPage })),
);
const DatasetsPage = lazy(() =>
  import("./pages/DatasetsPage").then((m) => ({ default: m.DatasetsPage })),
);
const NewBenchmarkPage = lazy(() =>
  import("./pages/BenchmarkPages").then((m) => ({ default: m.NewBenchmarkPage })),
);
const LiveBenchmarkPage = lazy(() =>
  import("./pages/BenchmarkPages").then((m) => ({ default: m.LiveBenchmarkPage })),
);
const ResultsPage = lazy(() =>
  import("./pages/BenchmarkPages").then((m) => ({ default: m.ResultsPage })),
);
const DocumentationPage = lazy(() =>
  import("./pages/DocumentationPage").then((m) => ({ default: m.DocumentationPage })),
);

function AppRoutes() {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="auth-shell">
        <p className="muted">Loading EvalBench...</p>
      </div>
    );
  }
  if (!user) {
    return (
      <Routes>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  return (
    <Suspense fallback={<div className="auth-shell"><p className="muted">Loading page...</p></div>}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/providers" element={<ProvidersPage />} />
        <Route path="/models" element={<Navigate to="/providers" replace />} />
        <Route path="/datasets" element={<DatasetsPage />} />
        <Route path="/run" element={<NewBenchmarkPage />} />
        <Route path="/live/:id" element={<LiveBenchmarkPage />} />
        <Route path="/history" element={<HistoryPage />} />
        <Route path="/results/:id" element={<ResultsPage />} />
        <Route path="/compare" element={<ModelComparisonPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/docs" element={<DocumentationPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/auth" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
