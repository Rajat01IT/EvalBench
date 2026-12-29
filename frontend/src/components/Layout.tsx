import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  BarChart3,
  Boxes,
  Database,
  DollarSign,
  Gauge,
  GitCompare,
  History,
  LayoutDashboard,
  LogOut,
  Play,
  Settings,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

const navItems = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/providers", label: "Providers", icon: Boxes },
  { to: "/datasets", label: "Datasets", icon: Database },
  { to: "/run", label: "New Benchmark", icon: Play },
  { to: "/history", label: "History", icon: History },
  { to: "/compare", label: "Model Comparison", icon: GitCompare },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/pricing", label: "Pricing", icon: DollarSign },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Gauge size={22} />
          <span>EvalBench</span>
        </div>
        <nav aria-label="Primary navigation">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
              aria-label={label}
              title={label}
            >
              <Icon size={18} />
              <span className="nav-label">{label}</span>
            </NavLink>
          ))}
        </nav>
        {user && (
          <div className="sidebar-footer">
            <div className="user-pill">
              <strong>{user.display_name}</strong>
              <span>{user.email}</span>
            </div>
            <button type="button" className="nav-link logout-btn" onClick={() => void logout()} aria-label="Log out">
              <LogOut size={16} />
              <span className="nav-label">Log out</span>
            </button>
          </div>
        )}
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle: string; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {actions && <div className="header-actions">{actions}</div>}
    </header>
  );
}

export function Metric({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

export function Status({ value }: { value: string }) {
  return <span className={`status ${value}`}>{value.replace(/_/g, " ")}</span>;
}

export function DemoBanner({ text }: { text?: string }) {
  return (
    <div className="demo-banner" role="status">
      {text || "DEMO DATA — synthetic results are clearly labeled and are not real provider benchmarks."}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="error-banner" role="alert">
      {message}
    </div>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <div className="success-banner" role="status">
      {message}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("UI ErrorBoundary:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="auth-shell">
          <div className="card auth-card">
            <h1>Something went wrong</h1>
            <p className="error">{this.state.message}</p>
            <button className="button" onClick={() => window.location.reload()}>
              Reload application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
