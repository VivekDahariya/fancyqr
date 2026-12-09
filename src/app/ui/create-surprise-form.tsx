"use client";

import { useActionState } from "react";
import { createSurpriseAction, type SurpriseFormState } from "../actions/surprises.ts";

export type SurpriseLimits = {
  titleMax: number;
  textMax: number;
  maxScans: number;
  maxViewers: number;
};

export function CreateSurpriseForm({ limits }: { limits: SurpriseLimits }) {
  const [state, formAction, pending] = useActionState<SurpriseFormState, FormData>(
    createSurpriseAction,
    undefined,
  );

  return (
    <form action={formAction}>
      <div>
        <label htmlFor="title">Title</label>
        <input id="title" name="title" type="text" required maxLength={limits.titleMax} />
      </div>
      <div>
        <label htmlFor="textBody">Message</label>
        <textarea id="textBody" name="textBody" required maxLength={limits.textMax} rows={6} />
      </div>
      <div>
        <label htmlFor="maxScans">Total views allowed</label>
        <input
          id="maxScans"
          name="maxScans"
          type="number"
          required
          min={1}
          max={limits.maxScans}
          step={1}
          defaultValue={10}
        />
      </div>
      <div>
        <label htmlFor="maxScansPerDevice">Views allowed per device</label>
        <input
          id="maxScansPerDevice"
          name="maxScansPerDevice"
          type="number"
          required
          min={1}
          max={limits.maxScans}
          step={1}
          defaultValue={3}
        />
      </div>
      <div>
        <label htmlFor="maxViewers">Different devices allowed</label>
        <input
          id="maxViewers"
          name="maxViewers"
          type="number"
          required
          min={1}
          max={limits.maxViewers}
          step={1}
          defaultValue={3}
        />
      </div>
      <div>
        <label htmlFor="allowDownload">
          <input id="allowDownload" name="allowDownload" type="checkbox" /> Let viewers save it to
          their device
        </label>
      </div>
      {state?.error ? <p role="alert">{state.error}</p> : null}
      <button type="submit" disabled={pending}>
        {pending ? "Creating..." : "Create surprise"}
      </button>
    </form>
  );
}
