/** Small pictures made of square pixels. They are decoration only, so every one is hidden from screen readers. */

// The eight colors of the QR itself (white first), in the same order the drawing board lists them.
const PALETTE = ["#ffffff", "#000000", "#ff0000", "#00c800", "#0000ff", "#ff8c00", "#ffe600", "#a020f0"];

const INK = "var(--foreground)";
const COLORS: Record<string, string> = {
  K: INK,
  R: "var(--px-red)",
  Y: "var(--px-yellow)",
  B: "var(--px-blue)",
  V: "var(--px-violet)",
  G: "var(--px-green)",
  O: "var(--px-orange)",
  W: "#ffffff",
};

// A gift box with a bow, 24 by 24 pixels. A dot is empty.
const GIFT = [
  "........................",
  "........................",
  "........................",
  "......KKKK....KKKK......",
  ".....KWWRRK..KWWRRK.....",
  ".....KRRRRKKKKRRRRK.....",
  ".....KRRRRKYYKRRRRK.....",
  ".....KRRRRKYYKRRRRK.....",
  ".....KKKKKKYYKKKKKK.....",
  "...KKKKKKKKKKKKKKKKKK...",
  "...KVWWVVVVYYVVVVVVVK...",
  "...KVVVVVVVYYVVVVVVVK...",
  "...KVVVVVVVYYVVVVVVVK...",
  "...KKKKKKKKKKKKKKKKKK...",
  "....KBBBBBBYYBBBBBBK....",
  "....KBWBBBBYYBBBBBBK....",
  "....KBWBBBBYYBBBBBBK....",
  "....KBBBBBBYYBBBBBBK....",
  "....KBBBBBBYYBBBBBBK....",
  "....KBBBBBBYYBBBBBBK....",
  "....KBBBBBBYYBBBBBBK....",
  "....KBBBBBBYYBBBBBBK....",
  "....KKKKKKKKKKKKKKKK....",
  "........................",
];

// Loose confetti around the box: [column, row, color].
const CONFETTI: [number, number, string][] = [
  [8, 0, "Y"],
  [16, 0, "B"],
  [14, 1, "G"],
  [20, 1, "V"],
  [1, 2, "G"],
  [3, 4, "B"],
  [22, 3, "O"],
  [2, 6, "O"],
  [21, 7, "G"],
  [0, 11, "Y"],
  [23, 12, "V"],
  [1, 17, "V"],
  [22, 17, "Y"],
  [0, 21, "O"],
  [23, 21, "G"],
];

type Run = { x: number; y: number; w: number; color: string };

/** Joins neighbouring pixels of one color in a row into a single rectangle, so the drawing stays small. */
function runs(rows: string[], ink: string = INK): Run[] {
  const out: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (c === ".") {
        x += 1;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w += 1;
      out.push({ x, y, w, color: c === "K" ? ink : COLORS[c] });
      x += w;
    }
  });
  return out;
}

const GIFT_RUNS = runs(GIFT);
const GIFT_CONFETTI_RUNS = runs(
  (() => {
    const rows = GIFT.map(() => Array<string>(24).fill("."));
    for (const [x, y, c] of CONFETTI) rows[y][x] = c;
    return rows.map((r) => r.join(""));
  })(),
);

function Drawing({ list, viewBox, className }: { list: Run[]; viewBox: string; className?: string }) {
  return (
    <svg className={className} viewBox={viewBox} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {list.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height="1" style={{ fill: r.color }} />
      ))}
    </svg>
  );
}

/** The brand picture: a gift box with a bow. With `confetti` it is the full square picture, without it is cropped to the box. */
export function PixelGift({ confetti = false, className }: { confetti?: boolean; className?: string }) {
  return (
    <Drawing
      className={className}
      viewBox={confetti ? "0 0 24 24" : "3 3 18 20"}
      list={confetti ? [...GIFT_CONFETTI_RUNS, ...GIFT_RUNS] : GIFT_RUNS}
    />
  );
}

// A small repeatable random number generator, so the picture below is the same on the server and in the browser.
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TICKET_SIZE = 21;
const TICKET_RUNS = (() => {
  const rand = seeded(20260);
  const rows = Array.from({ length: TICKET_SIZE }, () => Array<string>(TICKET_SIZE).fill("."));
  const bag = ["K", "K", "K", "K", "B", "R", "G", "O", "V", "Y"];
  for (let y = 0; y < TICKET_SIZE; y++) {
    for (let x = 0; x < TICKET_SIZE; x++) {
      if (rand() < 0.5) rows[y][x] = bag[Math.floor(rand() * bag.length)];
    }
  }
  // Three finder squares, as in a QR: an ink ring, a gap, and a colored core. The gap around them stays empty.
  const finder = (left: number, top: number, core: string) => {
    for (let y = -1; y <= 7; y++) {
      for (let x = -1; x <= 7; x++) {
        const px = left + x;
        const py = top + y;
        if (px < 0 || py < 0 || px >= TICKET_SIZE || py >= TICKET_SIZE) continue;
        const ring = x === 0 || x === 6 || y === 0 || y === 6;
        const inside = x >= 2 && x <= 4 && y >= 2 && y <= 4;
        rows[py][px] = x < 0 || y < 0 || x > 6 || y > 6 ? "." : ring ? "K" : inside ? core : ".";
      }
    }
  };
  finder(0, 0, "R");
  finder(TICKET_SIZE - 7, 0, "B");
  finder(0, TICKET_SIZE - 7, "G");
  // The picture sits on a card that stays light in dark mode, so its ink is a fixed dark color.
  return runs(
    rows.map((r) => r.join("")),
    "#1d1a2c",
  );
})();

/** A pretend pixel QR in the brand colors, for the top of the home page. */
export function PixelTicket({ className }: { className?: string }) {
  return <Drawing className={className} viewBox={`0 0 ${TICKET_SIZE} ${TICKET_SIZE}`} list={TICKET_RUNS} />;
}

/** The eight colors of the QR as a row of small squares. */
export function PaletteStrip({ className }: { className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      {PALETTE.map((color) => (
        <i key={color} style={{ background: color }} />
      ))}
    </span>
  );
}
