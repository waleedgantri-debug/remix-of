import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AppRole = "admin" | "cashier" | "packer";

type AuthCtx = {
  user: User | null;
  session: Session | null;
  role: AppRole | null;
  fullName: string | null;
  canScanQr: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
};

const Ctx = createContext<AuthCtx | null>(null);

const PROFILE_CACHE_KEY = "murooj:profile-cache:v1";

type ProfileCache = {
  uid: string;
  role: AppRole | null;
  fullName: string | null;
  canScanQr: boolean;
};

function readProfileCache(uid: string): ProfileCache | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(PROFILE_CACHE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as ProfileCache;
    return p.uid === uid ? p : null;
  } catch {
    return null;
  }
}

function writeProfileCache(p: ProfileCache) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(p));
  } catch {}
}

function clearProfileCache() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(PROFILE_CACHE_KEY);
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [fullName, setFullName] = useState<string | null>(null);
  const [canScanQr, setCanScanQr] = useState(false);
  const [loading, setLoading] = useState(true);
  const authVersion = useRef(0);

  const applyProfileCache = (uid: string) => {
    const cached = readProfileCache(uid);
    if (cached) {
      setRole(cached.role);
      setFullName(cached.fullName);
      setCanScanQr(cached.canScanQr);
      return true;
    }
    return false;
  };

  const loadProfile = async (uid: string, version = authVersion.current) => {
    const [{ data: roleRow }, { data: prof }] = await Promise.all([
      supabase.from("user_roles").select("role").eq("user_id", uid).maybeSingle(),
      supabase.from("profiles").select("full_name, can_scan_qr").eq("user_id", uid).maybeSingle(),
    ]);
    if (version !== authVersion.current) return;
    const r = (roleRow?.role as string) ?? null;
    const nextRole: AppRole | null =
      r === "worker" ? "cashier" : r === "packer" ? "packer" : ((r as AppRole) ?? null);
    const nextFullName = prof?.full_name ?? null;
    const nextCanScanQr = Boolean((prof as any)?.can_scan_qr);
    setRole(nextRole);
    setFullName(nextFullName);
    setCanScanQr(nextCanScanQr);
    writeProfileCache({ uid, role: nextRole, fullName: nextFullName, canScanQr: nextCanScanQr });
  };

  useEffect(() => {
    // onAuthStateChange emits INITIAL_SESSION after the auth client has restored
    // storage. Keep this as the single initialization path: an extra getSession()
    // here can race token rotation in iOS Safari and revoke the fresh PIN session.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      const version = ++authVersion.current;
      setSession(s);
      if (s?.user) {
        // Instant render from cache; otherwise hold the gate until the role arrives
        const hasCache = applyProfileCache(s.user.id);
        if (!hasCache) setLoading(true);
        const uid = s.user.id;
        setTimeout(async () => {
          await loadProfile(uid, version);
          if (version === authVersion.current) setLoading(false);
        }, 0);
      } else {
        clearProfileCache();
        setRole(null);
        setFullName(null);
        setCanScanQr(false);
        setLoading(false);
      }
    });
    return () => {
      authVersion.current += 1;
      subscription.unsubscribe();
    };
  }, []);

  const value: AuthCtx = {
    user: session?.user ?? null,
    session,
    role,
    fullName,
    canScanQr,
    loading,
    signIn: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
    signOut: async () => {
      // Optimistic local clear for instant UI feedback
      clearProfileCache();
      setSession(null);
      setRole(null);
      setFullName(null);
      setCanScanQr(false);
      // Local scope avoids the server round-trip — much faster
      try {
        await supabase.auth.signOut({ scope: "local" });
      } catch {
        // ignore — local state already cleared
      }
    },
    refresh: async () => {
      if (session?.user) await loadProfile(session.user.id);
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used within AuthProvider");
  return v;
}
