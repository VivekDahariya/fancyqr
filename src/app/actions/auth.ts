"use server";

import { redirect } from "next/navigation";
import { getDb } from "../../db/index.ts";
import { logIn, signUp } from "../../lib/auth/accounts.ts";
import {
  clearSessionCookie,
  readSessionCookie,
  setSessionCookie,
} from "../../lib/auth/cookies.ts";
import { checkLoginAllowed, checkSignupAllowed } from "../../lib/auth/limits.ts";
import { getClientIp } from "../../lib/auth/request-ip.ts";
import { createSession, deleteSession } from "../../lib/auth/session.ts";

export type FormState = { error?: string } | undefined;

async function startSession(userId: string): Promise<void> {
  const db = await getDb();
  // A fresh session on every login/signup; drop any old one so a session id is never reused.
  const old = await readSessionCookie();
  if (old) await deleteSession(db, old);
  const { token, expiresAt } = await createSession(db, userId);
  await setSessionCookie(token, expiresAt);
}

export async function signupAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const db = await getDb();
  const gate = await checkSignupAllowed(db, { ip: await getClientIp() });
  if (!gate.ok) return { error: gate.error };
  const result = await signUp(db, {
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!result.ok) return { error: result.error };
  await startSession(result.user.id);
  redirect("/dashboard"); // redirect() throws internally, so it must stay outside any try/catch
}

export async function loginAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const db = await getDb();
  const gate = await checkLoginAllowed(db, {
    ip: await getClientIp(),
    email: formData.get("email"),
  });
  if (!gate.ok) return { error: gate.error };
  const result = await logIn(db, {
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!result.ok) return { error: result.error };
  await startSession(result.user.id);
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  const token = await readSessionCookie();
  if (token) await deleteSession(await getDb(), token);
  await clearSessionCookie();
  redirect("/login");
}
