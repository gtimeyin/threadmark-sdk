// Mixed libraries keep React's MDX semantics. Imported native components
// use the same mount/unmount contract as the standalone guide renderer.
import { createElement, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import * as runtime from "react/jsx-runtime";

const registry = new Map();
let report;
export const Fragment = runtime.Fragment;
export const jsx = (type, ...args) => runtime.jsx(registry.get(type) ?? type, ...args);
export const jsxs = (type, ...args) => runtime.jsxs(registry.get(type) ?? type, ...args);
export function bindGuide(type, load) {
  function Preview(props) {
    const host = useRef(null);
    useEffect(() => {
      let active = true,
        dispose;
      const target = document.createElement("span");
      host.current.append(target);
      load(report)
        .then(async (mount) => {
          if (!active) return;
          dispose = await mount(target, props);
          if (!active) dispose?.();
        })
        .catch(report);
      return () => {
        active = false;
        dispose?.();
        target.remove();
      };
    }, [props]);
    return createElement("span", { ref: host });
  }
  registry.set(type, Preview);
}
export function renderGuide(article, Guide, error) {
  report = error;
  const root = createRoot(article);
  addEventListener("pagehide", () => root.unmount(), { once: true });
  root.render(createElement(Guide));
}
