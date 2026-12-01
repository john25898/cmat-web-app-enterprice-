"use client";

import { useEffect, useState } from "react";
import LoginPage from "@/components/LoginPage";
import StaffTimesheetDashboard from "@/components/StaffTimesheetDashboard";
import FacilityInchargeDashboard from "@/components/FacilityInchargeDashboard";
import CountyRepDashboard from "@/components/CountyRepDashboard";
import ProgramHRDashboard from "@/components/ProgramHRDashboard";
import FinanceDashboard from "@/components/FinanceDashboard";
import { type AuthUser } from "@/lib/auth";

export default function Home() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);

  // Restore the session from the signed HttpOnly cookie. The browser cannot
  // read or forge it, so the server is the single source of truth.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store" });
        const payload = (await response.json().catch(() => null)) as {
          user?: AuthUser | null;
        } | null;
        if (!cancelled) setUser(payload?.user ?? null);
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setIsRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = (loggedInUser: AuthUser) => {
    setUser(loggedInUser);
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clearing local state is enough to leave the app even if offline.
    }
    setUser(null);
  };

  if (isRestoring) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50">
        <div className="text-sm text-gray-500">Loading…</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLogin={handleLogin} />;
  }

  switch (user.role) {
    case "staff":
      return <StaffTimesheetDashboard user={user} onLogout={handleLogout} />;
    case "facility_incharge":
      return <FacilityInchargeDashboard user={user} onLogout={handleLogout} />;
    case "county_rep":
      // Oversight only: sees submitted timesheets in their county, read-only.
      return <CountyRepDashboard user={user} onLogout={handleLogout} />;
    case "program_hr":
      return <ProgramHRDashboard user={user} onLogout={handleLogout} />;
    case "finance":
      return <FinanceDashboard user={user} onLogout={handleLogout} />;
    default:
      // Unknown or stale role in localStorage — fall back to the login screen.
      return <LoginPage onLogin={handleLogin} />;
  }
}
