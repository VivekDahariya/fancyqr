import Link from "next/link";

const HEADS = {
  new: { tag: "New surprise", title: "Create a surprise", lead: "Pick a look, fill the slides, choose who can open it. Its QR comes next." },
  edit: { tag: "Editing", title: "Edit surprise", lead: "Change the slides or the limits. The QR itself stays the same." },
} as const;

export type HeadKind = keyof typeof HEADS;

/** The way back, a lilac button. */
export function DashboardBack() {
  return (
    <Link className="fq-back" href="/dashboard">
      Back to dashboard
    </Link>
  );
}

/** The title of the page that makes or edits a surprise; the editor uses the same words in its own, smaller head. */
export function headTitle(kind: HeadKind): string {
  return HEADS[kind].title;
}

export function PageHead({ kind }: { kind: HeadKind }) {
  const h = HEADS[kind];
  return (
    <div className="fq-pagehead">
      <div>
        <p className="fq-tag">{h.tag}</p>
        <h1>{h.title}</h1>
        <p className="fq-muted">{h.lead}</p>
      </div>
      <p>
        <DashboardBack />
      </p>
    </div>
  );
}
