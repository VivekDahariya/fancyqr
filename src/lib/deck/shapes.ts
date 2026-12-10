import type { ShapeKind } from "./config.ts";

/** Each shape as a few SVG parts drawn in a 0..100 box. The viewer maps these to real SVG elements. */
export type ShapePart =
  | { tag: "rect"; x: number; y: number; width: number; height: number }
  | { tag: "ellipse"; cx: number; cy: number; rx: number; ry: number }
  | { tag: "polygon"; points: string }
  | { tag: "path"; d: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

function starPoints(): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const radius = i % 2 === 0 ? 50 : 21;
    const angle = (-90 + i * 36) * (Math.PI / 180);
    pts.push(`${r2(50 + radius * Math.cos(angle))},${r2(52 + radius * Math.sin(angle))}`);
  }
  return pts.join(" ");
}

const GEOMETRY: Record<ShapeKind, ShapePart[]> = {
  rect: [{ tag: "rect", x: 0, y: 0, width: 100, height: 100 }],
  circle: [{ tag: "ellipse", cx: 50, cy: 50, rx: 50, ry: 50 }],
  triangle: [{ tag: "polygon", points: "50,0 100,100 0,100" }],
  heart: [{ tag: "path", d: "M50 94 C8 62 0 38 18 18 C32 3 50 12 50 30 C50 12 68 3 82 18 C100 38 92 62 50 94 Z" }],
  star: [{ tag: "polygon", points: starPoints() }],
  line: [{ tag: "path", d: "M0 50 L100 50" }],
  arrow: [{ tag: "path", d: "M0 50 L96 50 M72 22 L100 50 L72 78" }],
};

export function shapeParts(kind: ShapeKind): ShapePart[] {
  return GEOMETRY[kind];
}
