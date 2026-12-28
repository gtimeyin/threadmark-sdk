// The Tokens page. The app's own styles load in the document, so its fonts work, and this page draws inside a shadow
// root, so those styles can't change how it looks.

import { CSS as LOOK, drawTabs, followTheme, TITLES } from "virtual:threadmark-preview/look";

const PARTS = { family: "Font", size: "Size", lineHeight: "Line height", tracking: "Letter spacing", weight: "Weight" };
const SAMPLE = "The quick brown fox";

const CSS = `${LOOK}
:host{all:initial;position:fixed;inset:0;z-index:2147483647}
.body{display:grid;min-height:0}.body.open{grid-template-columns:minmax(0,1fr) 296px}main>header{padding-left:32px}
.tools{display:flex;flex-wrap:wrap;gap:8px}.tools .field{width:240px}
.stage{flex:1;min-height:0;overflow:auto;margin:0 32px 32px;padding:24px;border:1px solid var(--line);border-radius:8px;background:#fff;color:#14201c;--edge:rgba(20,32,28,.14);--soft:#5e6662;--tint:rgba(20,32,28,.05);--bar:#035d47}
.stage[data-theme=dark]{background:#101614;color:#fbfaf6;--edge:rgba(251,250,246,.18);--soft:#a3ada8;--tint:rgba(251,250,246,.07);--bar:#e0f354}
.stage[data-kind=shadows]:not([data-theme=dark]){background:#f4f7f6}.stage button{align-self:start;border:0;background:none;padding:0;text-align:left;border-radius:6px}.stage [aria-pressed=true]{outline:2px solid #f15722;outline-offset:2px}
section+section{margin-top:28px}h3{margin:0 0 10px;font-size:14px;line-height:20px;font-weight:600}.mono{font:400 13px/18px "Threadmark Mono",ui-monospace,monospace}.soft{color:var(--soft)}
.ramp{display:grid;grid-template-columns:repeat(var(--steps),minmax(0,1fr));gap:6px}.swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(132px,1fr));gap:12px}
.chip{display:block;height:48px;border-radius:6px;box-shadow:inset 0 0 0 1px var(--edge);background:var(--paint),repeating-conic-gradient(#d9dedc 0 25%,#fff 0 50%) 0 0/12px 12px}.swatches .chip{height:64px}.label{display:block;margin-top:5px;overflow-wrap:anywhere;font-size:13px;line-height:17px}
.faces{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.face{padding:16px;border:1px solid var(--edge);border-radius:8px}.face b{display:block;font-weight:400;font-size:44px;line-height:52px}.face i{display:block;margin:8px 0 10px;font-style:normal;font-size:15px;line-height:22px;overflow-wrap:anywhere}
.line{display:grid;grid-template-columns:200px minmax(0,1fr);gap:4px 24px;align-items:center;width:100%;padding:16px 4px!important}.stage .line{border-radius:0}.line+.line{border-top:1px solid var(--edge)!important}.sample{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:2px 0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:20px}.corner{display:block;height:72px;border:2px solid var(--bar);border-right:0;border-bottom:0;background:linear-gradient(135deg,var(--tint),transparent 70%)}
.shadows{gap:36px;padding:12px}.lift{display:block;height:88px;border-radius:8px;background:#fff;margin-bottom:14px}[data-theme=dark] .lift{background:#24302b}
.measure{display:grid;grid-template-columns:minmax(120px,240px) 80px minmax(0,1fr);gap:16px;align-items:center;width:100%;min-height:36px}.measure i{display:block;height:12px;max-width:100%;border-radius:2px;background:var(--bar)}.measure span{overflow-wrap:anywhere}
.track{position:relative;height:16px;margin-right:16px;border-radius:8px;background:var(--tint)}.track b{position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;background:var(--bar)}
aside h3{font-size:16px;overflow-wrap:anywhere}aside dl{margin:20px 0;display:grid;gap:14px}dt{color:var(--muted);font-size:13px}dd{margin:2px 0 0;overflow-wrap:anywhere}
.big{height:96px;border-radius:8px;margin-bottom:16px}.actions{display:flex;flex-wrap:wrap;gap:8px}.empty{max-width:460px;margin:0}
@media(max-width:760px){.body,.body.open{display:block;overflow:auto}.stage{overflow:visible}aside{border-left:0;border-top:1px solid var(--line)}}
@media(max-width:640px){main>header{padding-left:18px}.tools,.tools .field{width:100%}.stage{margin:0 18px 18px;padding:16px}.ramp{grid-template-columns:repeat(auto-fill,minmax(48px,1fr))}.line{grid-template-columns:minmax(0,1fr)}.measure{grid-template-columns:minmax(0,1fr) 64px}.measure>:last-child{grid-column:1/-1}}`;

