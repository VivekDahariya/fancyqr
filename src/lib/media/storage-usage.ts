// How an account's storage is shown to its owner. Pure, so the words and the numbers can be tested.

const MB = 1024 * 1024;

export type StorageUsage = {
  /** Everything the account has uploaded, in bytes (saved surprises and unused uploads together). */
  used: number;
  /** The part of `used` that no saved surprise uses yet. */
  unused: number;
  /** The most the account may hold. */
  cap: number;
};

export function formatMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / MB;
  if (mb < 0.1) return "less than 0.1 MB";
  return `${Math.round(mb * 10) / 10} MB`;
}

export type StorageView = {
  text: string;
  /** 0..100, for the bar. */
  percent: number;
  level: "ok" | "near" | "full";
  warning: string | null;
  note: string | null;
};

/** A bar is not worth a warning until it is nearly full. */
export const NEAR_FULL_PERCENT = 90;

export function describeStorage(u: StorageUsage): StorageView {
  const cap = u.cap > 0 ? u.cap : 0;
  const used = Math.max(0, u.used);
  const unused = Math.min(used, Math.max(0, u.unused));
  const left = Math.max(0, cap - used);
  const exact = cap === 0 ? 100 : (used / cap) * 100;
  const percent = Math.min(100, Math.max(0, Math.round(exact)));
  const level = left === 0 ? "full" : exact >= NEAR_FULL_PERCENT ? "near" : "ok";
  const warning =
    level === "full"
      ? "Your storage is full. Delete a surprise you no longer need to make room."
      : level === "near"
        ? `Only ${formatMB(left)} left.`
        : null;
  const note =
    unused > 0
      ? `${formatMB(unused)} of this is in uploads that are not part of a saved surprise. They are removed a day after they were made, when you next upload.`
      : null;
  return { text: `${formatMB(used)} of ${formatMB(cap)} used`, percent, level, warning, note };
}
