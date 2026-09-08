import { test, expect } from "bun:test";
import { loadGlobalModule } from "./helpers.js";

const { AccelEqModel: M } = loadGlobalModule("src/js/pages/settings/accel_eq_model.js");

test("valid curve passes through sorted", () => {
  const r = M.validateCurve({ bp: [0, 10, 25, 40], v: [1.6, 1.2, 0.8, 0.6] }, M.MAX_ACCEL_CEIL);
  expect(r).toEqual({ bp: [0, 10, 25, 40], v: [1.6, 1.2, 0.8, 0.6] });
});

test("unsorted speeds are sorted together with their values", () => {
  const r = M.validateCurve({ bp: [40, 0, 10], v: [0.6, 1.6, 1.2] }, M.MAX_ACCEL_CEIL);
  expect(r).toEqual({ bp: [0, 10, 40], v: [1.6, 1.2, 0.6] });
});

test("values clamped to ceiling and floor", () => {
  const r = M.validateCurve({ bp: [0, 20], v: [99, -5] }, M.MAX_ACCEL_CEIL);
  expect(r.v).toEqual([M.MAX_ACCEL_CEIL, 0]);
});

test("speeds clamped to [0, SPEED_CEIL]", () => {
  const r = M.validateCurve({ bp: [-5, 999], v: [1.0, 0.5] }, M.MAX_ACCEL_CEIL);
  expect(r.bp).toEqual([0, M.SPEED_CEIL]);
});

