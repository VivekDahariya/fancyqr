import { ImageResponse } from "next/og";

export const size = { width: 64, height: 64 };
export const contentType = "image/png";

/** The browser tab icon: the pixel-QR mark on a violet tile. */
export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#6a35e8", borderRadius: 14 }}>
        <svg width="44" height="44" viewBox="0 0 24 24">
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
