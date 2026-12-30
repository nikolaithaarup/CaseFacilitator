import type { Trace } from "./rhythms";

// Original illustrative signals. Version 1 is also the immutable ECG print recipe.
// These are schematic graphics, not samples, diagnostic models or device controls.
const frac = (x: number) => x - Math.floor(x);
const bump = (x: number, centre: number, spread: number) =>
  Math.exp(-0.5 * ((x - centre) / spread) ** 2);

function phase(t: number, rate: number, irregularity: number) {
  const x = t * rate / 60;
  return frac(x + irregularity * (0.18 * Math.sin(2.07 * x) + 0.1 * Math.sin(3.65 * x + 1.3)));
}

export const leads = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"] as const;
// Relative QRS, terminal deflection and P/T weights. Derived limb leads use I and II.
const vectors = [
  [0.71, 0.13, 0.77], [1, 0.19, 1], [0.29, 0.06, 0.23],
  [-0.855, -0.16, -0.885], [0.21, 0.035, 0.27], [0.645, 0.125, 0.615],
  [0.15, 0.9, -0.23], [0.32, 1.05, 0.57], [0.68, 0.71, 0.8],
  [1.12, 0.39, 1.04], [1.09, 0.15, 0.85], [0.82, 0.05, 0.77],
];

export function ecg(t: number, trace: Trace, lead = 1): number {
  const [r, s, a] = vectors[lead];
  if (trace.chaos) {
    return (0.27 * Math.sin(t * 27 + Math.sin(t * 4)) + 0.14 * Math.sin(t * 32)) * r
      + a * 0.12 * Math.sin(46 * t + Math.cos(9 * t)) + s * 0.24 * Math.sin(19 * t);
  }
  if (!trace.rate) return 0;
  const period = 60 / trace.rate;
  const x = phase(t, trace.rate, trace.jitter);
  const k = Math.min(1, period / 0.62);
  const width = trace.width * k;
  const dt = (x - 0.36) * period;
  const qrs = r * (bump(dt, 0, 0.009 * width) - 0.1 * bump(dt, -0.022 * width, 0.008 * width))
    - s * bump(dt, 0.027 * width, 0.012 * width);
  const p = trace.p * bump(dt, -0.155 * k, 0.027 * k);
  const repol = (trace.width > 1 ? -0.32 : 0.26) * bump(dt, 0.24 * k, 0.055 * k);
  const noise = trace.jitter * (0.02 * Math.sin(50 * t) + 0.013 * Math.sin(36 * t));
  return qrs + a * (p + repol + noise);
}

export function pleth(t: number, pulse: number, jitter: number): number {
  if (!pulse) return 0;
  const x = frac(phase(t, pulse, jitter) - 0.46);
  return x ** 2 * Math.exp(-11.5 * x) * 137 + 0.1 * bump(x, 0.45, 0.055);
}

export function capno(t: number, rate: number): number {
  if (!rate) return 0;
  const x = frac(t * rate / 60);
  const rise = 1 / (1 + Math.exp(-72 * (x - 0.18)));
  const fall = 1 / (1 + Math.exp(92 * (x - 0.73)));
  return (0.78 + 0.24 * x) * rise * fall;
}

export function ecgSvg(trace: Trace, capturedAtEpochMs: number): string {
  if (trace.version !== 1) throw new Error("Ukendt EKG-format");
  const stamp = new Date(capturedAtEpochMs).toISOString().slice(0, 19).replace("T", " ");
  const strips = [...leads, "II"].map((lead, i) => {
    const row = i === 12 ? 3 : i % 3;
    const column = i === 12 ? 0 : Math.floor(i / 3);
    const length = i === 12 ? 1000 : 250;
    const start = 2.5 * column;
    const points = Array.from({ length: 2 * length + 1 }, (_, step) => {
      const t = start + step / 200;
      return `${step / 2},${(56 - ecg(t, trace, i === 12 ? 1 : i) * 40).toFixed(1)}`;
    });
    return `<g transform="translate(${20 + 250 * column} ${60 + row * 112})">
      <text x="3" y="15" font-weight="700">${lead}</text>
      <polyline stroke="#143044" stroke-width="1.25" fill="none" points="${points.join(" ")}"/>
    </g>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="552" viewBox="0 0 1040 552" font-family="sans-serif" font-size="14" fill="#143044">
    <defs>
      <pattern id="a" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M4 0H0V4" stroke="#f8d7d9" stroke-width=".7" fill="none"/></pattern>
      <pattern id="b" width="20" height="20" patternUnits="userSpaceOnUse"><rect width="20" height="20" fill="url(#a)"/><path d="M20 0H0V20" stroke="#ebaab0" stroke-width="1" fill="none"/></pattern>
    </defs>
    <rect width="1040" height="552" fill="#fffdfb"/>
    <text x="20" y="34" font-weight="700" font-size="17">SIMULATION · 12-aflednings-EKG</text>
    <text x="1020" y="34" text-anchor="end">Optaget ${stamp} UTC</text>
    <rect x="20" y="56" width="1000" height="452" fill="url(#b)"/>
    ${strips.join("")}
    <text x="20" y="535">Fiktiv øvelse · Skematiske kurver · Må ikke anvendes klinisk</text>
    <text x="1020" y="535" text-anchor="end">2,5 s pr. felt · 10 s rytmestribe</text>
  </svg>`;
}
