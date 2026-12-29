import { Component, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  BookOpen,
  Database,
  Gauge,
  History,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  Moon,
  Plug,
  Settings,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { InfoTooltip } from "./InfoTooltip";

const navItems = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/providers", label: "AI Connections", icon: Plug },
  { to: "/datasets", label: "Question Sets", icon: Database },
  { to: "/run", label: "Compare Models", icon: Sparkles },
  { to: "/history", label: "Test History", icon: History },
  { to: "/analytics", label: "Insights", icon: Lightbulb },
  { to: "/docs", label: "Documentation", icon: BookOpen },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="app-shell">
      <div className="mobile-topbar">
        <button
          type="button"
          className="icon-btn"
          aria-label="Open navigation menu"
          onClick={() => setMobileOpen(true)}
        >
          <Menu size={20} />
        </button>
        <div className="brand-inline">
          <Gauge size={20} />
          <span>EvalBench</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          onClick={toggleTheme}
        >
          {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
        </button>
      </div>

      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} />}

      <aside className={`sidebar ${mobileOpen ? "open" : ""}`}>
        <div className="brand-row">
          <div className="brand">
            <Gauge size={22} />
            <span>EvalBench</span>
          </div>
          <button
            type="button"
            className="icon-btn mobile-only"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
          >
            <X size={18} />
          </button>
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
              onClick={() => setMobileOpen(false)}
            >
              <Icon size={18} />
              <span className="nav-label">{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="nav-link"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
          >
            {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
            <span className="nav-label">{theme === "light" ? "Dark mode" : "Light mode"}</span>
          </button>
          {user && (
            <>
              <div className="user-pill">
                <strong>{user.display_name}</strong>
                <span>{user.email}</span>
              </div>
              <button
                type="button"
                className="nav-link logout-btn"
                onClick={() => void logout()}
                aria-label="Log out"
              >
                <LogOut size={16} />
                <span className="nav-label">Log out</span>
              </button>
            </>
          )}
        </div>
      </aside>

      <main className="main">{children}</main>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: ReactNode;
}) {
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

export function Metric({
  label,
  value,
  hint,
  tooltip,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tooltip?: string;
}) {
  return (
    <div className="metric-card">
      <span className="metric-label">
        {label}
        {tooltip && <InfoTooltip term={tooltip} />}
      </span>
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
      {text || "DEMO DATA — synthetic sample results are clearly labeled and are not real provider benchmarks."}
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

export function Empty({
  text,
  title,
  action,
  icon,
}: {
  text: string;
  title?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      {title && <h3>{title}</h3>}
      <p>{text}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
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
