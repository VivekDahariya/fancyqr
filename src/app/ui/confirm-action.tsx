"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

/**
 * A button that does something that cannot be undone, only after a second, deliberate click. The first click only
 * asks; nothing is sent until "confirmLabel" is pressed. "Cancel" gets the focus, so pressing Enter by accident
 * cancels, and Escape cancels too. Without scripts the first button does nothing, so nothing is ever done unasked.
 * The action is a server action; the id of the thing is sent with it, and the server checks who owns it.
 */
export function ConfirmAction({
  action,
  id,
  label,
  question,
  confirmLabel,
  danger = false,
}: {
  action: (formData: FormData) => void | Promise<void>;
  id: string;
  label: string;
  question: string;
  confirmLabel: string;
  /** Draws the button in the warning color (for delete and revoke). */
  danger?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const ask = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (asking) cancel.current?.focus();
  }, [asking]);

  function close() {
    setAsking(false);
    // The question disappears, so put the focus back on the button that opened it.
    requestAnimationFrame(() => ask.current?.focus());
  }

  if (!asking) {
    return (
      <button ref={ask} type="button" onClick={() => setAsking(true)} className={`fq-btn fq-btn-small${danger ? " fq-btn-danger" : ""}`}>
        {label}
      </button>
    );
  }
  return (
    <form
      action={action}
      role="group"
      aria-label={`Confirm: ${label}`}
      className="fq-confirm"
      onKeyDown={(e: KeyboardEvent<HTMLFormElement>) => {
        if (e.key === "Escape") close();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <p role="alert">{question}</p>
      <div className="fq-btn-row">
        <button type="submit" className="fq-btn fq-btn-small fq-btn-danger">
          {confirmLabel}
        </button>
        <button ref={cancel} type="button" onClick={close} className="fq-btn fq-btn-small">
          Cancel
        </button>
      </div>
    </form>
  );
}
