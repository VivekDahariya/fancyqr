import { test } from "node:test";
import assert from "node:assert/strict";
import { DEV_TICKET_SECRET, MIN_SECRET_LENGTH, MSG_SECRET_MISSING, resolveTicketSecret } from "./ticket-secret.ts";

const GOOD = "s".repeat(MIN_SECRET_LENGTH);

test("secret: production uses the configured key", () => {
  assert.equal(resolveTicketSecret({ NODE_ENV: "production", MEDIA_TICKET_SECRET: GOOD }), GOOD);
});

test("secret: production refuses to run without a proper key", () => {
  for (const bad of [undefined, "", "short", "s".repeat(MIN_SECRET_LENGTH - 1), " ".repeat(64)]) {
    assert.throws(() => resolveTicketSecret({ NODE_ENV: "production", MEDIA_TICKET_SECRET: bad }), { message: MSG_SECRET_MISSING }, JSON.stringify(bad));
  }
});

test("secret: development works without any setup, with a fixed key", () => {
  assert.equal(resolveTicketSecret({ NODE_ENV: "development" }), DEV_TICKET_SECRET);
  assert.equal(resolveTicketSecret({}), DEV_TICKET_SECRET);
  assert.equal(resolveTicketSecret({ NODE_ENV: "test", MEDIA_TICKET_SECRET: "short" }), DEV_TICKET_SECRET);
});

test("secret: development uses the configured key when there is one", () => {
  assert.equal(resolveTicketSecret({ NODE_ENV: "development", MEDIA_TICKET_SECRET: GOOD }), GOOD);
});

test("secret: the development key is long enough that it is not the weak link in a mistaken deploy", () => {
  assert.ok(DEV_TICKET_SECRET.length >= MIN_SECRET_LENGTH);
});
