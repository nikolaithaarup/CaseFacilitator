import { buildCanonicalDeviceEvent } from "../../integrations/deviceEvents";
import { applyDevice, invalidateDevice, monitorView, type Device, type DeviceCommand, type Kind } from "../device";
import { ecgSvg } from "../signals";

type Context = Parameters<typeof applyDevice>[2];
const scope: Context = {
  sessionId: "exercise-a", patientId: "fictional-a", deviceId: "monitor-a",
  eventId: "op-a", now: 1000, rhythm: "SINUS",
  vitals: { hr: 85, spo2: 96, rr: 14, etco2: 4.7, btSys: 122, btDia: 76, bs: 4.8, temp: 36.3 },
};
const turnOn = applyDevice(null, { op: "power", on: true }, { ...scope, eventId: "power" }).device;
const begin = (kind: Kind, device = turnOn) => applyDevice(device, { op: "measure", kind }, scope).device;
const startCharge = () => applyDevice(turnOn, { op: "charge", joules: 120 }, scope).device;
const after = (device: Device, op: "finish" | "cancel" | "shock", now: number, patch: Partial<Context> = {}) =>
  applyDevice(device, { op, operationId: "op-a" }, { ...scope, now, eventId: op, ...patch });
const finish = (device: Device, patch: Partial<Context> = {}) => after(device, "finish", device.operation!.dueAt, patch);

