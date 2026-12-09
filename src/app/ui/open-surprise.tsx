"use client";

import { useActionState } from "react";
import { openSurpriseAction, type OpenState } from "../actions/view.ts";

export function OpenSurprise({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<OpenState, FormData>(
    openSurpriseAction,
    undefined,
  );

  if (state?.status === "ok") {
    const s = state.surprise;
    return (
      <article>
        <h2>{s.title}</h2>
        {s.textBody ? <p style={{ whiteSpace: "pre-wrap" }}>{s.textBody}</p> : null}
        <p>
          {s.scansRemaining} {s.scansRemaining === 1 ? "view" : "views"} left.
        </p>
      </article>
    );
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="token" value={token} />
      <p>Someone sent you a surprise. Opening it uses one of its limited views.</p>
      {state?.status === "error" ? <p role="alert">{state.message}</p> : null}
      <button type="submit" disabled={pending}>
        {pending ? "Opening..." : "Open it"}
      </button>
    </form>
  );
}
