// A camera sees the same code many times a second, and a single frame can be misread (motion blur, a cell caught
// between two colors). A code is only accepted once the same reading has come up twice in a row; a frame in which
// nothing was found does not break the run (a hand shakes), but a longer gap does.

export type Agreement = {
  /** Feed one frame's result (a key identifying what was read, or null when nothing was). Returns the key once it is confirmed. */
  push(key: string | null): string | null;
  reset(): void;
};

export function createAgreement(options: { needed?: number; maxGap?: number } = {}): Agreement {
  const needed = options.needed ?? 2;
  const maxGap = options.maxGap ?? 6;
  let last: string | null = null;
  let count = 0;
  let gap = 0;
  return {
    push(key) {
      if (key === null) {
        gap++;
        if (gap > maxGap) {
          last = null;
          count = 0;
        }
        return null;
      }
      gap = 0;
      if (key === last) count++;
      else {
        last = key;
        count = 1;
      }
      return count >= needed ? key : null;
    },
    reset() {
      last = null;
      count = 0;
      gap = 0;
    },
  };
}
