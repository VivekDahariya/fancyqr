/**
 * A fresh element id: "e" plus 16 random hex characters. It uses getRandomValues, which also works on
 * plain-http pages (crypto.randomUUID does not), and always satisfies the validator's id pattern.
 */
export function newElementId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let id = "e";
  for (const b of bytes) id += b.toString(16).padStart(2, "0");
  return id;
}
