import { test, expect, beforeEach } from "bun:test";
import { loadGlobalModule } from "./helpers.js";

// The five rules in ConnectionState._update, as a table over the four inputs.
// PanelOverlay is stubbed: we assert what the state machine asks of it.
let win, CS, panel;

function stubPanel() {
  const p = { _isOpen: false, calls: [] };
  for (const m of ["setConnected", "setHudEnabled", "show", "reload"]) {
    p[m] = (...a) => { p.calls.push([m, ...a]); if (m === "show") p._isOpen = true; };
  }
  return p;
}

beforeEach(() => {
  win = loadGlobalModule("src/js/core/connection_state.js");
  CS = win.ConnectionState;
  // The module guards on window.PanelOverlay, then uses the bare global.
  panel = win.PanelOverlay = globalThis.PanelOverlay = stubPanel();
  win.dataStream = globalThis.dataStream = { isConnected: () => false };
});

test("rule 1: server down touches nothing on the panel", () => {
  CS.setServerUp(false);
  expect(panel.calls).toEqual([]);
});

test("rule 2: dashy off -> settings with no close button", () => {
  CS._serverUp = true;
  CS.setDashyOn(false);
  expect(panel.calls).toEqual([["setHudEnabled", false], ["show", "settings"]]);
});

test("rule 2.5: offroad hides the close button instead of spinning", () => {
  CS._serverUp = true;
  CS._streamUp = true;
  CS.setOffroad(true);
  expect(panel.calls).toEqual([["setConnected", true], ["setHudEnabled", false], ["show", "settings"]]);
});

test("rule 3: onroad + stream up -> X, and no auto-open", () => {
  CS._serverUp = true;
  CS._streamEverConnected = true;
  CS.setStreamUp(true);
  expect(panel.calls).toEqual([["setConnected", true], ["setHudEnabled", true]]);
  expect(panel._isOpen).toBe(false);
});

test("rule 4: stream drops after it was up -> settings auto-opens with a spinner", () => {
  CS._serverUp = true;
  CS.onStreamConnected();
  panel.calls = [];
  CS.onStreamDisconnected();
  expect(panel.calls).toEqual([["setConnected", false], ["setHudEnabled", true], ["show", "settings"]]);
});

test("stream never up on first load -> HUD stays visible (no auto-open)", () => {
  CS._serverUp = true;
  CS.setStreamUp(false);
  expect(panel._isOpen).toBe(false);
});

test("onStreamConnected before the server is up is ignored", () => {
  CS.onStreamConnected();
  expect(CS.isStreamUp()).toBe(false);
  expect(CS._streamEverConnected).toBe(false);
});

test("onServerConnected reloads an already-open panel, not a freshly-opened one", () => {
  CS._dashyOn = false;         // rule 2 will open the panel during setServerUp
  CS.onServerConnected();
  expect(panel.calls.filter(c => c[0] === "reload")).toEqual([]);

  panel.calls = [];
  CS.onServerConnected();      // now it was open beforehand
  expect(panel.calls.filter(c => c[0] === "reload")).toEqual([["reload"]]);
});
