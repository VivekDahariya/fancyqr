import { test } from "node:test";
import assert from "node:assert/strict";
import { rememberUnlessItFails, type Slot } from "./memo.ts";

test("setup runs once and every caller gets the same result", async () => {
  const slot: Slot<string> = {};
  let runs = 0;
  const start = async () => {
    runs += 1;
    return "db";
  };
  const [a, b] = await Promise.all([rememberUnlessItFails(slot, start), rememberUnlessItFails(slot, start)]);
  assert.equal(a, "db");
  assert.equal(b, "db");
  assert.equal(await rememberUnlessItFails(slot, start), "db");
  assert.equal(runs, 1);
});

test("a failed setup is forgotten, so the next caller starts it again", async () => {
  const slot: Slot<string> = {};
  let runs = 0;
  const start = async () => {
    runs += 1;
    if (runs === 1) throw new Error("the first attempt was cut off");
    return "db";
  };
  await assert.rejects(rememberUnlessItFails(slot, start), /cut off/);
  assert.equal(slot.current, undefined);
  assert.equal(await rememberUnlessItFails(slot, start), "db");
  assert.equal(runs, 2);
  assert.equal(await rememberUnlessItFails(slot, start), "db");
  assert.equal(runs, 2);
});

test("a late failure of an old attempt does not wipe a newer, working one", async () => {
  const slot: Slot<string> = {};
  let failOld: (e: Error) => void = () => {};
  const old = new Promise<string>((_, reject) => {
    failOld = reject;
  });
  const first = rememberUnlessItFails(slot, () => old);
  slot.current = Promise.resolve("newer"); // something replaced it meanwhile
  const newer = slot.current;
  failOld(new Error("late failure"));
  await assert.rejects(first, /late failure/);
  assert.equal(slot.current, newer);
});

test("a setup that throws at once is reported to the caller and not remembered", () => {
  const slot: Slot<string> = {};
  assert.throws(
    () =>
      rememberUnlessItFails(slot, () => {
        throw new Error("DATABASE_URL must be set in production");
      }),
    /DATABASE_URL/,
  );
  assert.equal(slot.current, undefined);
});
