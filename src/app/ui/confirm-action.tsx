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
}: {
  action: (formData: FormData) => void | Promise<void>;
  id: string;
  label: string;
  question: string;
  confirmLabel: string;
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
      <button ref={ask} type="button" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <form
      action={action}
      role="group"
      aria-label={`Confirm: ${label}`}
      onKeyDown={(e: KeyboardEvent<HTMLFormElement>) => {
        if (e.key === "Escape") close();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <p role="alert">{question}</p>
      <button type="submit">{confirmLabel}</button>{" "}
      <button ref={cancel} type="button" onClick={close}>
        Cancel
      </button>
    </form>
  );
}
