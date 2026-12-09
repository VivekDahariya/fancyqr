import assert from "node:assert/strict";
import { test } from "node:test";
import { UNAVAILABLE_MESSAGE, viewFailureMessage } from "./view-messages.ts";

test("view messages: each failure has its own non-empty message", () => {
  const messages = [
    viewFailureMessage("not_found"),
    viewFailureMessage("limit_reached"),
    viewFailureMessage("viewers_full"),
    viewFailureMessage("device_limit_reached"),
  ];
  assert.ok(messages.every((m) => m.length > 0));
  assert.equal(new Set(messages).size, 4);
});

test("view messages: not_found is generic and does not hint at revoked, deleted or expired", () => {
  const m = viewFailureMessage("not_found");
  assert.equal(m, UNAVAILABLE_MESSAGE);
  assert.doesNotMatch(m, /revok|delet|expire|exist/i);
});