describe("training monitor authority", () => {
  it("can discharge immediately while charging, including before the ready timestamp", () => {
    const charging = startCharge();
    const cancelled = after(charging, "cancel", 1001);
    expect(cancelled.device.phase).toBe("discharged");
    expect(cancelled.device.operation).toBeNull();
    expect(cancelled.type).toBeUndefined();
    expect(() => after(cancelled.device, "finish", 5000)).toThrow();
    expect(() => after(cancelled.device, "shock", 5000)).toThrow();
  });

  it("requires a confirmed charge and consumes it exactly once", () => {
    const charging = startCharge();
    expect(() => after(charging, "finish", 3999)).toThrow();
    expect(() => after(charging, "shock", 4001)).toThrow();
    const charged = finish(charging);
    expect(charged.type).toBe("DEFIB_CHARGE");
    expect(() => after(charged.device, "finish", 4001)).toThrow();
    expect(() => begin("NIBP", charged.device)).toThrow();
    const shock = after(charged.device, "shock", 5000);
    expect(shock.type).toBe("DEFIB_SHOCK");
    expect(shock.payload).toEqual({ joules: 120, chargeId: "op-a" });
    expect(shock.device.operation).toBeNull();
    expect(() => after(shock.device, "shock", 5001)).toThrow();
    const discharged = after(charged.device, "cancel", 5000).device;
    expect(() => after(discharged, "shock", 5001)).toThrow();
  });

  it("rejects expired, re-ordered, foreign and replaced charge operations", () => {
    const charging = startCharge();
    const charged = finish(charging).device;
    expect(() => after(charging, "finish", 16000)).toThrow();
    expect(() => after(charged, "shock", charged.operation!.expiresAt)).toThrow();
    for (const key of ["sessionId", "patientId", "deviceId"] as const) {
      expect(() => after(charged, "shock", 5100, { [key]: "other" })).toThrow();
    }
    const discharged = after(charged, "cancel", 5000).device;
    const another = applyDevice(discharged, { op: "charge", joules: 100 }, { ...scope, eventId: "op-b", now: 6000 });
    const ready = applyDevice(another.device, { op: "finish", operationId: "op-b" }, { ...scope, now: 9100 });
    expect(() => after(ready.device, "shock", 9200)).toThrow();
    expect(() => after(ready.device, "cancel", 9300)).toThrow();
  });

  it.each(["SAT", "ETCO2", "NIBP", "TEMP", "BS", "EKG12", "CHARGE"] as const)(
    "%s loses its completion authority after power-off, cancellation, pause or patient change", kind => {
      const pending = kind === "CHARGE" ? startCharge() : begin(kind);
      const due = pending.operation!.dueAt;
      const off = applyDevice(pending, { op: "power", on: false }, { ...scope, now: 1002 }).device;
      const restarted = applyDevice(off, { op: "power", on: true }, { ...scope, now: 1003 }).device;
      const cancelled = after(pending, "cancel", 1004).device;
      for (const device of [off, restarted, cancelled, invalidateDevice(pending)]) {
        expect(() => after(device, "finish", due)).toThrow();
        expect(device.captures).toEqual({});
      }
      expect(() => finish(pending, { patientId: "other-patient" })).toThrow();
      expect(() => after(pending, "finish", due + 10000)).toThrow();
    },
  );

  it("does not accept fabricated measurements, client-supplied energy, invalid sensors or prototype keys", () => {
    const commands = [
      { op: "measure", kind: "constructor" }, { op: "measure", kind: "__proto__" },
      { op: "charge", joules: 999 }, { op: "charge", joules: "120" }, { op: "shock", charged: true },
      { op: "sensor", sensor: "ecg", quality: "bad" }, { op: "sensor", sensor: "__proto__", quality: "off" },
      { op: "power", on: 0 }, { op: "capture", payload: { spo2: 98 } },
    ];
    for (const cmd of commands)
      expect(() => applyDevice(turnOn, cmd as DeviceCommand, scope)).toThrow();
  });

  it("isolates live channels from unreleased and disconnected data, and labels artefact", () => {
    const off = monitorView(null, scope.vitals, scope.rhythm);
    expect(Object.values(off.live).every(x => x === null)).toBe(true);
    const on = monitorView(turnOn, scope.vitals, scope.rhythm);
    expect(on.live).toMatchObject({ hr: 85, spo2: null, pulse: null, etco2: null, rr: null });
    expect(JSON.stringify(on)).not.toMatch(/SINUS|btSys|temp|diagnosis/);
    const noisy = applyDevice(turnOn, { op: "sensor", sensor: "pleth", quality: "artifact" }, scope).device;
    expect(monitorView(noisy, scope.vitals, null).live.spo2).toBeNull();
    const attempt = applyDevice(noisy, { op: "measure", kind: "SAT" }, scope);
    expect(attempt.device.phase).toBe("error");
    expect(attempt.type).toBeUndefined();
  });

  it("keeps unavailable readings distinct from true zero and never invents a default rhythm", () => {
    const empty = finish(begin("TEMP"), { vitals: {} });
    expect(empty.device.phase).toBe("error");
    expect(empty.type).toBeUndefined();
    expect(finish(begin("ETCO2"), { vitals: { rr: 14, etco2: NaN } }).type).toBeUndefined();
    expect(finish(begin("NIBP"), { vitals: { btSys: 110 } }).type).toBeUndefined();
    expect(finish(begin("SAT"), { vitals: { hr: 70 } }).type).toBeUndefined();
    const partial = finish(begin("ETCO2"), { vitals: { rr: NaN, etco2: 0 } });
    expect(partial.payload).toEqual({ rr: null, etco2: 0 });
    expect(partial.device.captures.ETCO2?.values).toEqual(partial.payload);
    expect(finish(begin("BS"), { vitals: { bs: 0 } }).payload).toEqual({ bs: 0 });
    expect(finish(begin("EKG12"), { rhythm: null }).type).toBeUndefined();
    expect(monitorView(turnOn, {}, null).live.trace).toBeNull();
    expect(monitorView(turnOn, { hr: 0 }, "SINUS").live.trace).toBeNull();
  });

  it("uses the same capture for monitor, timeline and canonical event after later live adjustments", () => {
    const result = finish(begin("SAT"));
    const shot = result.device.captures.SAT!;
    const event = buildCanonicalDeviceEvent({
      sessionId: scope.sessionId, sourceDeviceId: scope.deviceId, eventId: shot.id,
      type: result.type!, payload: result.payload!, measuredAtEpochMs: shot.at,
    });
    const reloaded = monitorView(JSON.parse(JSON.stringify(result.device)), { spo2: 84, hr: 109 }, "AF");
    expect(event.eventId).toBe(shot.id);
    expect(event.measuredAtEpochMs).toBe(shot.at);
    expect(event.values.spo2Percent).toBe(shot.values.spo2);
    expect(event.values.heartRateBpm).toBe(shot.values.hr);
    expect(reloaded.captures.SAT?.values).toEqual({ spo2: 96, hr: 85 });
    expect(reloaded.live).toMatchObject({ spo2: 84, hr: 109 });
  });

  it("freezes the 12-lead recipe, export and timestamp across rhythm changes, power cycles and reload", () => {
    const result = finish(begin("EKG12"));
    const shot = result.device.captures.EKG12!;
    const svg = ecgSvg(shot.trace!, shot.at);
    expect(result.payload).toEqual({ traceId: shot.id, trace: shot.trace });
    expect(svg.match(/<polyline/g)).toHaveLength(13);
    expect(svg).not.toContain("SINUS");
    const off = applyDevice(result.device, { op: "power", on: false }, { ...scope, now: 14000 }).device;
    const on = applyDevice(off, { op: "power", on: true }, { ...scope, now: 15000 }).device;
    const restored = monitorView(JSON.parse(JSON.stringify(on)), { hr: 160 }, "VT");
    const saved = restored.captures.EKG12!;
    expect(ecgSvg(saved.trace!, saved.at)).toBe(svg);
    expect(ecgSvg(restored.live.trace!, saved.at)).not.toBe(svg);
    expect(JSON.stringify(restored)).not.toMatch(/SINUS|VT/);
  });
});
