import { test } from "node:test";
import assert from "node:assert/strict";
import { MEDIA_LIMITS } from "./config.ts";
import { NEAR_FULL_PERCENT, describeStorage, formatMB } from "./storage-usage.ts";

const MB = 1024 * 1024;
const CAP = MEDIA_LIMITS.accountBytes;

test("format: sizes in MB with at most one decimal", () => {
  assert.equal(formatMB(0), "0 MB");
  assert.equal(formatMB(12 * MB), "12 MB");
  assert.equal(formatMB(12.44 * MB), "12.4 MB");
  assert.equal(formatMB(12.46 * MB), "12.5 MB");
  assert.equal(formatMB(150 * MB), "150 MB");
  assert.equal(formatMB(0.1 * MB), "0.1 MB");
});

test("format: a tiny amount is said to be tiny, and nonsense is zero", () => {
  assert.equal(formatMB(1), "less than 0.1 MB");
  assert.equal(formatMB(0.09 * MB), "less than 0.1 MB");
  for (const bad of [-5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) assert.equal(formatMB(bad), "0 MB", String(bad));
});

test("describe: an empty account", () => {
  const v = describeStorage({ used: 0, unused: 0, cap: CAP });
  assert.deepEqual(v, { text: "0 MB of 150 MB used", percent: 0, level: "ok", warning: null, note: null });
});

test("describe: the text and the bar follow the use", () => {
  const v = describeStorage({ used: 75 * MB, unused: 0, cap: CAP });
  assert.equal(v.text, "75 MB of 150 MB used");
  assert.equal(v.percent, 50);
  assert.equal(v.level, "ok");
  assert.equal(v.warning, null);
});

test("describe: a warning starts at 90 percent and says how much is left", () => {
  const below = describeStorage({ used: Math.floor(CAP * 0.89), unused: 0, cap: CAP });
  assert.equal(below.level, "ok");
  assert.equal(below.warning, null);
  const at = describeStorage({ used: CAP * (NEAR_FULL_PERCENT / 100), unused: 0, cap: CAP });
  assert.equal(at.level, "near");
  assert.equal(at.warning, "Only 15 MB left.");
  const nearly = describeStorage({ used: CAP - 1, unused: 0, cap: CAP });
  assert.equal(nearly.level, "near");
  assert.equal(nearly.warning, "Only less than 0.1 MB left.");
});

test("describe: full means no room at all, and says what to do", () => {
  for (const used of [CAP, CAP + 5 * MB]) {
    const v = describeStorage({ used, unused: 0, cap: CAP });
    assert.equal(v.level, "full");
    assert.equal(v.percent, 100);
    assert.match(v.warning ?? "", /storage is full/);
    assert.match(v.warning ?? "", /Delete a surprise/);
  }
});

test("describe: unsaved uploads are explained, and only when there are some", () => {
  const some = describeStorage({ used: 20 * MB, unused: 5 * MB, cap: CAP });
  assert.match(some.note ?? "", /^5 MB of this is in uploads that are not part of a saved surprise\./);
  assert.match(some.note ?? "", /removed a day after they were made/);
  assert.equal(describeStorage({ used: 20 * MB, unused: 0, cap: CAP }).note, null);
});

test("describe: numbers that do not fit together are made to fit, never shown as nonsense", () => {
  const more = describeStorage({ used: 10 * MB, unused: 50 * MB, cap: CAP });
  assert.match(more.note ?? "", /^10 MB of this/, "unused can never be more than used");
  const negative = describeStorage({ used: -5, unused: -1, cap: CAP });
  assert.equal(negative.text, "0 MB of 150 MB used");
  assert.equal(negative.percent, 0);
  const noCap = describeStorage({ used: 5 * MB, unused: 0, cap: 0 });
  assert.equal(noCap.level, "full");
  assert.equal(noCap.percent, 100);
});
