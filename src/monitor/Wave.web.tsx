import { useEffect, useRef } from "react";
import type { MonitorView, Sensor } from "./device";
import { capno, ecg, pleth } from "./signals";

interface Props {
  sensor: Sensor;
  view: MonitorView;
  running: boolean;
  elapsedMs: number;
}

const specs = {
  ecg: { name: "EKG", lead: "II", color: "#77f5ac", unit: "HF /min" },
  pleth: { name: "Pleth", lead: "", color: "#65dafa", unit: "SpO₂ %" },
  capno: { name: "Kapnogram", lead: "", color: "#ffcf69", unit: "EtCO₂ kPa" },
};

export function reading(n?: number | null): string {
  return n == null ? "—" : String(n).replace(".", ",");
}

function waveform({ view: { live: v, sensors }, sensor }: Props): ((time: number) => number) | null {
  if (sensors[sensor] === "off") return null;
  if (sensors[sensor] === "artifact") {
    return t => 0.21 * Math.sin(t * 41) + 0.15 * Math.sin(t * 93) + 0.09 * Math.sin(t * 114);
  }
  if (sensor === "ecg") {
    const trace = v.trace;
    return trace ? t => ecg(t, trace) * 0.59 - 0.21 : null;
  }
  if (sensor === "pleth") {
    const { pulse, spo2 } = v;
    return pulse != null && pulse > 0 && spo2 != null
      ? t => pleth(t, pulse, v.trace?.jitter ?? 0) - 0.34 : null;
  }
  const { rr, etco2 } = v;
  return rr != null && rr > 0 && etco2 != null
    ? t => (etco2 === 0 ? 0 : capno(t, rr) * 0.74) - 0.32 : null;
}

export function Wave(props: Props) {
  const { sensor, view, running } = props;
  const { color, name, lead, unit } = specs[sensor];
  const canvas = useRef<HTMLCanvasElement>(null);
  const model = useRef(props);
  const quality = view.sensors[sensor];
  const available = !!waveform(props);
  const status = quality === "off" ? "Frakoblet" : quality === "artifact" ? "Artefakt"
    : !available ? "Ingen kurve" : running ? "Live" : "Frosset";
  const { live } = view;
  const value = sensor === "ecg" ? live.hr : sensor === "pleth" ? live.spo2 : live.etco2;
  useEffect(() => { model.current = props; });
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let frame = 0, last = -Infinity, anchor = performance.now(), clock = model.current.elapsedMs;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < (reduced.matches || !running || !available ? 250 : 1000 / 30)) return;
      last = now;
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(width * ratio), h = Math.round(height * ratio);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const sample = waveform(model.current);
      if (!sample) return;
      // The sweep is cosmetic only. It never writes a reading or fires a command.
      if (model.current.elapsedMs !== clock) { clock = model.current.elapsedMs; anchor = now; }
      const seconds = reduced.matches ? 0 : (clock + (running ? Math.min(1000, now - anchor) : 0)) / 1000;
      const duration = sensor === "capno" ? 9 : Math.max(3, Math.min(7, width / 100));
      const cursor = reduced.matches ? width : width * ((seconds / duration) % 1);
      const step = Math.min(1, width / (duration * 190));
      ctx.lineWidth = width < 360 ? 1.65 : 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.strokeStyle = color;
      ctx.shadowBlur = 4;
      ctx.shadowColor = color + "70";
      ctx.beginPath();
      let penDown = false;
      for (let x = 0; x < width; x += step) {
        const distance = (cursor - x + width) % width;
        if (!reduced.matches && distance > width - 18) { penDown = false; continue; }
        const t = seconds - distance * duration / width;
        const y = height * (0.5 - sample(t));
        if (penDown) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        penDown = true;
      }
      ctx.stroke();
    };
    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [sensor, color, available, running]);
  return <section className="cfm-wave" style={{ color }} aria-label={name}>
    <div className="cfm-scope">
      <div className="cfm-legend"><b>{name} {lead}</b><span>{status}</span></div>
      <div className="cfm-plot"><canvas ref={canvas} aria-hidden="true"/></div>
    </div>
    <div className="cfm-value">
      <span>{unit}</span>
      <strong>{reading(value)}</strong>
      {sensor === "pleth" && <span>Puls {reading(live.pulse)}</span>}
      {sensor === "capno" && <span>RF {reading(live.rr)}</span>}
    </div>
  </section>;
}
