"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { loginAction, signupAction, type FormState } from "../actions/auth.ts";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    isSignup ? signupAction : loginAction,
    undefined,
  );

  // The email is kept in state so it survives the form reset that follows a failed attempt; the password never is.
  const [email, setEmail] = useState("");

  return (
    <form action={formAction} className="fq-card">
      <div className="fq-field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>
      <div className="fq-field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          required
          minLength={isSignup ? 8 : undefined}
          maxLength={isSignup ? 128 : 1024}
        />
      </div>
      {state?.error ? (
        <p role="alert" className="fq-error">
          {state.error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className="fq-btn fq-btn-primary" style={{ width: "100%" }}>
        {pending ? "Please wait..." : isSignup ? "Create account" : "Log in"}
      </button>
      <p className="fq-muted" style={{ marginTop: "1rem", marginBottom: 0, textAlign: "center" }}>
        {isSignup ? (
          <>
            Already have an account? <Link href="/login" className="fq-link">
              Log in
            </Link>
          </>
        ) : (
          <>
            New here? <Link href="/signup" className="fq-link">
              Create an account
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
