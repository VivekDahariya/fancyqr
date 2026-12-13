import type { Metadata } from "next";
import { CONTACT_EMAIL, CONTACT_HREF, LEGAL_UPDATED, SITE_NAME } from "../../lib/site-info.ts";

export const metadata: Metadata = { title: "Privacy - FancyQR" };

export default function PrivacyPage() {
  return (
    <main id="main" className="fq-page fq-prose">
      <h1>Privacy</h1>
      <p className="fq-muted">Last changed {LEGAL_UPDATED}. This is a plain-language description of what {SITE_NAME} does with information.</p>
      <p>
        {SITE_NAME} is a personal, non-commercial project run by one person. It does not sell or share your information for
        advertising.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your email address and a scrambled form of your password (a one-way hash). We never
          store the password itself.
        </li>
        <li>
          <strong>Your surprises:</strong> the text, pictures, videos and drawings you add, the pixel drawing of your QR, and the
          limits you choose (how many views, how many devices, whether saving is allowed). Pictures are re-encoded when you
          upload them.
        </li>
        <li>
          <strong>Views:</strong> how many times a surprise was opened and a count per device. A device is recognised by a random
          code in a cookie. Only a one-way hash of that code is kept.
        </li>
        <li>
          <strong>Network addresses:</strong> used only to slow down abuse such as password guessing. An address is kept only as a
          one-way hash inside counters that are deleted when they expire.
        </li>
      </ul>

      <h2>Who can see your surprise</h2>
      <p>
        Your pictures and videos are not at public web addresses. The site hands them only to you, and to a device that opened
        the surprise by scanning its QR, for a short time and within the limits you set. Anyone who has your QR image can open the
        surprise within those limits, so share it only with the person it is for.
      </p>

      <h2>Pictures you turn into a QR drawing</h2>
      <p>
        When you start a QR drawing from a picture on your device, the picture is read and turned into the 64 x 64 squares inside
        your browser. The picture itself is not uploaded; only the finished drawing is saved, like any other drawing.
      </p>

      <h2>Cookies</h2>
      <ul>
        <li>
          <strong>Sign-in cookie:</strong> keeps you signed in for up to 30 days, or until you log out.
        </li>
        <li>
          <strong>Device cookie:</strong> set on a device that opens a surprise, so that the device and view limits can work. It
          lasts up to about a year.
        </li>
        <li>
          <strong>Short-lived permission cookie:</strong> lets a device that opened a surprise load its pictures and videos for
          about 30 minutes.
        </li>
      </ul>
      <p>We do not use advertising, tracking or analytics cookies, and we do not sell information.</p>

      <h2>Where it is stored</h2>
      <p>
        {SITE_NAME} runs on outside services: Vercel for hosting, Turso for the database, and Tigris for picture and video
        storage. Your information is stored with those providers and handled by them on our behalf.
      </p>

      <h2>Deleting things</h2>
      <ul>
        <li>Deleting a surprise stops its QR from working and deletes its pictures and videos.</li>
        <li>Revoking a surprise stops it from being opened without deleting it.</li>
        <li>
          If you allowed saving, a viewer can save the whole surprise as one file on their own device. We cannot reach that copy, so deleting or
          revoking a surprise does not remove it.
        </li>
        <li>
          To have your whole account removed, or to ask about your information, contact us at{" "}
          <a href={CONTACT_HREF}>{CONTACT_EMAIL}</a>.
        </li>
      </ul>

      <h2>Changes</h2>
      <p>If this changes in a way that matters, the date at the top of this page changes with it.</p>
    </main>
  );
}