test("too few / too many points rejected", () => {
  expect(M.validateCurve({ bp: [0], v: [1.6] }, M.MAX_ACCEL_CEIL)).toBeNull();
  const tooMany = Array.from({ length: M.MAX_PTS + 1 }, (_, i) => i);
  expect(M.validateCurve({ bp: tooMany, v: tooMany.map(() => 1) }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("mismatched lengths rejected", () => {
  expect(M.validateCurve({ bp: [0, 10], v: [1.6] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("duplicate / too-close speeds rejected (min gap)", () => {
  expect(M.validateCurve({ bp: [10, 10], v: [1, 0.9] }, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve({ bp: [10, 10.2], v: [1, 0.9] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("non-numeric / non-finite rejected", () => {
  expect(M.validateCurve({ bp: [0, "x"], v: [1.6, 1.2] }, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve({ bp: [0, Infinity], v: [1.6, 1.2] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("null / non-object rejected", () => {
  expect(M.validateCurve(null, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve([1, 2], M.MAX_ACCEL_CEIL)).toBeNull();
});

const pts = (arr) => arr.map(([speed, value]) => ({ speed, value }));

test("clampDragged keeps min gap from left neighbor", () => {
  const p = pts([[0, 1.6], [10, 1.2], [25, 0.8]]);
  // drag middle point down toward the left neighbor (0) past the min gap
  const r = M.clampDragged(p, 1, 0.1, 1.0, M.MAX_ACCEL_CEIL);
  expect(r.speed).toBeCloseTo(0 + M.MIN_GAP, 6);
  expect(r.value).toBe(1.0);
});

test("clampDragged keeps min gap from right neighbor", () => {
  const p = pts([[0, 1.6], [10, 1.2], [25, 0.8]]);
  const r = M.clampDragged(p, 1, 99, 0.5, M.MAX_ACCEL_CEIL);
  expect(r.speed).toBeCloseTo(25 - M.MIN_GAP, 6);
});

test("clampDragged clamps value to ceiling and speed range for endpoints", () => {
  const p = pts([[0, 1.6], [40, 0.6]]);
  const left = M.clampDragged(p, 0, -10, 99, M.MAX_ACCEL_CEIL);
  expect(left.speed).toBe(0);
  expect(left.value).toBe(M.MAX_ACCEL_CEIL);
  const right = M.clampDragged(p, 1, 999, 1.0, M.MAX_ACCEL_CEIL);
  expect(right.speed).toBe(M.SPEED_CEIL);
});

test("interpValue is linear and clamps to endpoints", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  expect(M.interpValue(p, 20)).toBeCloseTo(1.5, 6);
  expect(M.interpValue(p, -5)).toBe(2.0);
  expect(M.interpValue(p, 99)).toBe(1.0);
});

test("addPointAtLargestGap lands on the line and increments count", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  const r = M.addPointAtLargestGap(p);
  expect(r.points.length).toBe(3);
  expect(r.points[r.index].speed).toBeCloseTo(20, 6);
  expect(r.points[r.index].value).toBeCloseTo(1.5, 6); // midpoint = on the line
});

test("canAddPoint false at MAX_PTS", () => {
  const full = pts(Array.from({ length: M.MAX_PTS }, (_, i) => [i * 2, 1.0]));
  expect(M.canAddPoint(full)).toBe(false);
  expect(M.addPointAtLargestGap(full)).toBeNull();
});

test("addPointAtSpeed interpolates and respects min gap", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  const r = M.addPointAtSpeed(p, 10, M.MAX_ACCEL_CEIL);
  expect(r.points[r.index].speed).toBeCloseTo(10, 6);
  expect(r.points[r.index].value).toBeCloseTo(1.75, 6);
  // too close to an existing point → rejected
  expect(M.addPointAtSpeed(p, 0.1, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("removePoint removes, but not below MIN_PTS", () => {
  const p = pts([[0, 2.0], [20, 1.5], [40, 1.0]]);
  expect(M.removePoint(p, 1).length).toBe(2);
  expect(M.removePoint(pts([[0, 2.0], [40, 1.0]]), 0)).toBeNull();
});

test("msToMph", () => {
  expect(M.msToMph(10)).toBeCloseTo(22.37, 2);
});

test("curveToPoints / pointsToCurve round-trip", () => {
  const c = { bp: [0, 20, 40], v: [2.0, 1.5, 1.0] };
  const p = M.curveToPoints(c);
  expect(p).toEqual([{ speed: 0, value: 2.0 }, { speed: 20, value: 1.5 }, { speed: 40, value: 1.0 }]);
  expect(M.pointsToCurve(p)).toEqual(c);
});

test("seedDoc has one Stock profile (no stored curve), personality off", () => {
  const d = M.seedDoc();
  expect(d.profiles.length).toBe(1);
  expect(d.profiles[0].name).toBe("Stock");
  expect(d.profiles[0].max).toBeUndefined();   // Stock is a live mirror
  expect(d.use_personality).toBe(false);
});

test("parseDoc tolerates JSON string and object, falls back when junk", () => {
  const obj = M.seedDoc();
  expect(M.parseDoc(JSON.stringify(obj)).profiles[0].name).toBe("Stock");
  expect(M.parseDoc(obj).profiles[0].name).toBe("Stock");
  expect(M.parseDoc(null).profiles.length).toBe(1);       // seeded
  expect(M.parseDoc("not json").profiles.length).toBe(1); // seeded
  expect(M.parseDoc({ profiles: [] }).profiles.length).toBe(1); // empty → seeded
});

test("serializeDoc does not stamp a schema version (dropped)", () => {
  const s = M.serializeDoc({ profiles: [{ name: "X" }] });
  expect("version" in JSON.parse(s)).toBe(false);
});

test("uniqueName avoids collisions", () => {
  const d = { profiles: [{ name: "Profile 1" }, { name: "Profile 2" }] };
  expect(M.uniqueName(d, "Profile")).toBe("Profile 3");
});

test("resolveEffectiveName follows personality only when enabled+mapped", () => {
  const d = {
    use_personality: true,
    personality_map: { "0": "Sport", "1": "Stock", "2": "Eco" },
    profiles: [{ name: "Stock" }, { name: "Sport" }, { name: "Eco" }],
  };
  expect(M.resolveEffectiveName(d, "Manual", 0)).toBe("Sport");
  expect(M.resolveEffectiveName({ ...d, use_personality: false }, "Manual", 0)).toBe("Manual");
  expect(M.resolveEffectiveName({ ...d, personality_map: { "0": "Sport" } }, "Manual", 1)).toBe("Manual");
});

test("addProfile seeded from stock; deleteProfile never leaves zero", () => {
  let d = M.seedDoc();
  const added = M.addProfile(d, {});
  expect(added.doc.profiles.length).toBe(2);
  expect(added.name).not.toBe("Stock");
  // delete down to the last → re-seeds
  let d2 = { version: 1, use_personality: false, personality_map: {}, profiles: [{ name: "Only", max: M.stockCurve("max") }] };
  const del = M.deleteProfile(d2, "Only");
  expect(del.doc.profiles.length).toBe(1);
  expect(del.doc.profiles[0].name).toBe("Stock");
});

test("renameProfile rejects duplicate / empty names", () => {
  const d = { profiles: [{ name: "A" }, { name: "B" }] };
  expect(M.renameProfile(d, "A", "B")).toBeNull();
  expect(M.renameProfile(d, "A", "")).toBeNull();
  expect(M.renameProfile(d, "A", "C").profiles[0].name).toBe("C");
});

// Fix 1: personality_map remapping on rename/delete
test("renameProfile remaps personality_map entries pointing at oldName", () => {
  const d = {
    profiles: [{ name: "Sport" }, { name: "Eco" }],
    personality_map: { "0": "Sport", "1": "Eco", "2": "Sport" },
  };
  const out = M.renameProfile(d, "Sport", "Turbo");
  expect(out.personality_map).toEqual({ "0": "Turbo", "1": "Eco", "2": "Turbo" });
  expect(out.profiles[0].name).toBe("Turbo");
});

test("deleteProfile removes personality_map entries for the deleted name", () => {
  const d = {
    profiles: [{ name: "Sport" }, { name: "Eco" }, { name: "Stock" }],
    personality_map: { "0": "Sport", "1": "Eco", "2": "Stock" },
  };
  const r = M.deleteProfile(d, "Sport");
  expect(r.doc.personality_map).toEqual({ "1": "Eco", "2": "Stock" });
  // profiles no longer contain Sport
  expect(r.doc.profiles.find((p) => p.name === "Sport")).toBeUndefined();
});

// Stock is the protected default: not renamable / not deletable
test("renameProfile refuses to rename the Stock default", () => {
  const d = { profiles: [{ name: M.STOCK_NAME }, { name: "Sport" }] };
  expect(M.renameProfile(d, M.STOCK_NAME, "Custom")).toBeNull();
});

test("renameProfile refuses to rename another profile onto Stock", () => {
  const d = { profiles: [{ name: M.STOCK_NAME }, { name: "Sport" }] };
  expect(M.renameProfile(d, "Sport", M.STOCK_NAME)).toBeNull();
});

test("deleteProfile refuses to delete the Stock default (doc unchanged)", () => {
  const d = { profiles: [{ name: M.STOCK_NAME }, { name: "Sport" }], personality_map: {} };
  const r = M.deleteProfile(d, M.STOCK_NAME);
  expect(r.doc.profiles.map((p) => p.name)).toEqual([M.STOCK_NAME, "Sport"]);
  expect(r.activeFallback).toBe(M.STOCK_NAME);
});

// Fix 2: serializeDoc sanitizes invalid/out-of-range curves
test("serializeDoc drops profile max curve when it is invalid (too few points)", () => {
  const doc = {
    use_personality: false,
    personality_map: {},
    profiles: [
      {
        name: "Bad",
        max: { bp: [0], v: [9] },          // invalid: only 1 point → dropped
        turn: { bp: [20, 40], v: [1, 1] }, // turn channel removed → never written
      },
    ],
  };
  const parsed = JSON.parse(M.serializeDoc(doc));
  expect(parsed.profiles[0].max).toBeUndefined();
  expect(parsed.profiles[0].turn).toBeUndefined();
});

test("serializeDoc normalizes out-of-order / over-ceiling max curve", () => {
  const doc = {
    use_personality: false,
    personality_map: {},
    profiles: [
      {
        name: "Clamped",
        max: { bp: [40, 0], v: [99, 0.5] },  // unsorted + over ceiling
      },
    ],
  };
  const parsed = JSON.parse(M.serializeDoc(doc));
  const m = parsed.profiles[0].max;
  expect(m.bp[0]).toBe(0);
  expect(m.bp[1]).toBe(40);
  expect(m.v[1]).toBe(M.MAX_ACCEL_CEIL);  // clamped
});

test("serializeDoc does not mutate the input doc", () => {
  const origMax = { bp: [0, 10], v: [99, 0.5] };
  const doc = {
    use_personality: false,
    personality_map: {},
    profiles: [{ name: "X", max: origMax }],
  };
  M.serializeDoc(doc);
  expect(doc.profiles[0].max).toBe(origMax);           // same reference
  expect(doc.profiles[0].max.v[0]).toBe(99);           // value unchanged
});

test("speedToDisplay converts m/s to km/h and mph", () => {
  expect(M.speedToDisplay(10, "kmh")).toBeCloseTo(36, 6);
  expect(M.speedToDisplay(10, "mph")).toBeCloseTo(22.37, 6);
});

test("displayToSpeed is the inverse of speedToDisplay", () => {
  for (const u of ["kmh", "mph"]) {
    expect(M.displayToSpeed(M.speedToDisplay(27.0, u), u)).toBeCloseTo(27.0, 6);
  }
});

test("speedUnitLabel maps unit keys to labels", () => {
  expect(M.speedUnitLabel("kmh")).toBe("km/h");
  expect(M.speedUnitLabel("mph")).toBe("mph");
});

test("unknown unit falls back to m/s identity", () => {
  expect(M.speedToDisplay(10, "ms")).toBe(10);
  expect(M.displayToSpeed(10, "ms")).toBe(10);
  expect(M.speedUnitLabel("ms")).toBe("m/s");
});

// Lineage: a duplicated profile records the profile it was copied from
test("addProfile records source when seeded from a profile", () => {
  let d = M.seedDoc();
  d = M.addProfile(d, { seedFrom: "Stock" }).doc;     // "Stock 1"
  const copy = d.profiles[d.profiles.length - 1];
  expect(copy.source).toBe("Stock");
  expect(copy.name).toBe("Stock 1");
});

test("addProfile from scratch has no source", () => {
  const d = M.addProfile(M.seedDoc(), {}).doc;
  expect(d.profiles[d.profiles.length - 1].source).toBeUndefined();
});

test("serializeDoc persists source; parseDoc round-trips it", () => {
  const doc = {
    use_personality: false,
    personality_map: {},
    profiles: [
      { name: "Stock", max: M.stockCurve("max") },
      { name: "Eco 1", source: "Stock", max: M.stockCurve("max") },
    ],
  };
  const json = M.serializeDoc(doc);
  expect(JSON.parse(json).profiles[1].source).toBe("Stock");
  const back = M.parseDoc(json);
  expect(back.profiles[1].source).toBe("Stock");
});

test("serializeDoc omits an empty/non-string source", () => {
  const doc = { use_personality: false, personality_map: {}, profiles: [{ name: "X", source: "" }] };
  expect("source" in JSON.parse(M.serializeDoc(doc)).profiles[0]).toBe(false);
});

test("renameProfile remaps source refs pointing at oldName", () => {
  const d = { profiles: [{ name: "Eco" }, { name: "Eco 1", source: "Eco" }], personality_map: {} };
  const out = M.renameProfile(d, "Eco", "Green");
  expect(out.profiles[0].name).toBe("Green");
  expect(out.profiles[1].source).toBe("Green");
});

test("deleteProfile drops dangling source refs to the deleted profile", () => {
  const d = { profiles: [{ name: "Eco" }, { name: "Eco 1", source: "Eco" }], personality_map: {} };
  const r = M.deleteProfile(d, "Eco");
  const child = r.doc.profiles.find((p) => p.name === "Eco 1");
  expect(child.source).toBeUndefined();
});

// Personality binding: enabling fills unmapped slots, retains assignments
test("ensurePersonalityDefaults fills only unmapped slots", () => {
  const out = M.ensurePersonalityDefaults({ personality_map: {} }, "Stock");
  expect(out.personality_map).toEqual({ "0": "Stock", "1": "Stock", "2": "Stock" });
});

test("ensurePersonalityDefaults retains assigned slots (disable→re-enable keeps them)", () => {
  // 3 profiles each assigned to a personality, then toggled off and back on
  const assigned = { personality_map: { "0": "1", "1": "2", "2": "3" } };
  const out = M.ensurePersonalityDefaults(assigned, "Stock");
  expect(out.personality_map).toEqual({ "0": "1", "1": "2", "2": "3" });
});

test("ensurePersonalityDefaults fills only the gaps, keeps the rest", () => {
  const out = M.ensurePersonalityDefaults({ personality_map: { "0": "Sport" } }, "Stock");
  expect(out.personality_map).toEqual({ "0": "Sport", "1": "Stock", "2": "Stock" });
});

test("applyConfig overrides constants + stock curves from server config", () => {
  // fresh instance — applyConfig mutates the singleton, so isolate it
  const { AccelEqModel: M2 } = loadGlobalModule("src/js/pages/settings/accel_eq_model.js");
  M2.applyConfig({
    max_pts: 20, min_pts: 3, min_gap: 1.0, speed_ceil: 50,
    max_accel_ceil: 2.5,
    stock: { max: { bp: [0, 30], v: [2.0, 1.0] } },
  });
  expect(M2.MAX_PTS).toBe(20);
  expect(M2.MIN_GAP).toBe(1.0);
  expect(M2.SPEED_CEIL).toBe(50);
  expect(M2.MAX_ACCEL_CEIL).toBe(2.5);
  expect(M2.STOCK_MAX_BP).toEqual([0, 30]);
  expect(M2.STOCK_MAX_V).toEqual([2.0, 1.0]);
});

test("applyConfig keeps defaults for missing/malformed fields and null", () => {
  const { AccelEqModel: M2 } = loadGlobalModule("src/js/pages/settings/accel_eq_model.js");
  const origMax = M2.MAX_PTS, origStock = M2.STOCK_MAX_V.slice();
  M2.applyConfig({ max_pts: "nope", stock: { max: { bp: [0], v: [1] } } }); // bad number + too-short curve
  expect(M2.MAX_PTS).toBe(origMax);
  expect(M2.STOCK_MAX_V).toEqual(origStock);
  M2.applyConfig(null);            // no-op, no throw
  M2.applyConfig(undefined);       // no-op, no throw
  expect(M2.MAX_PTS).toBe(origMax);
});

// Active selection lives in the doc (Approach A: single source of truth)
test("seedDoc active defaults to Stock", () => {
  expect(M.seedDoc().active).toBe("Stock");
});

test("serializeDoc + parseDoc round-trip the active selection", () => {
  const doc = {
    active: "Sport",
    use_personality: false,
    personality_map: {},
    profiles: [{ name: "Stock", max: M.stockCurve("max") }, { name: "Sport", max: M.stockCurve("max") }],
  };
  const back = M.parseDoc(M.serializeDoc(doc));
  expect(back.active).toBe("Sport");
});

test("parseDoc falls back active to Stock when missing or naming a gone profile", () => {
  const noActive = M.parseDoc({ profiles: [{ name: "Stock" }, { name: "Eco" }] });
  expect(noActive.active).toBe("Stock");
  const badActive = M.parseDoc({ active: "Ghost", profiles: [{ name: "Stock" }, { name: "Eco" }] });
  expect(badActive.active).toBe("Stock");
});

test("renameProfile remaps active when it pointed at the renamed profile", () => {
  const d = { active: "Sport", profiles: [{ name: "Stock" }, { name: "Sport" }], personality_map: {} };
  expect(M.renameProfile(d, "Sport", "Turbo").active).toBe("Turbo");
});

test("deleteProfile falls active back when the active profile is deleted", () => {
  const d = { active: "Sport", profiles: [{ name: "Stock" }, { name: "Sport" }], personality_map: {} };
  const r = M.deleteProfile(d, "Sport");
  expect(r.doc.active).toBe("Stock");
  expect(r.activeFallback).toBe("Stock");
});

// Stock is a live mirror of planner stock — never stores its own curve
test("serializeDoc never stores Stock's curve", () => {
  const doc = M.seedDoc();
  doc.profiles[0].max = M.stockCurve("max");   // even if present in memory
  doc.profiles[0].turn = M.stockCurve("turn");
  const stock = JSON.parse(M.serializeDoc(doc)).profiles.find((p) => p.name === "Stock");
  expect(stock.max).toBeUndefined();
  expect(stock.turn).toBeUndefined();
});

test("parseDoc strips a legacy stored Stock curve", () => {
  const back = M.parseDoc({
    active: "Stock",
    profiles: [{ name: "Stock", max: { bp: [0, 40], v: [0.1, 0.1] }, turn: { bp: [20, 40], v: [1, 1] } }],
  });
  const stock = back.profiles.find((p) => p.name === "Stock");
  expect(stock.max).toBeUndefined();
  expect(stock.turn).toBeUndefined();
});
