import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, getStoredToken, setStoredToken } from "../services/api";
import type { User } from "../types";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, displayName: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    let mounted = true;
    if (!getStoredToken()) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then((profile) => {
        if (mounted) setUser(profile);
      })
      .catch(() => {
        setStoredToken(null);
        if (mounted) setUser(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function login(email: string, password: string) {
    const res = await api.login({ email, password });
    setStoredToken(res.access_token);
    queryClient.clear();
    setUser(res.user);
  }

  async function register(email: string, displayName: string, password: string) {
    const res = await api.register({ email, display_name: displayName, password });
    setStoredToken(res.access_token);
    queryClient.clear();
    setUser(res.user);
  }

  async function logout() {
    await api.logout().catch(() => {});
    setStoredToken(null);
    queryClient.clear();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
