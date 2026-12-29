// Fisher–Yates on a copy. `random` is injectable so tests can pin the order.
export function shuffled<T>(a: readonly T[], random = Math.random): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
