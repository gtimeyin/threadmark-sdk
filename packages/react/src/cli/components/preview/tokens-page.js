// The Tokens page. The app's own styles load in the document, so its fonts work, and this page draws inside a shadow
// root, so those styles can't change how it looks.

import { CSS as LOOK, drawTabs, followTheme, TITLES } from "virtual:threadmark-preview/look";

const PARTS = { family: "Font", size: "Size", lineHeight: "Line height", tracking: "Letter spacing", weight: "Weight" };
const SAMPLE = "The quick brown fox";

const CSS = `${LOOK}
:host{all:initial;position:fixed;inset:0;z-index:2147483647}
.app{grid-template-columns:220px minmax(0,1fr);grid-template-rows:100%}
.tabs{display:flex;flex-direction:column;align-items:stretch;overflow:auto;padding:18px 12px;background:var(--rail);border:0;border-right:1px solid var(--line)}
.tabs a{min-height:38px;padding:0 12px;border-radius:7px;justify-content:flex-start;font-weight:500;gap:10px;flex:none}
.tabs a:first-child{padding:0 12px;font-weight:600;color:var(--ink)}
.tabs [aria-current=page]{background:var(--on)}
.tabs [aria-current=page]::after{display:none}
.tabs a small{margin-left:auto;font-variant-numeric:tabular-nums;font-size:12px}
.tabs a:not(:first-child)::before{content:attr(data-icon);font:500 15px/1 "Threadmark UI",sans-serif;width:18px;text-align:center}
.token-divider{display:block;margin:12px 0 6px;padding:20px 12px 2px;font-weight:600;border:0;border-top:1px solid var(--line)}
.body{display:grid;grid-template-columns:minmax(0,1fr);min-height:0;min-width:0}
.body.open{grid-template-columns:minmax(0,1fr) clamp(226px,21vw,304px)}
main>header{padding:26px 32px 22px;gap:18px;border-bottom:1px solid var(--line)}
h2{font-size:25px;line-height:1.3}
#about{margin-top:4px}
.tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;max-width:100%}
.tools .field{width:196px;max-width:100%}
#themes,#mode{border-radius:7px;background:var(--sunk);padding:3px;gap:1px}
.tools .pick{min-height:28px;font-size:12px}
.tools .pick[aria-pressed=true]{background:var(--page);color:var(--ink);box-shadow:0 1px 3px var(--shade),0 0 0 1px var(--line)}
.stage{flex:1;min-height:0;overflow:auto;padding:28px 32px 44px;background:var(--page);color:var(--ink);--edge:var(--line2);--soft:var(--muted);--tint:var(--hover);--bar:var(--link)}
.stage[data-theme=light]{background:#fff;color:#172722;--edge:#14201c24;--soft:#5e6965;--tint:#14201c0c;--bar:#035d47}
.stage[data-theme=dark]{background:#141e1a;color:#fbfaf6;--edge:#fbfaf632;--soft:#afbbb5;--tint:#fbfaf611;--bar:#b4ebc9}
.stage button{align-self:start;border:0;background:none;padding:0;text-align:left;border-radius:8px;min-width:0}
.stage button:hover{background:var(--tint)}
.stage [aria-pressed=true]{outline:2px solid var(--bar);outline-offset:4px}
section+section{margin-top:32px}section h3{font-size:16px;line-height:22px;margin-bottom:14px;text-transform:capitalize}
.soft{color:var(--soft)}
.ramp,.swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(152px,100%),1fr));gap:20px 16px}
.ramp{grid-template-columns:repeat(auto-fit,minmax(min(90px,100%),1fr));gap:12px 5px}
.chip{display:block;height:84px;border-radius:9px;box-shadow:inset 0 0 0 1px var(--edge);background:var(--paint),repeating-conic-gradient(#d9dedc 0 25%,#fff 0 50%) 0 0/12px 12px}
.ramp .chip{height:66px;border-radius:6px}
.label{display:block;margin-top:9px;overflow-wrap:anywhere;font-weight:500;font-size:13px;line-height:18px}
.label.soft{font:400 11.5px/17px "Threadmark Mono",monospace;margin-top:3px}
.token-list{display:grid}
.stage .token-item{display:grid;grid-template-columns:minmax(110px,1fr) minmax(85px,1fr) minmax(85px,1fr);align-items:center;gap:12px;border-bottom:1px solid var(--edge);padding:12px 6px;border-radius:0}
.token-item>span{display:flex;align-items:center;gap:10px;overflow-wrap:anywhere}
.token-item .chip{height:30px;width:30px;flex:none;border-radius:6px}
.token-item .mono{font-size:11.5px}
.token-item:first-child{font-size:12px;color:var(--soft);font-weight:500}
.token-item>[data-selected=true]{color:var(--bar);font-weight:600}
.faces{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(240px,100%),1fr));gap:14px}
.face{padding:22px;border:1px solid var(--edge);border-radius:12px}
.face b{display:block;font-weight:400;font-size:56px;line-height:1.1}
.face i{display:block;margin:12px 0 16px;font-style:normal;font-size:16px;line-height:24px;overflow-wrap:anywhere}
.stage .line{display:grid;grid-template-columns:minmax(100px,28%) minmax(0,1fr);gap:6px 28px;align-items:center;width:100%;padding:18px 6px;border-radius:0;border-bottom:1px solid var(--edge)}
.line .label{margin-top:0}.sample{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:3px 0}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(150px,100%),1fr));gap:24px}
.corner{display:block;height:104px;border:1px solid var(--bar);background:var(--tint)}
.shadows{gap:40px;padding:14px}.lift{display:block;height:100px;border-radius:10px;background:#fff;margin-bottom:18px}
[data-theme=dark] .lift{background:#24302b}
.measure{display:grid;grid-template-columns:minmax(110px,24%) 78px minmax(0,1fr);gap:16px;align-items:center;width:100%;min-height:50px}
.measure i{display:block;height:16px;max-width:100%;border-radius:3px;background:var(--bar)}
.measure span{overflow-wrap:anywhere}
.track{position:relative;height:16px;margin-right:16px;border-radius:8px;background:var(--tint)}
.track b{position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;background:var(--bar)}
aside{padding:24px;background:var(--rail)}
aside h3{font-size:16px;overflow-wrap:anywhere;padding-right:22px}
aside dl{margin:22px 0;display:grid;gap:16px}
dt{color:var(--muted);font-size:12px}
dd{margin:4px 0 0;overflow-wrap:anywhere}
.big{height:124px;border-radius:10px;margin-bottom:20px}
.actions{display:flex;flex-wrap:wrap;gap:8px}.empty{max-width:460px;margin:0}
#dismiss{position:relative;float:right;font-size:20px;border:1px solid var(--line);background:var(--page);color:var(--ink);border-radius:50%;width:28px;height:28px;line-height:20px;margin:5px 5px 0 0;padding:0}
@media(max-width:1000px){.app{grid-template-columns:174px minmax(0,1fr)}main>header,.stage{padding:20px}.body.open{grid-template-columns:minmax(0,1fr) 222px}aside{padding:16px}.token-item .chip{display:none}}
@media(max-width:780px){
 .app{grid-template-rows:auto minmax(0,1fr);grid-template-columns:100%}
 .tabs{flex-direction:row;padding:8px 12px;align-items:center;border:0;border-bottom:1px solid var(--line)}
 .tabs a{min-height:32px}.tabs a small,.tabs a:not(:first-child)::before{display:none}
 .token-divider{margin:0;padding:0 8px;border:0}
 .body.open{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto}
 aside{max-height:38dvh;border-left:0;border-top:1px solid var(--line)}
 .big{width:48px;height:48px;float:left;margin:0 12px 8px 0}
 aside dl{clear:both;margin:12px 0;gap:10px}
 .stage .line{grid-template-columns:1fr}.stage .token-item{grid-template-columns:minmax(88px,1.3fr) 1fr 1fr;gap:6px}
 .measure{grid-template-columns:minmax(0,1fr) 64px}.measure>:last-child{grid-column:1/-1}
 main>header{gap:10px;padding:14px 16px}.tools{gap:6px}.tools .field{flex:1 1 150px;width:auto;min-width:0}
 .stage{padding:16px}.swatches{grid-template-columns:repeat(auto-fill,minmax(min(128px,100%),1fr))}.ramp{grid-template-columns:repeat(auto-fill,minmax(68px,1fr))}
}`;

