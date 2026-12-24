// Solar Icons by 480 Design, CC BY 4.0. See packages/react/THIRD_PARTY_NOTICES.md.
// node scripts/build-icons.mjs [optional brand-assets/icons directory] [--check]
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const icons = {
  "ai/agent": "bot",
  "ai/ai": "stars",
  "ai/ask-ai": "chat-round-question-mark",
  "ai/chapters": "notebook-bookmark",
  "ai/connect": "plug-circle",
  "ai/context": "layers",
  "ai/copy-for-ai": "copy",
  "ai/next-steps": "checklist",
  "ai/page-review": "file-check",
  "ai/prompt": "command",
  "ai/regenerate": "restart",
  "ai/report": "document-text",
  "ai/suggestion": "lightbulb-minimalistic",
  "ai/summary": "notes",
  "capture/actions": "bolt",
  "capture/browser": "window-frame",
  "capture/camera": "camera",
  "capture/capture": "camera-minimalistic",
  "capture/console": "code-square",
  "capture/cursor-path": "routing",
  "capture/desktop": "monitor",
  "capture/hide": "eye-closed",
  "capture/microphone": "microphone",
  "capture/moment": "bookmark",
  "capture/network": "global",
  "capture/pause": "pause",
  "capture/phone": "smartphone",
  "capture/play": "play",
  "capture/private-area": "shield-keyhole",
  "capture/record": "record-circle",
  "capture/replay": "play-circle",
  "capture/stop": "stop",
  "capture/transcript": "clapperboard-text",
  "capture/video": "videocamera",
  "cloud/billing": "card",
  "cloud/branch": "branching-paths-up",
  "cloud/builds": "layers-minimalistic",
  "cloud/cloud": "cloud",
  "cloud/code": "code",
  "cloud/commit": "circle-dot",
  "cloud/dashboard": "widget",
  "cloud/database": "database",
  "cloud/deploy": "rocket",
  "cloud/email": "letter",
  "cloud/embed": "code-square",
  "cloud/extension": "widget-add",
  "cloud/folder": "folder",
  "cloud/globe": "globe",
  "cloud/guest": "user-id",
  "cloud/inbox": "inbox",
  "cloud/integrations": "plug-circle",
  "cloud/invite": "user-plus-rounded",
  "cloud/key": "key-minimalistic",
  "cloud/lock": "lock-keyhole",
  "cloud/notifications": "bell",
  "cloud/permissions": "shield-check",
  "cloud/person": "user-rounded",
  "cloud/project": "case-minimalistic",
  "cloud/project-settings": "settings",
  "cloud/server": "server",
  "cloud/sync": "refresh-circle",
  "cloud/team": "users-group-rounded",
  "cloud/webhook": "share",
  "cloud/workspace": "widget-2",
  "feedback/add-comment": "chat-round-add",
  "feedback/assign": "user-check-rounded",
  "feedback/before-and-after": "slider-minimalistic-horizontal",
  "feedback/comment": "chat-round",
  "feedback/crop": "crop",
  "feedback/flag": "flag-2",
  "feedback/ghost-pin": "map-point-remove",
  "feedback/group": "layers",
  "feedback/mention": "mention-circle",
  "feedback/pin": "map-point",
  "feedback/question": "question-circle",
  "feedback/react": "smile-circle",
  "feedback/region": "square-dashed",
  "feedback/reopen": "restart",
  "feedback/repin": "map-point-rotate",
  "feedback/reply": "undo-left-round",
  "feedback/resolve": "check-circle",
  "feedback/select": "cursor",
  "feedback/select-text": "text-selection",
  "feedback/sketch": "pen-2",
  "feedback/threads": "dialog-2",
  "interface/add": "add",
  "interface/arrow-down": "arrow-down",
  "interface/arrow-left": "arrow-left",
  "interface/arrow-right": "arrow-right",
  "interface/arrow-up": "arrow-up",
  "interface/calendar": "calendar",
  "interface/check": "check",
  "interface/chevron-down": "alt-arrow-down",
  "interface/chevron-left": "alt-arrow-left",
  "interface/chevron-right": "alt-arrow-right",
  "interface/chevron-up": "alt-arrow-up",
  "interface/clock": "clock-circle",
  "interface/close": "close",
  "interface/collapse": "minimize",
  "interface/copy": "copy",
  "interface/delete": "trash-bin-trash",
  "interface/docs": "document-text",
  "interface/download": "download",
  "interface/drag": "move",
  "interface/edit": "pen-2",
  "interface/error": "danger-circle",
  "interface/expand": "maximize",
  "interface/external": "arrow-to-top-right",
  "interface/filter": "filter",
  "interface/help": "question-circle",
  "interface/history": "history",
  "interface/home": "home-2",
  "interface/info": "info-circle",
  "interface/library": "bookmark",
  "interface/link": "link",
  "interface/list": "list",
  "interface/menu": "hamburger-menu",
  "interface/minus": "minus",
  "interface/more": "menu-dots",
  "interface/preview": "eye",
  "interface/refresh": "refresh",
  "interface/search": "magnifier",
  "interface/settings": "tuning-2",
  "interface/share": "share",
  "interface/sidebar": "panel-left",
  "interface/sidebar-close": "panel-left-close",
  "interface/sidebar-open": "panel-left-open",
  "interface/sort": "sort",
  "interface/spinner": "loader",
  "interface/success": "check-circle",
  "interface/theme": "moon",
  "interface/upload": "upload",
  "interface/warning": "danger-triangle",
  "surveys/funnel": "filter",
  "surveys/logic": "structure",
  "surveys/multiple-choice": "check-square",
  "surveys/open-answer": "pen-new-square",
  "surveys/poll": "chart-square",
  "surveys/rating": "star",
  "surveys/responses": "chat-round-dots",
  "surveys/results": "pie-chart",
  "surveys/score": "ranking",
  "surveys/segment": "users-group-rounded",
  "surveys/sentiment": "smile-circle",
  "surveys/single-choice": "record-minimalistic",
  "surveys/survey": "clipboard-list",
  "surveys/thumbs-down": "dislike",
  "surveys/thumbs-up": "like",
  "tours/across-pages": "documents",
  "tours/add-step": "add-square",
  "tours/banner": "panel-top",
  "tours/bottom-sheet": "panel-bottom",
  "tours/checklist": "checklist",
  "tours/hotspot": "map-point-wave",
  "tours/modal": "widget-2",
  "tours/not-found": "magnifier-bug",
  "tours/progress": "chart-2",
  "tours/skip": "skip-next",
  "tours/spotlight": "flashlight-on",
  "tours/start-tour": "play-circle",
  "tours/step": "list-ordered",
  "tours/targeting": "target",
  "tours/tooltip": "chat-square-dots",
  "tours/tour": "route",
  "tours/tour-file": "document-text",
  "tours/waiting": "hourglass",
};

