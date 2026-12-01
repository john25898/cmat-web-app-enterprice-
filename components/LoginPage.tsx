"use client";

import { useState } from "react";
import { Mail, ArrowRight, KeyRound, Loader2 } from "lucide-react";
import { type AuthUser } from "@/lib/auth";
import { pushStaffToBackend } from "@/lib/staffBackend";

interface LoginPageProps {
  onLogin: (user: AuthUser) => void;
}

/**
 * Which kind of failure a message describes.
 *
 * `credentials` means the server actively rejected the password. `server` means
 * the request never reached the credential check (5xx, gateway error, timeout),
 * so it says nothing about whether the password was right. The two must never be
 * shown with the same wording: telling someone their password is wrong when the
 * box is simply busy sends them to Program HR for a reset they do not need.
 */
type ErrorKind = "credentials" | "server";

interface LoginAttempt {
  status: number;
  payload: { user?: AuthUser; error?: string } | null;
}

/** One login request, with a hard timeout so a hung box cannot hang the form. */
async function attemptLogin(
  email: string,
  password: string,
): Promise<LoginAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    // Credentials are verified on the server against bcrypt hashes. The signed
    // session arrives as an HttpOnly cookie, so nothing sensitive is stored in
    // or readable from the browser.
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: controller.signal,
    });

    const payload = (await response.json().catch(() => null)) as {
      user?: AuthUser;
      error?: string;
    } | null;

    return { status: response.status, payload };
  } finally {
    clearTimeout(timer);
  }
}

export default function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [errorKind, setErrorKind] = useState<ErrorKind>("credentials");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showError = (message: string, kind: ErrorKind) => {
    setError(message);
    setErrorKind(kind);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email || !password) {
      showError("Please fill in all fields", "credentials");
      return;
    }

    if (!email.includes("@")) {
      showError("Please enter a valid email address", "credentials");
      return;
    }

    setIsSubmitting(true);
    try {
      let attempt = await attemptLogin(email, password);

      // The origin occasionally returns 502/504 under load, or a gateway error
      // page that is not JSON. Retrying once transparently turns most of those
      // into a successful sign-in instead of a scary message.
      if (attempt.status >= 500 || attempt.status === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        attempt = await attemptLogin(email, password);
      }

      const { status, payload } = attempt;

      // A definite rejection from the credential check.
      if (status === 400 || status === 401 || status === 403) {
        showError(
          payload?.error ??
            "Invalid username or password. Check your credentials or contact Program HR.",
          "credentials",
        );
        return;
      }

      // Anything else, or a 200 with no user, is a server-side problem.
      if (status >= 500 || !payload?.user) {
        showError(
          `The portal is temporarily unavailable (server error ${status}). ` +
            `Your password was not rejected — please try again in a minute.`,
          "server",
        );
        return;
      }

      onLogin(payload.user);
      // Mirror the staff roster to the shared backend (HR dashboard reads it).
      // Fire-and-forget; login itself is completely unaffected.
      pushStaffToBackend();
    } catch {
      showError(
        "Unable to reach the server. Check your connection and try again.",
        "server",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-emerald-50 via-teal-50 to-cyan-50 px-4 py-12">
      <div className="w-full max-w-lg">
        {/* Logo Area */}
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 shadow-lg shadow-teal-200">
            <span className="text-xl font-bold text-white">CH</span>
          </div>
          <h1 className="text-3xl font-bold text-gray-900">
            CHAK Timesheet Portal
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Staff Timesheets, Leave &amp; Approvals
          </p>
        </div>

        {/* Login Card */}
        <div className="rounded-2xl border border-gray-100 bg-white p-8 shadow-lg shadow-gray-200/50">
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Error — styled by kind, so a busy server never looks like a
                wrong password. */}
            {error && (
              <div
                className={
                  errorKind === "server"
                    ? "rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
                    : "rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700"
                }
              >
                {error}
              </div>
            )}

            {/* Email */}
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter your email"
                  className="w-full rounded-xl border border-gray-200 bg-gray-50/50 py-3 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400 transition-colors focus:border-teal-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-gray-700">
                Password
              </label>
              <div className="relative mt-1.5">
                <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                  <svg
                    className="h-5 w-5"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                    />
                  </svg>
                </div>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-gray-200 bg-gray-50/50 py-3 pl-10 pr-4 text-sm text-gray-900 placeholder-gray-400 transition-colors focus:border-teal-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-100"
                />
              </div>
            </div>

            {/* Submit */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-teal-200 transition-all hover:from-teal-700 hover:to-emerald-700 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isSubmitting ? (
                <>
                  Signing In
                  <Loader2 className="h-4 w-4 animate-spin" />
                </>
              ) : (
                <>
                  Sign In
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          {/* Credential hint */}
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <p className="text-xs leading-relaxed text-amber-800">
              Sign in with the username and password from your employee record
              (e.g. <span className="font-semibold">your.name@chak.org</span>).
              Your role, facility and county are detected automatically from
              your account.
            </p>
          </div>
        </div>

        {/* Info footer */}
        <div className="mt-6 text-center text-xs text-gray-400">
          <p>
            Part of the{" "}
            <span className="font-medium text-teal-600">
              Christian Health Association of Kenya
            </span>{" "}
            communications platform
          </p>
        </div>
      </div>
    </div>
  );
}