export function start() {
  // Fonts have to be declared in the document. Its own name keeps it apart from the app's.
  const fonts = document.createElement("style");
  fonts.textContent = '@font-face{font-family:"Threadmark Mono";src:url(/__threadmark/geist-mono-400.woff2)}';
  document.head.append(fonts);
  const page = document.getElementById("threadmark-tokens").attachShadow({ mode: "open" });
  page.innerHTML = `<style>${CSS}</style><div class="app"><nav class="tabs" id="tabs" aria-label="Design system"></nav><div class="body" id="body">
<main><header><div><h2 id="title"></h2><div class="muted" id="about">&nbsp;</div></div><div class="tools"><div class="group" id="themes" role="group" aria-label="Theme" hidden></div><input id="find" class="field" type="search" aria-label="Find a token" placeholder="Find a token or value"></div></header><div class="stage" id="stage" tabindex="-1"></div></main>
<aside aria-label="Details" id="details" hidden></aside></div></div>`;
  const $ = (id) => page.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const node = document.createElement(tag); for (const [key, value] of Object.entries(props)) key in node ? (node[key] = value) : node.setAttribute(key, value); node.append(...kids); return node; };
  const styled = (node, styles) => { for (const [key, value] of Object.entries(styles)) if (value) node.style.setProperty(key, value); return node; };

  let data = { kinds: [] };
  let theme = "light";
  let kind = location.hash.slice(1);
  let chosen = null;
  const now = (token) => token[theme];
  const all = (entry) => [...(entry.items || []), ...(entry.loose || []), ...(entry.groups || []).flatMap(({ items }) => items), ...(entry.styles || []).flatMap(({ parts }) => Object.values(parts))];
  const matches = (token) => { const text = $("find").value.trim().toLowerCase(); return !text || [token.name, token.value, token.darkValue, token.light, token.dark].some((part) => part?.toLowerCase().includes(text)); };

  /** A button that shows its token's details. A text style stands for several tokens at once. */
  function pick(className, item, ...kids) {
    const button = el("button", { type: "button", className, "aria-pressed": String(chosen === item.name) }, ...kids);
    button.dataset.name = item.name;
    button.onclick = () => { chosen = item.name; for (const other of $("stage").querySelectorAll("[aria-pressed]")) other.setAttribute("aria-pressed", String(other === button)); drawDetails(); };
    return button;
  }
  const label = (text, soft) => el("span", { className: `label${soft ? " soft" : ""}` }, text);
  const chip = (token) => styled(el("span", { className: "chip" }), { "--paint": /gradient\(/.test(now(token)) ? now(token) : `linear-gradient(${now(token)},${now(token)})` });
  const textStyle = (parts) => ({ "font-family": parts.family && now(parts.family), "font-size": parts.size && now(parts.size), "line-height": parts.lineHeight && now(parts.lineHeight), "letter-spacing": parts.tracking && now(parts.tracking), "font-weight": parts.weight && now(parts.weight) });
  const section = (title, body) => el("section", {}, ...(title ? [el("h3", {}, title)] : []), body);
  const faceName = (family) => family.split(",")[0].replace(/["']/g, "").trim();
  const size = (value) => value.replace(/^9999?px$/, "Full");

  const draw = {
    colors: ({ groups }) => groups.map(({ name, ramp, items }) => [name, ramp, items.filter(matches)]).filter(([, , items]) => items.length).map(([name, ramp, items]) =>
      section(name || (groups.length > 1 ? "More" : ""), styled(el("div", { className: ramp ? "ramp" : "swatches" }, ...items.map((token) => pick("", token, chip(token), label(token.label), ...(ramp ? [] : [label(now(token), true)])))), ramp ? { "--steps": String(Math.min(items.length, 12)), "max-width": `${items.length * 104}px` } : {}))),
    gradients: ({ items }) => [el("div", { className: "swatches" }, ...items.map((token) => pick("", token, chip(token), label(token.name.slice(2)))))],
    type({ styles, loose }) {
      const sets = new Map();
      for (const style of styles) if (matches(style) || Object.values(style.parts).some(matches)) sets.set(style.set, [...(sets.get(style.set) || []), style]);
      const faces = new Map();
      for (const style of [...sets.values()].flat()) if (style.parts.family) { const face = now(style.parts.family); const name = faceName(face); faces.set(name, { face, uses: (faces.get(name)?.uses || 0) + 1 }); }
      const out = faces.size ? [section("Typefaces", el("div", { className: "faces" }, ...[...faces].map(([name, { face, uses }]) => styled(el("div", { className: "face" }, styled(el("b", {}, "Aa"), { "font-family": face }), styled(el("i", {}, "ABCDEFGHIJKLM abcdefghijklm 0123456789"), { "font-family": face }), label(name), label(`${uses} text ${uses === 1 ? "style" : "styles"}`, true)), {}))))] : [];
      out.push(...[...sets].map(([set, list]) => section(sets.size > 1 ? set : "Text styles", el("div", {}, ...list.map((style) => {
        const { size: big, lineHeight, weight, family } = style.parts;
        return pick("line", style, el("span", {}, el("span", { className: "label" }, style.name), label([`${now(big)}${lineHeight ? `/${now(lineHeight)}` : ""}`, weight && now(weight), family && faceName(now(family))].filter(Boolean).join(" · "), true)),
          styled(el("span", { className: "sample" }, SAMPLE), textStyle(style.parts)));
      })))));
      const rest = loose.filter(matches);
      if (rest.length) out.push(section(out.length ? "More" : "", el("div", {}, ...rest.map((token) => pick("line", token, el("span", {}, el("span", { className: "label" }, token.name.slice(2)), label(now(token), true)), styled(el("span", { className: "sample" }, SAMPLE), { "font-size": "20px", "line-height": "28px", ...looseStyle(token) }))))));
      return out;
    },
    radius: ({ items }) => [el("div", { className: "cards" }, ...items.map((token) => pick("", token, styled(el("span", { className: "corner" }), { "border-top-left-radius": now(token) }), label(token.name.slice(2)), label(size(now(token)), true))))],
    shadows: ({ items }) => [el("div", { className: "cards shadows" }, ...items.map((token) => pick("", token, styled(el("span", { className: "lift" }), { "box-shadow": now(token) }), label(token.name.slice(2)))))],
    motion: ({ items }) => items.map((token) => measure(token, moves(token) ? el("span", { className: "track" }, el("b")) : "", (button) => play(token, button))),
    other: ({ items }) => items.map((token) => measure(token, "")),
  };
  draw.spacing = draw.sizes = ({ items }) => items.map((token) => measure(token, styled(el("i"), { width: now(token) })));

  function measure(token, picture, also) {
    const button = pick("measure", token, el("span", {}, token.name.slice(2)), el("span", { className: "soft" }, shortValue(now(token))), picture);
    if (also) button.addEventListener("click", () => also(button));
    return button;
  }
  const shortValue = (value) => value.replace(/^cubic-bezier\(.*$/, "Curve").replace(/^linear\(.*$/, "Curve");
  const looseStyle = (token) => { const value = now(token); return /weight/.test(token.name) ? { "font-weight": value } : /leading|line-height/.test(token.name) ? { "line-height": value } : /tracking|letter/.test(token.name) ? { "letter-spacing": value } : /^[\d.]|^(?:calc|clamp|min|max)\(/.test(value) ? { "font-size": value, "line-height": "1.4" } : { "font-family": value }; };
  const time = (token) => /^-?[\d.]+m?s$/.test(now(token));
  const moves = (token) => time(token) || supports("transition-timing-function", now(token));
  function play(token, button) {
    const dot = button.querySelector("b");
    if (!dot) return;
    const run = parseFloat(now(token)) * (/[^m]s$/.test(now(token)) ? 1000 : 1);
    const distance = dot.parentElement.clientWidth - 16;
    for (const running of dot.getAnimations()) running.cancel();
    dot.animate([{ transform: "none" }, { transform: `translateX(${distance}px)` }], { duration: time(token) ? run : 700, easing: time(token) ? "ease" : now(token), fill: "forwards" });
  }

  function drawDetails() {
    const entry = data.kinds.find((item) => item.kind === kind);
    const style = entry?.styles?.find(({ name }) => name === chosen);
    const token = !style && entry && all(entry).find(({ name }) => name === chosen);
    $("details").hidden = !style && !token;
    $("body").classList.toggle("open", !$("details").hidden);
    if ($("details").hidden) return undefined;
    const row = (term, value) => (value === undefined ? [] : [el("div", {}, el("dt", {}, term), el("dd", { className: "mono" }, value))]);
    // A link to another token shows what it leads to as well.
    const both = (written, final) => (written === undefined ? undefined : written === final ? written : `${written} → ${final}`);
    const copy = (name, text) => { const button = el("button", { type: "button", className: "btn" }, name); button.onclick = async () => { let done = true; try { await navigator.clipboard.writeText(text); } catch { done = false; } button.textContent = done ? "Copied" : "Couldn't copy"; setTimeout(() => (button.textContent = name), 1600); }; return button; };
    if (style) {
      $("details").replaceChildren(el("h3", {}, style.name),
        el("dl", {}, ...Object.entries(PARTS).filter(([part]) => style.parts[part]).flatMap(([part, name]) => { const item = style.parts[part]; return [el("div", {}, el("dt", {}, name), el("dd", { className: "mono" }, now(item)), el("dd", { className: "mono muted" }, item.name))]; }), ...row("Set in", style.parts.size.file)),
        el("div", { className: "actions" }, copy("Copy CSS", Object.entries(textStyle(Object.fromEntries(Object.entries(style.parts).map(([part, item]) => [part, { light: `var(${item.name})`, dark: `var(${item.name})` }])))).filter(([, value]) => value).map(([key, value]) => `${key}: ${value};`).join("\n"))));
      return undefined;
    }
    const isColor = kind === "colors" || kind === "gradients";
    $("details").replaceChildren(...(isColor ? [(() => { const big = chip(token); big.className = "chip big"; return big; })()] : []), el("h3", {}, token.name),
      el("dl", {}, ...row(token.darkValue === undefined ? "Value" : "Light", both(token.value, token.light)), ...row("Dark", both(token.darkValue, token.dark)), ...row("Set in", token.file)),
      el("div", { className: "actions" }, copy("Copy variable", `var(${token.name})`), copy("Copy value", now(token))));
    return undefined;
  }

  function drawStage() {
    drawTabs($("tabs"), data.kinds.map((item) => item.kind), kind || "tokens");
    const entry = data.kinds.find((item) => item.kind === kind);
    if (!entry) {
      $("title").textContent = "Tokens"; $("about").textContent = "\u00a0"; $("themes").hidden = true;
      $("stage").replaceChildren(el("p", { className: "empty" }, "No design tokens were found. This page shows CSS variables set for the whole page, such as --brand on :root or in Tailwind's @theme. Tokens kept in a Tailwind config file, SCSS or JavaScript aren't read yet."));
      return;
    }
    const tokens = all(entry);
    const files = [...new Set(tokens.map(({ file }) => file))];
    $("title").textContent = TITLES[kind];
    $("about").textContent = `${tokens.length} from ${files.length > 2 ? `${files.length} files` : files.join(" and ")}. ${kind === "motion" ? "Choose one to play it." : "Choose one for its values and where it's set."}`;
    $("themes").hidden = !tokens.some((token) => token.light !== token.dark);
    $("themes").replaceChildren(...["light", "dark"].map((name) => { const button = el("button", { type: "button", className: "pick", "aria-pressed": String(theme === name) }, name === "light" ? "Light" : "Dark"); button.onclick = () => { theme = name; drawStage(); drawDetails(); }; return button; }));
    $("stage").dataset.theme = $("themes").hidden ? "light" : theme;
    $("stage").dataset.kind = kind;
    const drawn = tokens.some(matches) || entry.styles?.some(matches) ? draw[kind](entry) : [];
    $("stage").replaceChildren(...(drawn.length ? drawn : [el("p", { className: "empty soft" }, `No ${TITLES[kind].toLowerCase()} match.`)]));
  }
  function open(name) {
    kind = name; chosen = null;
    if (location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
    drawStage(); drawDetails(); $("stage").scrollTop = 0;
  }
  $("find").oninput = () => {
    drawStage();
    // Nothing of this sort matches, but something else does: go there.
    const entry = data.kinds.find((item) => item.kind === kind);
    const other = entry && !all(entry).some(matches) && data.kinds.find((item) => all(item).some(matches));
    if (other) open(other.kind);
  };
  async function load() {
    data = await (await fetch("tokens.json")).json();
    if (!data.kinds.some((entry) => entry.kind === kind)) kind = data.kinds[0]?.kind;
    drawStage(); drawDetails();
  }
  followTheme(page.host, () => drawTabs($("tabs"), data.kinds.map((item) => item.kind), kind || "tokens"));
  // The tabs link to #colors, #type and so on.
  addEventListener("hashchange", () => { const name = location.hash.slice(1); if (name !== kind && data.kinds.some((entry) => entry.kind === name)) open(name); });
  import.meta.hot?.on("vite:afterUpdate", load);
  return load();
}

const supports = (property, value) => globalThis.CSS.supports(property, value);
