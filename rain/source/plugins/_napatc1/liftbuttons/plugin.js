// @ts-nocheck
// Lift Bottom Buttons: makes the Quests / Shop / Nitro / Settings bar on your profile open as soon as you
// touch it, and can move it up away from the iPhone's swipe-home area.
import { noteOpened, scanning, startScan, stopScan } from "./scan.js";

export default function (vendetta) {
    return (() => {
      "use strict";
      let { metro, patcher, plugin } = vendetta;
      let { storage } = plugin;
      let { React: React, ReactNative: ReactNative } = metro.common;
      let { View: View, Text: Text, Pressable: Pressable } = ReactNative;
      let h = React.createElement;
      let COLORS = {
        text: "#E3E8F4",
        sub: "#8592AD",
        accent: "#3673CB",
        border: "#3A4150"
      };
      let safe = (fn, fb) => {
        try {
          let r = fn();
          return r === void 0 ? fb : r;
        } catch (e) {
          return fb;
        }
      };
      let lift = () => typeof storage.lift === "number" ? storage.lift : 0;
      let instant = () => storage.instant !== false;
      let status = {
        hook: "not started",
        draws: 0,
        buttons: 0,
        touches: 0,
        tree: ""
      };
      let typeName = (t) => typeof t === "string" ? t : t && (t.displayName || t.name || t.type && (t.type.displayName || t.type.name) || t.render && (t.render.displayName || t.render.name)) || "?";
      function describe(el, depth, out) {
        if (!el || typeof el !== "object" || depth > 4 || out.length > 40) return out;
        if (Array.isArray(el)) {
          el.forEach((c2) => describe(c2, depth, out));
          return out;
        }
        if (!el.props) return out;
        let fns = Object.keys(el.props).filter((k) => typeof el.props[k] === "function").join(",");
        out.push(`${"  ".repeat(depth)}${typeName(el.type)}${el.key != null ? "#" + el.key : ""}${fns ? " [" + fns + "]" : ""}`);
        describe(el.props.children, depth + 1, out);
        return out;
      }
      function fastButtons(el, depth) {
        if (!el || typeof el !== "object" || depth > 8) return el;
        if (Array.isArray(el)) {
          let changed = false;
          let next = el.map((c2) => {
            let n2 = fastButtons(c2, depth);
            if (n2 !== c2) changed = true;
            return n2;
          });
          return changed ? next : el;
        }
        if (!el.props) return el;
        let press = el.props.onPress;
        if (typeof press === "function") {
          status.buttons++;
          let own = el.props.onPressIn, ownTouch = el.props.onTouchStart;
          let open = (self, args) => {
            // onPressIn and onTouchStart both report the same touch: open only once
            if (Date.now() - touch.at < 400) return;
            touch.at = Date.now();
            touch.opened = true;
            status.touches++;
            noteOpened();
            return press.apply(self, args);
          };
          return React.cloneElement(el, {
            onPressIn: function onPressIn() {
              if (typeof own === "function") safe(() => own.apply(this, arguments));
              return open(this, arguments);
            },
            onTouchStart: function onTouchStart() {
              if (typeof ownTouch === "function") safe(() => ownTouch.apply(this, arguments));
              return open(this, arguments);
            },
            // the normal "on lift" press still works, but never twice for one tap
            onPress: function onPress() {
              if (touch.opened) {
                touch.opened = false;
                return;
              }
              return press.apply(this, arguments);
            }
          });
        }
        let kids = el.props.children;
        if (kids && typeof kids === "object") {
          let n = fastButtons(kids, depth + 1);
          if (n !== kids) return React.cloneElement(el, null, ...Array.isArray(n) ? n : [
            n
          ]);
        }
        // The real button can be inside a component of its own, so look in there when it draws.
        let inner = lookInside(el.type, depth);
        if (inner) {
          let props = Object.assign({}, el.props);
          if (el.key != null) props.key = el.key;
          if (el.ref != null) props.ref = el.ref;
          return h(inner, props);
        }
        return el;
      }
      let touch = { at: 0, opened: false };
      let wrapped = new Map();
      function lookInside(type, depth) {
        if (!type || typeof type === "string" || type === View || type === Text || type === Pressable) return null;
        if (wrapped.has(type)) return wrapped.get(type);
        let base = type, memo = false;
        if (typeof base === "object" && base.type && !base.render) {
          memo = true;
          base = base.type;
        }
        let W = null;
        let finish = (res) => instant() ? safe(() => fastButtons(res, depth + 1), res) : res;
        if (typeof base === "function" && !(base.prototype && base.prototype.isReactComponent)) W = (props) => finish(base(props));
        else if (base && typeof base.render === "function") W = React.forwardRef((props, ref) => finish(base.render(props, ref)));
        if (W && memo) W = React.memo(W, type.compare || undefined);
        wrapped.set(type, W);
        return W;
      }
      let unpatches = [];
      function hook() {
        let mod = safe(() => metro.findByProps("useHasSettingsBadge"), null);
        let comp = mod && mod.default;
        if (!comp) {
          status.hook = "waiting: button bar not loaded yet";
          return false;
        }
        let key = typeof comp.type === "function" ? "type" : typeof comp.render === "function" ? "render" : null;
        let owner = key ? comp : mod;
        let prop = key || "default";
        unpatches.push(patcher.after(prop, owner, (args, res) => {
          if (!res) return res;
          status.draws++;
          if (!status.tree) status.tree = safe(() => describe(res, 0, []).join("\n"), "");
          let out = res;
          if (instant()) {
            out = safe(() => fastButtons(out, 0), out);
          }
          if (lift()) out = safe(() => React.cloneElement(out, {
            style: [
              out.props && out.props.style,
              {
                transform: [
                  {
                    translateY: -lift()
                  }
                ]
              }
            ]
          }), out);
          return out;
        }));
        status.hook = "ok";
        return true;
      }
      function Settings() {
        let [, force] = React.useReducer((x2) => x2 + 1, 0);
        let { ScrollView: ScrollView, Switch: Switch } = ReactNative;
        let box = React.useRef(null);
        let toast = (m) => safe(() => vendetta.ui.toasts.showToast(m));
        let button = (label, onPress, color) => h(Pressable, {
          onPress,
          style: { marginTop: 10, padding: 13, borderRadius: 12, backgroundColor: color || COLORS.accent, alignItems: "center" }
        }, h(Text, { style: { color: "#FFFFFF", fontWeight: "700" } }, label));
        let scan = () => {
          let ok = startScan({
            patcher, ReactNative, ref: box.current, seconds: 30,
            info: () => `hook ${status.hook}, draws ${status.draws}, buttons ${status.buttons}, opened ${status.touches}, lift ${lift()}, instant ${instant()}`,
            done: (text, taps) => {
              storage.scan = text;
              safe(() => metro.common.clipboard.setString(text));
              toast(`Scan done: ${taps} taps. Copied, paste it to Claude`);
            }
          });
          toast(ok ? "Scanning for 30s: go spam the buttons that don't work" : "A scan is already running");
          force();
        };
        return h(ScrollView, {
          style: {
            flex: 1
          },
          contentContainerStyle: {
            padding: 16,
            paddingBottom: 60
          }
        }, h(View, {
          ref: box,
          collapsable: false,
          style: { marginBottom: 20, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border }
        }, h(Text, { style: { color: COLORS.text, fontSize: 16, fontWeight: "700" } }, "Tap scan"),
        h(Text, { style: { color: COLORS.sub, fontSize: 13, lineHeight: 18, marginTop: 2 } },
          "Press Start, then go spam the buttons that don't work. After 30 seconds the result is copied by itself. It lists where you tapped and the names of those buttons, not your messages."),
        button(scanning() ? "Scanning..." : "Start 30-second scan", scan),
        storage.scan ? button("Copy last scan", () => { safe(() => metro.common.clipboard.setString(storage.scan)); toast("Copied - paste it to Claude"); }, COLORS.border) : null,
        storage.scan ? h(Text, { selectable: true, numberOfLines: 8, style: { color: COLORS.sub, fontSize: 11, marginTop: 10, fontFamily: "Menlo" } }, storage.scan) : null), h(View, {
          style: {
            flexDirection: "row",
            alignItems: "center",
            marginBottom: 16
          }
        }, h(View, {
          style: {
            flex: 1
          }
        }, h(Text, {
          style: {
            color: COLORS.text,
            fontSize: 16,
            fontWeight: "700"
          }
        }, "Open on touch"), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 13,
            marginTop: 2
          }
        }, "Quests / Shop / Nitro / Settings open the moment you touch them, instead of when you lift your finger.")), h(Switch, {
          value: instant(),
          onValueChange: (v2) => {
            storage.instant = v2;
            force();
          }
        })), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 14,
            lineHeight: 20,
            marginBottom: 12
          }
        }, "Move the bar up (optional). Close and reopen your profile screen to see changes."), h(View, {
          style: {
            flexDirection: "row",
            flexWrap: "wrap"
          }
        }, [
          0,
          16,
          28,
          40,
          56
        ].map((n) => h(Pressable, {
          key: n,
          onPress: () => {
            storage.lift = n;
            force();
          },
          style: {
            paddingVertical: 10,
            paddingHorizontal: 16,
            borderRadius: 12,
            marginRight: 8,
            marginBottom: 8,
            backgroundColor: lift() === n ? COLORS.accent : COLORS.border
          }
        }, h(Text, {
          style: {
            color: "#FFFFFF",
            fontWeight: "700"
          }
        }, n === 0 ? "Off" : `${n}`)))), h(Text, {
          style: {
            color: COLORS.sub,
            fontSize: 12,
            marginTop: 12
          }
        }, `hook: ${status.hook} \xB7 bar draws: ${status.draws} \xB7 buttons sped up: ${status.buttons} \xB7 opened on touch: ${status.touches}`), h(Pressable, {
          onPress: () => {
            safe(() => metro.common.clipboard.setString(`hook ${status.hook}, draws ${status.draws}, buttons ${status.buttons}, touches ${status.touches}
${status.tree}`));
            safe(() => vendetta.ui.toasts.showToast("Copied - paste it to Claude"));
          },
          style: {
            marginTop: 12,
            padding: 12,
            borderRadius: 12,
            backgroundColor: COLORS.accent,
            alignItems: "center"
          }
        }, h(Text, {
          style: {
            color: "#FFFFFF",
            fontWeight: "700"
          }
        }, "Copy report")), status.tree ? h(Text, {
          selectable: true,
          style: {
            color: COLORS.sub,
            fontSize: 11,
            marginTop: 12,
            fontFamily: "Menlo"
          }
        }, status.tree) : null);
      }
      let timer2 = null, stopped = false;
      return {
        onLoad() {
          stopped = false;
          let tries = 0;
          let loop = () => {
            if (stopped || safe(hook, false)) return;
            if (++tries < 60) timer2 = setTimeout(loop, 1e3);
          };
          loop();
        },
        onUnload() {
          stopped = true;
          stopScan();
          if (timer2) clearTimeout(timer2);
          unpatches.splice(0).forEach((u) => safe(u));
        },
        settings: Settings
      };
    })();
}
