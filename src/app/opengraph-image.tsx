import { ImageResponse } from "next/og";

export const alt = "FancyQR: surprises you can only open with a one-of-a-kind picture QR";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The picture shown when a link to the site is shared in a chat or on social media. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 96px", background: "#f6efe2", color: "#1d1a2c", border: "14px solid #1d1a2c" }}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 800, letterSpacing: 4, background: "#ffcf3f", border: "4px solid #1d1a2c", padding: "6px 18px", alignSelf: "flex-start" }}>SURPRISES WITH A SECRET KEY</div>
          <div style={{ fontSize: 132, fontWeight: 800, marginTop: 28, letterSpacing: -4 }}>FancyQR</div>
          <div style={{ fontSize: 42, color: "#5a5367", marginTop: 8, maxWidth: 640 }}>Open it only with a one-of-a-kind picture QR</div>
        </div>
        <svg width="340" height="378" viewBox="3 3 18 20" shapeRendering="crispEdges">
          <rect x="6" y="3" width="4" height="1" fill="#1d1a2c" />
          <rect x="14" y="3" width="4" height="1" fill="#1d1a2c" />
          <rect x="5" y="4" width="1" height="1" fill="#1d1a2c" />
          <rect x="6" y="4" width="2" height="1" fill="#ffffff" />
          <rect x="8" y="4" width="2" height="1" fill="#ff0000" />
          <rect x="10" y="4" width="1" height="1" fill="#1d1a2c" />
          <rect x="13" y="4" width="1" height="1" fill="#1d1a2c" />
          <rect x="14" y="4" width="2" height="1" fill="#ffffff" />
          <rect x="16" y="4" width="2" height="1" fill="#ff0000" />
          <rect x="18" y="4" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="5" width="1" height="1" fill="#1d1a2c" />
          <rect x="6" y="5" width="4" height="1" fill="#ff0000" />
          <rect x="10" y="5" width="4" height="1" fill="#1d1a2c" />
          <rect x="14" y="5" width="4" height="1" fill="#ff0000" />
          <rect x="18" y="5" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="6" width="1" height="1" fill="#1d1a2c" />
          <rect x="6" y="6" width="4" height="1" fill="#ff0000" />
          <rect x="10" y="6" width="1" height="1" fill="#1d1a2c" />
          <rect x="11" y="6" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="6" width="1" height="1" fill="#1d1a2c" />
          <rect x="14" y="6" width="4" height="1" fill="#ff0000" />
          <rect x="18" y="6" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="7" width="1" height="1" fill="#1d1a2c" />
          <rect x="6" y="7" width="4" height="1" fill="#ff0000" />
          <rect x="10" y="7" width="1" height="1" fill="#1d1a2c" />
          <rect x="11" y="7" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="7" width="1" height="1" fill="#1d1a2c" />
          <rect x="14" y="7" width="4" height="1" fill="#ff0000" />
          <rect x="18" y="7" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="8" width="6" height="1" fill="#1d1a2c" />
          <rect x="11" y="8" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="8" width="6" height="1" fill="#1d1a2c" />
          <rect x="3" y="9" width="18" height="1" fill="#1d1a2c" />
          <rect x="3" y="10" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="10" width="1" height="1" fill="#a020f0" />
          <rect x="5" y="10" width="2" height="1" fill="#ffffff" />
          <rect x="7" y="10" width="4" height="1" fill="#a020f0" />
          <rect x="11" y="10" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="10" width="7" height="1" fill="#a020f0" />
          <rect x="20" y="10" width="1" height="1" fill="#1d1a2c" />
          <rect x="3" y="11" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="11" width="7" height="1" fill="#a020f0" />
          <rect x="11" y="11" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="11" width="7" height="1" fill="#a020f0" />
          <rect x="20" y="11" width="1" height="1" fill="#1d1a2c" />
          <rect x="3" y="12" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="12" width="7" height="1" fill="#a020f0" />
          <rect x="11" y="12" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="12" width="7" height="1" fill="#a020f0" />
          <rect x="20" y="12" width="1" height="1" fill="#1d1a2c" />
          <rect x="3" y="13" width="18" height="1" fill="#1d1a2c" />
          <rect x="4" y="14" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="14" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="14" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="14" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="14" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="15" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="15" width="1" height="1" fill="#0000ff" />
          <rect x="6" y="15" width="1" height="1" fill="#ffffff" />
          <rect x="7" y="15" width="4" height="1" fill="#0000ff" />
          <rect x="11" y="15" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="15" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="15" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="16" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="16" width="1" height="1" fill="#0000ff" />
          <rect x="6" y="16" width="1" height="1" fill="#ffffff" />
          <rect x="7" y="16" width="4" height="1" fill="#0000ff" />
          <rect x="11" y="16" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="16" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="16" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="17" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="17" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="17" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="17" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="17" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="18" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="18" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="18" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="18" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="18" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="19" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="19" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="19" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="19" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="19" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="20" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="20" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="20" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="20" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="20" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="21" width="1" height="1" fill="#1d1a2c" />
          <rect x="5" y="21" width="6" height="1" fill="#0000ff" />
          <rect x="11" y="21" width="2" height="1" fill="#ffe600" />
          <rect x="13" y="21" width="6" height="1" fill="#0000ff" />
          <rect x="19" y="21" width="1" height="1" fill="#1d1a2c" />
          <rect x="4" y="22" width="16" height="1" fill="#1d1a2c" />
        </svg>
      </div>
    ),
    size,
  );
}
