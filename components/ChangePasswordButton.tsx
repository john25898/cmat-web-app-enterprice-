"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";

/** Shortest password the server accepts. Kept in step with credential-store. */
const MIN_PASSWORD_LENGTH = 8;

interface ChangePasswordButtonProps {
  /** Shown in the dialog so the user can see which account is being changed. */
  email?: string;
  /** `icon` is the compact round button used in the staff header. */
  variant?: "icon" | "labelled";
  className?: string;
}

type Field = "currentPassword" | "newPassword" | "confirmPassword" | null;

/**
 * Self-contained "change my password" control: a trigger button plus its modal.
 *
 * The dialog collects the current password as well as the new one. The session
 * cookie already proves who the user is, but requiring the old password means an
 * unattended, unlocked browser is not enough to take the account over.
 */
export default function ChangePasswordButton({
  email,
  variant = "labelled",
  className = "",
}: ChangePasswordButtonProps) {
  const [open, setOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<Field>(null);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const reset = useCallback(() => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrent(false);
    setShowNew(false);
    setSubmitting(false);
    setError(null);
    setField(null);
    setDone(false);
    setNotice(null);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    // Wait for the close transition before wiping, so the fields do not visibly
    // clear while the dialog is still on screen.
    window.setTimeout(reset, 150);
  }, [reset]);

  // Escape closes the dialog, and focus lands on the first field when it opens.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) close();
    };
    document.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => firstInputRef.current?.focus(), 50);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [open, submitting, close]);

  // Stop the page behind the dialog from scrolling.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    setError(null);
    setField(null);

    if (!currentPassword) {
      setError("Enter your current password.");
      setField("currentPassword");
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      setField("newPassword");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Your new password must be different from the current one.");
      setField("newPassword");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The two new passwords do not match.");
      setField("confirmPassword");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });

      const payload = (await response.json().catch(() => null)) as {
        error?: string;
        field?: Field;
        persisted?: boolean;
        message?: string;
      } | null;

      if (!response.ok) {
        setError(
          payload?.error ??
            "Your password could not be changed. Please try again.",
        );
        setField(payload?.field ?? null);
        return;
      }

      setNotice(payload?.persisted === false ? (payload.message ?? null) : null);
      setDone(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setError(
        "Could not reach the server. Check your connection and try again.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const triggerClass =
    variant === "icon"
      ? `ml-1 rounded-xl p-2 text-gray-400 transition-all hover:bg-amber-50 hover:text-amber-600 ${className}`
      : `flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 ${className}`;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className={triggerClass}
        title="Change password"
        aria-label="Change password"
      >
        <KeyRound className="h-4 w-4" />
        {variant === "labelled" && <span>Change password</span>}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-password-title"
        >
          <div
            className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm"
            onClick={() => {
              if (!submitting) close();
            }}
          />

          <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-gray-100 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <KeyRound className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="change-password-title"
                    className="text-base font-semibold text-gray-900"
                  >
                    Change password
                  </h2>
                  {email && (
                    <p className="text-xs text-gray-500">{email}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={close}
                disabled={submitting}
                className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 disabled:opacity-40"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {done ? (
              <div className="px-6 py-6">
                <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3">
                  <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-green-600" />
                  <div className="text-sm text-green-800">
                    <p className="font-semibold">Password changed</p>
                    <p className="mt-1 text-green-700">
                      Use the new password the next time you sign in. Sessions
                      that are already open on other devices stay signed in.
                    </p>
                  </div>
                </div>

                {notice && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={close}
                    className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                <div className="space-y-4 px-6 py-5">
                  <PasswordField
                    id="current-password"
                    label="Current password"
                    value={currentPassword}
                    onChange={setCurrentPassword}
                    visible={showCurrent}
                    onToggleVisible={() => setShowCurrent((v) => !v)}
                    autoComplete="current-password"
                    invalid={field === "currentPassword"}
                    inputRef={firstInputRef}
                  />

                  <PasswordField
                    id="new-password"
                    label="New password"
                    value={newPassword}
                    onChange={setNewPassword}
                    visible={showNew}
                    onToggleVisible={() => setShowNew((v) => !v)}
                    autoComplete="new-password"
                    invalid={field === "newPassword"}
                    hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
                  />

                  <PasswordField
                    id="confirm-password"
                    label="Confirm new password"
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    visible={showNew}
                    onToggleVisible={() => setShowNew((v) => !v)}
                    autoComplete="new-password"
                    invalid={field === "confirmPassword"}
                  />

                  {error && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <p className="flex items-start gap-2 text-xs text-gray-500">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Your password is stored as a bcrypt hash. Nobody — not
                      even an administrator — can read it.
                    </span>
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-gray-100 bg-gray-50 px-6 py-4">
                  <button
                    type="button"
                    onClick={close}
                    disabled={submitting}
                    className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-200 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    {submitting ? "Saving…" : "Change password"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggleVisible: () => void;
  autoComplete: string;
  invalid?: boolean;
  hint?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

function PasswordField({
  id,
  label,
  value,
  onChange,
  visible,
  onToggleVisible,
  autoComplete,
  invalid,
  hint,
  inputRef,
}: PasswordFieldProps) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-sm font-medium text-gray-700"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          className={`w-full rounded-lg border px-3 py-2 pr-10 text-sm text-gray-900 outline-none transition-colors focus:ring-2 ${
            invalid
              ? "border-red-300 focus:border-red-400 focus:ring-red-100"
              : "border-gray-300 focus:border-gray-400 focus:ring-gray-100"
          }`}
        />
        <button
          type="button"
          onClick={onToggleVisible}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 transition-colors hover:text-gray-600"
          aria-label={visible ? "Hide password" : "Show password"}
          tabIndex={-1}
        >
          {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}
