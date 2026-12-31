// Instructor choices only. Never infer a rhythm from a diagnosis, rate or case name.
export const rhythmKeys = ["SINUS", "SVT", "AF", "VT", "VF"] as const;

export interface Trace {
  version: 1;
  rate: number | null;
  p: number;
  width: number;
  jitter: number;
  chaos: number;
}

/** Frozen drawing instructions. No diagnosis, source filename or free text leaves the server. */
export function traceFor(rhythm: string | null, rate: number | null): Trace | null {
  if (rhythm === "VF")
    return { version: 1, rate: null, p: 0, width: 0, jitter: 0, chaos: 1 };
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return null;
  const base: Trace = { version: 1, rate, p: 0, width: 1, jitter: 0, chaos: 0 };
  switch (rhythm) {
    case "SINUS": return { ...base, p: 0.13 };
    case "SVT": return base;
    case "AF": return { ...base, jitter: 1 };
    case "VT": return { ...base, width: 2.4 };
    default: return null;
  }
}
