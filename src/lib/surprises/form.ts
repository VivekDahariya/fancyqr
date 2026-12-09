// Maps submitted form fields to the input parseNewSurprise expects. Only these five fields are
// read, so a client cannot smuggle in ownerId, shareToken, scansUsed or any other column.
// Validation itself stays in parseNewSurprise.

function toNumber(value: FormDataEntryValue | null): number {
  if (typeof value !== "string" || value.trim() === "") return Number.NaN;
  return Number(value);
}

export function surpriseInputFromForm(form: FormData): unknown {
  return {
    title: form.get("title"),
    textBody: form.get("textBody"),
    maxScans: toNumber(form.get("maxScans")),
    maxScansPerDevice: toNumber(form.get("maxScansPerDevice")),
    maxViewers: toNumber(form.get("maxViewers")),
    allowDownload: form.get("allowDownload") === "on",
  };
}
