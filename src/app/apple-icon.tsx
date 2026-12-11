import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The icon for a phone's home screen. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#6a35e8" }}>
        <svg width="120" height="120" viewBox="0 0 24 24">
          <rect x="1" y="1" width="9" height="9" rx="2" fill="#ffffff" />
          <rect x="14" y="1" width="9" height="9" rx="2" fill="#ffffff" />
          <rect x="1" y="14" width="9" height="9" rx="2" fill="#ffffff" />
          <rect x="14" y="14" width="4" height="4" rx="1" fill="#d9ccff" />
          <rect x="19" y="19" width="4" height="4" rx="1" fill="#d9ccff" />
          <rect x="19" y="14" width="4" height="4" rx="1" fill="#ffffff" />
        </svg>
      </div>
    ),
    size,
  );
}
