// Maps the submitted editor form to the input createDeckSurprise expects. Only these six fields are
// read, so a client cannot smuggle in ownerId, shareToken, scansUsed or any other column.
// Validation itself stays in parseNewDeckSurprise.

function toNumber(value: FormDataEntryValue | null): number {
  if (typeof value !== "string" || value.trim() === "") return Number.NaN;
  return Number(value);
}

export function deckSurpriseInputFromForm(form: FormData): unknown {
  return {
    title: form.get("title"),
    maxScans: toNumber(form.get("maxScans")),
    maxScansPerDevice: toNumber(form.get("maxScansPerDevice")),
    maxViewers: toNumber(form.get("maxViewers")),
    allowDownload: form.get("allowDownload") === "on",
    deckJson: form.get("deck"),
  };
}
