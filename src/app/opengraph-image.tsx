import { ImageResponse } from "next/og";

export const alt = "FancyQR: surprises you can only open with a one-of-a-kind picture QR";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture shown when a link to the site is shared in a chat or on social media. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 96px", background: "#100e14", color: "#f2eff7" }}>
        <svg width="140" height="140" viewBox="0 0 24 24">
          <rect x="1" y="1" width="9" height="9" rx="2" fill="#f2eff7" />
          <rect x="14" y="1" width="9" height="9" rx="2" fill="#f2eff7" />
          <rect x="1" y="14" width="9" height="9" rx="2" fill="#f2eff7" />
          <rect x="14" y="14" width="4" height="4" rx="1" fill="#a58bff" />
          <rect x="19" y="19" width="4" height="4" rx="1" fill="#a58bff" />
          <rect x="19" y="14" width="4" height="4" rx="1" fill="#f2eff7" />
        </svg>
        <div style={{ fontSize: 116, fontWeight: 800, marginTop: 36, letterSpacing: -3 }}>FancyQR</div>
        <div style={{ fontSize: 46, color: "#b0a9bd", marginTop: 12 }}>Surprises with a secret key</div>
      </div>
    ),
    size,
  );
}