export function start() {
  // Fonts have to be declared in the document. Its own name keeps it apart from the app's.
  const fonts = document.createElement("style");
  fonts.textContent = '@font-face{font-family:"Threadmark Mono";src:url(/__threadmark/geist-mono-400.woff2)}';
  fonts.textContent += `@font-face{font-family:"Threadmark UI";font-weight:400;src:url(/__threadmark/geist-400.woff2);font-display:swap}
@font-face{font-family:"Threadmark UI";font-weight:500;src:url(/__threadmark/geist-500.woff2);font-display:swap}
@font-face{font-family:"Threadmark UI";font-weight:600;src:url(/__threadmark/geist-600.woff2);font-display:swap}`;
  document.head.append(fonts);
  const page = document.getElementById("threadmark-tokens").attachShadow({ mode: "open" });
  page.innerHTML = `<style>${CSS}</style><div class="app"><nav class="tabs" id="tabs" aria-label="Design system"></nav><div class="body" id="body">
<main><header><div><h2 id="title"></h2><div class="muted" id="about">&nbsp;</div></div><div class="tools"><input id="specimen" class="field" aria-label="Typography sample" placeholder="Type a sample" hidden><div class="group" id="mode" role="group" aria-label="Color view" hidden><button class="pick" type="button">Grid</button><button class="pick" type="button">Table</button></div><div class="group" id="themes" role="group" aria-label="Theme" hidden></div><input id="find" class="field" type="search" aria-label="Find a token" placeholder="Find a token or value"></div></header><div class="stage" id="stage" tabindex="-1"></div></main>
<aside aria-label="Details" id="details" hidden></aside></div></div>`;
  const $ = (id) => page.getElementById(id);
  const el = (tag, props = {}, ...kids) => { const node = document.createElement(tag); for (const [key, value] of Object.entries(props)) key in node ? (node[key] = value) : node.setAttribute(key, value); node.append(...kids); return node; };
  const styled = (node, styles) => { for (const [key, value] of Object.entries(styles)) if (value) node.style.setProperty(key, value); return node; };

  let data = { kinds: [] };
  let theme = "light";
  let table = false;
  let sample = SAMPLE;
  let kind = location.hash.slice(1);
  let chosen = null;
  const now = (token) => token[theme];
  const source = (token) => theme === "dark" ? token.darkFile ?? token.file : token.file;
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

  function colorTable(entry) {
    const items = all(entry).filter(matches);
    const value = (token, mode) => el("span", { className: "mono soft", "data-selected": String(mode === theme) },
      styled(el("i", { className: "chip" }), { "--paint": "linear-gradient(" + token[mode] + "," + token[mode] + ")" }), token[mode]);
    return el("div", { className: "token-list" },
      el("div", { className: "token-item" }, ...["Variable", "Light", "Dark"].map(text => el("span", { "data-selected": String(text.toLowerCase() === theme) }, text))),
      ...items.map(token => pick("token-item", token, el("span", {}, token.name), value(token, "light"), value(token, "dark"))));
  }
  const draw = {
    colors: ({ groups }) => groups.map(({ name, ramp, items }) => [name, ramp, items.filter(matches)]).filter(([, , items]) => items.length).map(([name, ramp, items]) =>
      section(name || (groups.length > 1 ? "Other colors" : ""), styled(el("div", { className: ramp ? "ramp" : "swatches" }, ...items.map((token) => pick("", token, chip(token), label(token.label), label(now(token), true)))), ramp ? { "--steps": String(Math.min(items.length, 12)), "max-width": `${items.length * 104}px` } : {}))),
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
          styled(el("span", { className: "sample" }, sample), textStyle(style.parts)));
      })))));
      const rest = loose.filter(matches);
      if (rest.length) out.push(section(out.length ? "More" : "", el("div", {}, ...rest.map((token) => pick("line", token, el("span", {}, el("span", { className: "label" }, token.name.slice(2)), label(now(token), true)), styled(el("span", { className: "sample" }, sample), { "font-size": "20px", "line-height": "28px", ...looseStyle(token) }))))));
      return out;
    },
    radius: ({ items }) => [el("div", { className: "cards" }, ...items.map((token) => pick("", token, styled(el("span", { className: "corner" }), { "border-radius": now(token) }), label(token.name.slice(2)), label(size(now(token)), true))))],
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
    const duplicates = (item) => (item.duplicates || []).flatMap((other) =>
      row(`Also defined in ${other.file} (${other.theme})`, other.value));
    // A link to another token shows what it leads to as well.
    const both = (written, final) => (written === undefined ? undefined : written === final ? written : `${written} → ${final}`);
    const copy = (name, text) => { const button = el("button", { type: "button", className: "btn" }, name); button.onclick = async () => { let done = true; try { await navigator.clipboard.writeText(text); } catch { done = false; } button.textContent = done ? "Copied" : "Couldn't copy"; setTimeout(() => (button.textContent = name), 1600); }; return button; };
    const dismiss = el("button", { id: "dismiss", type: "button", "aria-label": "Close details", onclick: () => {
      const origin = [...$("stage").querySelectorAll("[data-name]")].find(item => item.dataset.name === chosen);
      chosen = null; drawDetails(); origin?.setAttribute("aria-pressed", "false"); origin?.focus();
    } }, "×");
    if (style) {
      $("details").replaceChildren(dismiss, el("h3", {}, style.name),
        el("dl", {}, ...Object.entries(PARTS).filter(([part]) => style.parts[part]).flatMap(([part, name]) => {
          const item = style.parts[part];
          return [el("div", {}, el("dt", {}, name), el("dd", { className: "mono" }, now(item)),
            el("dd", { className: "mono muted" }, item.name), el("dd", { className: "mono muted" }, source(item))), ...duplicates(item)];
        })),
        el("div", { className: "actions" }, copy("Copy CSS", Object.entries(textStyle(Object.fromEntries(Object.entries(style.parts).map(([part, item]) => [part, { light: `var(${item.name})`, dark: `var(${item.name})` }])))).filter(([, value]) => value).map(([key, value]) => `${key}: ${value};`).join("\n"))));
      return undefined;
    }
    const isColor = kind === "colors" || kind === "gradients";
    $("details").replaceChildren(dismiss, ...(isColor ? [(() => { const big = chip(token); big.className = "chip big"; return big; })()] : []), el("h3", {}, token.name),
      el("dl", {}, ...row("Value", both(theme === "dark" ? token.darkValue ?? token.value : token.value ?? token.darkValue, now(token))),
        ...row("Set in", source(token)), ...duplicates(token)),
      el("div", { className: "actions" }, copy("Copy variable", `var(${token.name})`), copy("Copy value", now(token))));
    return undefined;
  }

  function navigation() {
    drawTabs($("tabs"), data.kinds.map(item => item.kind), kind || "tokens");
    const icons = { colors:"◉", type:"Aa", spacing:"↔", sizes:"□", radius:"╭", shadows:"◫", gradients:"◩", motion:"∿", other:"⋯" };
    for (const link of $("tabs").querySelectorAll("a")) {
      const entry = data.kinds.find(item => "#" + item.kind === link.hash);
      if (!entry) continue;
      link.setAttribute("aria-label", TITLES[entry.kind]);
      link.dataset.icon = icons[entry.kind];
      link.append(el("small", { "aria-hidden": "true" }, entry.count));
    }
  }
  function drawStage() {
    navigation();
    $("mode").hidden = kind !== "colors";
    $("specimen").hidden = kind !== "type";
    for (const button of $("mode").children) button.setAttribute("aria-pressed", (button.textContent === "Table") === table);
    const entry = data.kinds.find((item) => item.kind === kind);
    if (!entry) {
      $("title").textContent = "Tokens"; $("about").textContent = "\u00a0"; $("themes").hidden = true;
      $("stage").replaceChildren(el("p", { className: "empty" }, "No design tokens were found. This page shows CSS variables set for the whole page, such as --brand on :root or in Tailwind's @theme. Tokens kept in a Tailwind config file, SCSS or JavaScript aren't read yet."));
      return;
    }
    const tokens = all(entry);
    const files = [...new Set(tokens.flatMap(({ file, darkFile, duplicates = [] }) => [file, darkFile, ...duplicates.map((item) => item.file)]).filter(Boolean))];
    $("title").textContent = TITLES[kind];
    $("about").textContent = tokens.length + (tokens.length === 1 ? " token" : " tokens") + " · " + files.length + (files.length === 1 ? " source file" : " source files") + (kind === "motion" ? " · Select to play" : "");
    $("themes").hidden = !tokens.some((token) => token.light !== token.dark || token.darkFile || (token.darkValue !== undefined && token.darkValue !== token.value));
    $("themes").replaceChildren(...["light", "dark"].map((name) => { const button = el("button", { type: "button", className: "pick", "aria-pressed": String(theme === name) }, name === "light" ? "Light" : "Dark"); button.onclick = () => { theme = name; drawStage(); drawDetails(); }; return button; }));
    $("stage").dataset.theme = $("themes").hidden || (table && kind === "colors") ? page.host.dataset.theme : theme;
    $("stage").dataset.kind = kind;
    const drawn = tokens.some(matches) || entry.styles?.some(matches) ? (table && kind === "colors" ? [colorTable(entry)] : draw[kind](entry)) : [];
    $("stage").replaceChildren(...(drawn.length ? drawn : [el("p", { className: "empty soft" }, `No ${TITLES[kind].toLowerCase()} match.`)]));
  }
  function open(name) {
    kind = name; chosen = null;
    if (location.hash !== `#${name}`) history.replaceState(null, "", `#${name}`);
    drawStage(); drawDetails(); $("stage").scrollTop = 0;
  }
  for (const button of $("mode").children) button.onclick = () => { table = button.textContent === "Table"; drawStage(); };
  $("specimen").oninput = () => { sample = $("specimen").value || SAMPLE; drawStage(); };
  $("find").oninput = () => {
    drawStage();
    // Nothing of this sort matches, but something else does: go there.
    const entry = data.kinds.find((item) => item.kind === kind);
    const other = entry && !all(entry).some(matches) && data.kinds.find((item) => all(item).some(matches));
    if (other) open(other.kind);
    else if (!Array.from($("stage").querySelectorAll("[data-name]")).some(item => item.dataset.name === chosen)) { chosen = null; drawDetails(); }
  };
  async function load() {
    data = await (await fetch("tokens.json")).json();
    if (!data.kinds.some((entry) => entry.kind === kind)) kind = data.kinds[0]?.kind;
    drawStage(); drawDetails();
  }
  followTheme(page.host, drawStage);
  // The tabs link to #colors, #type and so on.
  addEventListener("hashchange", () => { const name = location.hash.slice(1); if (name !== kind && data.kinds.some((entry) => entry.kind === name)) open(name); });
  import.meta.hot?.on("vite:afterUpdate", load);
  return load();
}

const supports = (property, value) => globalThis.CSS.supports(property, value);
