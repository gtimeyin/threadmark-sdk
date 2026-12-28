// What the Components and Tokens pages share: the row of tabs, and the theme they're shown in.

export const TITLES = { colors: "Colors", type: "Typography", spacing: "Spacing", sizes: "Sizes", radius: "Radius", shadows: "Shadows", gradients: "Gradients", motion: "Motion", other: "Other" };

const isLight = () => new URLSearchParams(location.search).get("theme") === "light";

/** Draws the tabs. `current` is a kind of token, or "components". */
export function drawTabs(box, kinds, current) {
  const query = isLight() ? "?theme=light" : "";
  const tabs = [["components", "Components", `./${query}`], ...Object.keys(TITLES).filter((kind) => kinds.includes(kind)).map((kind) => [kind, TITLES[kind], `tokens${query}#${kind}`])];
  // The page behind this one explains what counts as a token.
  if (tabs.length === 1) tabs.push(["tokens", "Tokens", `tokens${query}`]);
  box.replaceChildren(...tabs.map(([kind, title, href]) => {
    const link = document.createElement("a");
    link.textContent = title;
    link.href = href;
    if (kind === current) link.setAttribute("aria-current", "page");
    return link;
  }));
}

/** Dark unless the address says light. Threadmark's dashboard sends its own theme when it changes. */
export function followTheme(element, changed) {
  const apply = () => { element.dataset.theme = isLight() ? "light" : "dark"; };
  apply();
  addEventListener("message", ({ source, data }) => {
    if (source !== parent || source === window || data?.to !== "threadmark-components" || !["light", "dark"].includes(data.theme)) return;
    const url = new URL(location.href);
    if (data.theme === "light") url.searchParams.set("theme", "light"); else url.searchParams.delete("theme");
    history.replaceState(null, "", url);
    apply();
    changed();
  });
}
