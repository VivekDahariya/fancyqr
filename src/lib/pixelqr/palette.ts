// The 8 colors a cell can have. A cell's value (0-7) is its index in this list.
// 0 = white and 1 = black on purpose: in the machine-readable border, white is bit 0 and black is bit 1.
export const PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [255, 255, 255], // 0 white
  [0, 0, 0], // 1 black
  [255, 0, 0], // 2 red
  [0, 200, 0], // 3 green
  [0, 0, 255], // 4 blue
  [255, 140, 0], // 5 orange
  [255, 230, 0], // 6 yellow
  [160, 32, 240], // 7 violet
];

export const COLOR_COUNT = PALETTE.length;
export const WHITE = 0;
export const BLACK = 1;