const styles = { linear: "linear", bold: "bold", duotone: "bold-duotone" };
const check = process.argv.includes("--check");
const assets = process.argv.slice(2).find(arg => !arg.startsWith("--"));
const sdk = fileURLToPath(new URL("../packages/react/src/icons.jsx", import.meta.url));
const componentName = name => name.split("/").pop().split("-").map(s => s[0].toUpperCase() + s.slice(1)).join("") + "Icon";

async function output(file, contents) {
  if (check) {
    if (await readFile(file, "utf8") !== contents) throw new Error("Outdated Solar icon output: " + file);
    return;
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, contents);
}

// Solar Linear uses stroked shapes. Bold and Duotone use filled outlines.
// Keep secondary groups together so overlaps are composited at Solar's opacity.
async function artwork(slug, style) {
  const module = await import("@solar-icons/react/" + style + "/" + slug);
  const [Icon] = Object.values(module);
  const source = renderToStaticMarkup(createElement(Icon, { isolated: true }));
  const body = source.slice(source.indexOf(">") + 1, -6)
    .replaceAll('style="color:var(--solar-secondary-color, currentColor);opacity:var(--solar-secondary-opacity, 0.5)"', 'opacity="0.5"');
  if (body.includes("var(") || !body.includes("currentColor")) throw new Error("Unexpected Solar markup: " + slug);
  const paths = [], stack = [paths];
  for (const [, closing, tag, data] of body.matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
    if (closing) {
      if (tag === "g") stack.pop();
      continue;
    }
    if (!["g", "path", "ellipse", "circle"].includes(tag)) throw new Error("Unsupported shape " + tag);
    const props = Object.fromEntries([...data.matchAll(/([\w-]+)="([^"]+)"/g)]
      .map(([, k, v]) => [k.replace(/-(\w)/g, (_, c) => c.toUpperCase()), v]));
    const entry = [tag, props];
    stack.at(-1).push(entry);
    if (tag === "g") {
      const group = [];
      entry.push(group);
      stack.push(group);
    }
  }
  if (!paths.length || stack.length !== 1) throw new Error("Incomplete artwork: " + slug);
  return { paths, body };
}

const generated = [`// Generated by scripts/build-icons.mjs from Solar by 480 Design (CC BY 4.0).
// Run the generator to change mappings. No icon dependency is loaded at runtime.
import { createElement } from "react";

export function iconStroke(size) {
  if (!size) return undefined;
  if (size >= 24) return 1.5;
  if (size >= 18) return 1.25;
  if (size >= 16) return 1.125;
  return 1;
}

function shapes(paths, secondaryColor) {
  return paths.map(([tag, props, children], key) => createElement(tag, {
    key, ...props,
    ...(props.stroke && { vectorEffect: "non-scaling-stroke" }),
    ...(props.opacity && secondaryColor && { color: secondaryColor }),
  }, children && shapes(children, secondaryColor)));
}

function makeIcon(displayName, linear, bold, duotone) {
  function Icon({ variant = "linear", size, strokeWidth, secondaryColor, ...rest }) {
    const paths = variant === "bold" ? bold : variant === "duotone" ? duotone : linear;
    return createElement("svg", {
      viewBox: "0 0 24 24", fill: "none", width: size, height: size,
      strokeWidth: strokeWidth ?? iconStroke(size) ?? 1.25,
      ...rest,
    }, shapes(paths, secondaryColor));
  }
  Icon.displayName = displayName;
  return Icon;
}
`];

const exportsSeen = new Set();
for (const [name, slug] of Object.entries(icons)) {
  const component = componentName(name);
  if (exportsSeen.has(component)) throw new Error("Duplicate icon export: " + component);
  exportsSeen.add(component);
  const variants = await Promise.all(Object.entries(styles).map(async ([variant, style]) => {
    const { paths, body } = await artwork(slug, style);
    if (assets) {
      // Preserve established paths for the default style.
      const dest = join(assets, variant === "linear" ? "" : variant, name + ".svg");
      await output(dest, '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-width="1.5">' + body + '</svg>\n');
    }
    return JSON.stringify(paths);
  }));
  generated.push(`/** ${name} · Solar ${slug} */\nexport const ${component} = /*#__PURE__*/ makeIcon("${component}",\n  ${variants.join(",\n  ")}\n);\n`);
}
await output(sdk, generated.join("\n"));
console.log(`${check ? "Verified" : "Generated"} ${exportsSeen.size} Solar icon families in three styles.`);

