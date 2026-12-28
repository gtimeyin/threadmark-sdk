// The plain-text summary people see after `threadmark components scan`.

const TOP = 12;
const number = (value) => value.toLocaleString("en-US");
const count = (value, one, many = `${one}s`) => `${number(value)} ${value === 1 ? one : many}`;

function describeOptions(options) {
  return Object.entries(options).filter(([, option]) => !option.guessed).slice(0, 3)
    .map(([name, { values }]) => {
      const names = Object.keys(values);
      return `${name}: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` +${names.length - 6}` : ""}`;
    }).join("  ");
}

export function formatScan(scan, { savedTo } = {}) {
  const { libraries, components, icons, plainHtml, packages, tokens, checked } = scan;
  if (!components.length) {
    return `No shared React components found in ${count(checked.files, "file")}.\nThe scan reads .jsx, .tsx, .js and .ts files. Use --root <dir> if your app is in another folder.\n`;
  }
  const lines = [];
  const show = (list) => {
    const width = Math.max(...list.slice(0, TOP).map(({ name }) => name.length));
    const digits = Math.max(...list.slice(0, TOP).map(({ uses }) => number(uses).length));
    for (const component of list.slice(0, TOP)) {
      lines.push(`  ${component.name.padEnd(width)}  ${number(component.uses).padStart(digits)} ${component.uses === 1 ? "use " : "uses"}  ${describeOptions(component.options)}`.trimEnd());
    }
    if (list.length > TOP) lines.push(`  and ${number(list.length - TOP)} more`);
  };
  libraries.forEach(({ folder, kind, inUse, components: total, mostlyUsedBy }, index) => {
    const unused = total - inUse;
    const heading = `${folder || "."}${kind === "shadcn" ? " (shadcn)" : ""}: ${count(inUse, "component")} in use${unused ? `, ${number(unused)} not used` : ""}`;
    if (mostlyUsedBy !== undefined) lines.push(`${heading}. Mostly used by ${mostlyUsedBy}.`, "");
    else {
      lines.push(heading);
      if (index < 3) show(components.filter((component) => component.library === folder && component.uses));
      lines.push("");
    }
  });
  const loose = components.filter((component) => component.library === null);
  if (loose.length) {
    lines.push(`${libraries.length ? "Shared, but outside those folders" : "Shared components"}: ${number(loose.length)}`);
    show(loose);
    lines.push("");
  }
  const controls = Object.entries(plainHtml).filter(([, { component }]) => component);
  if (controls.length) {
    lines.push("Plain HTML where a component exists (some will be there for a reason)");
    for (const [tag, { uses, component, files }] of controls) lines.push(`  ${number(uses)} <${tag}> in ${count(Object.keys(files).length, "file")}, beside ${component}`);
    lines.push("");
  }
  const kits = packages.filter(({ icons }) => icons === undefined).slice(0, 6);
  if (kits.length) lines.push(`Packages rendered: ${kits.map(({ name, uses }) => `${name} (${number(uses)})`).join(", ")}`);
  for (const { folder, icons: total, inUse } of icons) lines.push(`Icons: ${number(inUse)} of ${number(total)} used from ${folder}`);
  if (tokens.length) {
    const dark = tokens.filter((token) => token.dark !== undefined).length;
    lines.push(`Design tokens: ${number(tokens.length)} CSS variables${dark ? `, ${number(dark)} with a dark value` : ""}`);
  }
  lines.push(`Read ${count(checked.files, "code file")} and ${count(checked.stylesheets, "stylesheet")}.`);
  if (checked.unreadable.length) lines.push(`Couldn't read ${count(checked.unreadable.length, "file")}: ${checked.unreadable.slice(0, 3).join(", ")}${checked.unreadable.length > 3 ? ", …" : ""}`);
  if (checked.otherFrameworks) lines.push(`Skipped ${count(checked.otherFrameworks, "Vue, Svelte or Astro file")}. The scan reads React only.`);
  if (checked.tooLarge) lines.push(`Skipped ${count(checked.tooLarge, "file")} over 2 MB.`);
  if (savedTo) lines.push("", `Saved to ${savedTo}. Nothing was uploaded.`);
  return `${lines.join("\n")}\n`;
}
