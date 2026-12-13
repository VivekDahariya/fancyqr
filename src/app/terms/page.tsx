import type { Metadata } from "next";
import { CONTACT_EMAIL, CONTACT_HREF, LEGAL_UPDATED, SITE_NAME } from "../../lib/site-info.ts";

export const metadata: Metadata = { title: "Terms - FancyQR" };

export default function TermsPage() {
  return (
    <main id="main" className="fq-page fq-prose">
      <h1>Terms</h1>
      <p className="fq-muted">Last changed {LEGAL_UPDATED}. By using {SITE_NAME} you agree to these terms.</p>

      <h2>What {SITE_NAME} is</h2>
      <p>
        {SITE_NAME} lets you make a surprise for someone and share it through a picture QR. It is a free service run by an
        individual. It may change, have limits, or stop.
      </p>

      <h2>A personal project</h2>
      <p>
        {SITE_NAME} is a personal project made by one person to practise and show what they can build. It is not a company or a
        business, and it is free. Some ideas were inspired by other apps and projects, but to the best of the author&apos;s
        knowledge no one else&apos;s code, artwork or content was copied. It is built with open-source software, and with help
        from Claude, an AI assistant made by Anthropic.
      </p>

      <h2>Your content</h2>
      <ul>
        <li>What you add stays yours. You allow {SITE_NAME} to store it and to show it to the people who open your surprise.</li>
        <li>Only add things you have the right to share, and photos or videos of other people only with their permission.</li>
        <li>
          Do not upload music, films, photos or other work that belongs to someone else unless you have their permission. You are
          responsible for what you upload.
        </li>
        <li>
          Do not add anything illegal, anything that exploits or endangers children, anything that harasses or threatens someone,
          or anything that contains malware.
        </li>
      </ul>

      <h2>Using the service</h2>
      <ul>
        <li>Keep your password to yourself. You are responsible for what happens under your account.</li>
        <li>Do not try to get around the limits (surprises, storage, views, devices), to break in, or to overload the service.</li>
        <li>
          Each account can have a limited number of surprises and a limited amount of stored pictures and videos. The limits are
          shown on your dashboard.
        </li>
      </ul>

      <h2>Removing content and accounts</h2>
      <p>
        We may remove a surprise or close an account that breaks these terms or puts the service or other people at risk. You can
        delete your surprises at any time from the dashboard.
      </p>

      <h2>No guarantees</h2>
      <p>
        {SITE_NAME} is provided as it is, for personal and non-commercial use. It may have errors, change, or stop working, and a
        surprise may stop opening if it does. As far as the law allows, the person who runs it is not responsible for any loss or
        damage that comes from using it, including lost surprises, lost files, or the site being unavailable. Keep your own copy
        of anything you care about.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or problems: <a href={CONTACT_HREF}>{CONTACT_EMAIL}</a>.
      </p>
    </main>
  );
}
