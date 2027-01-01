// @ts-nocheck
// Discord's bar at the bottom of the profile is moved by an animation that React Native doesn't know about, so it
// thinks the buttons are somewhere else. On the smallest finger movement it decides you left the button and drops the tap.
// If the finger wasn't inside the button's area even when it first touched the button, that area must be wrong:
// then only count it as leaving once the finger has really moved away.
import { findLoaded } from "./scan.js";

const SLACK = 40; // how far the finger may drift, in points

export function findPressability() {
  return findLoaded((e) => {
    const d = Object.getOwnPropertyDescriptor(e, "default");
    const c = d && ("value" in d ? d.value : undefined);
    const p = c && c.prototype;
    return p && typeof p._receiveSignal === "function" && typeof p._isTouchWithinResponderRegion === "function" ? c : null;
  });
}

const point = (e) => {
  const n = e && e.nativeEvent;
  if (!n) return null;
  const t = (n.changedTouches && n.changedTouches[0]) || (n.touches && n.touches[0]) || n;
  return typeof t.pageX === "number" && typeof t.pageY === "number" ? { x: t.pageX, y: t.pageY } : null;
};

export function fixMissedTaps(Pressability, patcher, enabled, onSaved) {
  const starts = new WeakMap(); // button -> where the finger landed
  const proto = Pressability.prototype;
  return [
    patcher.before("_receiveSignal", proto, function (args) {
      if (args[0] !== "RESPONDER_GRANT") return;
      const p = point(args[1]);
      if (p) starts.set(this, p);
      else starts.delete(this);
    }),
    patcher.instead("_isTouchWithinResponderRegion", proto, function (args, orig) {
      const inside = orig.apply(this, args);
      if (inside || !enabled()) return inside;
      const start = starts.get(this), touch = args[0];
      if (!start || !touch) return inside;
      const wrongArea = !orig.call(this, Object.assign({}, touch, { pageX: start.x, pageY: start.y }), args[1]);
      if (!wrongArea) return inside;
      const held = Math.abs(touch.pageX - start.x) <= SLACK && Math.abs(touch.pageY - start.y) <= SLACK;
      if (held && start !== starts.counted) {
        starts.counted = start;
        onSaved();
      }
      return held;
    }),
  ];
}
