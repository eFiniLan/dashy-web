import { test, expect } from "bun:test";
import { loadGlobalModule } from "./helpers.js";

globalThis.tr = (s) => s;
const { ChestnutPage: P } = loadGlobalModule("src/js/pages/settings/chestnut_page.js");

const disk = { present: true, ready: false, enabled: true, detail: "", chunksDone: 3, chunksTotal: 10, bytesDone: 300, bytesTotal: 1000 };

test("headline: live state wins over the disk interpretation", () => {
  expect(P.headline({ ...disk, state: "failed" }).text).toBe("Download failed");
  expect(P.headline({ ...disk, state: "blocked" }).text).toBe("Download blocked");
  expect(P.headline({ ...disk, state: "checking" }).text).toBe("Checking");
  expect(P.headline({ ...disk, state: "ready" }).text).toBe("Model ready");
});

test("headline: disk-only reading", () => {
  expect(P.headline(disk).text).toBe("Downloading");
  expect(P.headline({ ...disk, ready: true }).text).toBe("Model ready");
  expect(P.headline({ ...disk, present: false }).text).toBe("No eGPU detected");
  expect(P.headline({ ...disk, enabled: false }).text).toBe("Download disabled");
  expect(P.headline({ ...disk, bytesDone: 1000 }).text).toBe("Verifying");
});

test("headline: ready on disk beats a missing eGPU", () => {
  expect(P.headline({ ...disk, present: false, ready: true }).text).toBe("Model ready");
});

test("merge: no live state -> disk as-is", () => {
  expect(P.merge(disk, undefined)).toBe(disk);
});

test("merge: a live zero is a value, not an absence", () => {
  const m = P.merge(disk, { state: "downloading", chunksDone: 0, bytesDone: 0, chunksTotal: 12, bytesTotal: 1200, detail: "" });
  expect(m.chunksDone).toBe(0);
  expect(m.bytesDone).toBe(0);
  expect(m.chunksTotal).toBe(12);
  expect(m.detail).toBe("");
});

test("merge: live ready flips ready; empty live detail keeps the disk one", () => {
  const m = P.merge({ ...disk, detail: "last time: 404" }, { state: "ready", detail: "" });
  expect(m.ready).toBe(true);
  expect(m.detail).toBe("last time: 404");
});
