import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { Threadmark } from "threadmark-react";

// Threadmark owns the shadow host, activation checks and duplicate protection.
// The detached root leaves no extra node in the page or its target paths.
export function mountThreadmark(options = {}) {
  if (typeof document === "undefined" || !document.body) {
    throw Error("Mount Threadmark in the browser after the document has loaded.");
  }
  const root = createRoot(document.createElement("div"));
  let props = { ...options };
  function render() {
    root.render(createElement(Threadmark, props));
  }
  render();
  return {
    update(changes) {
      if (!props) throw Error("This Threadmark overlay has been unmounted.");
      props = { ...props, ...changes };
      render();
    },
    unmount() {
      if (!props) return;
      props = null;
      root.unmount();
    },
  };
}
