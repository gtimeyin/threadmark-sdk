// The different ways to sort a list of components into groups, worked out from where they live and where they're used.

const OTHER = "Other";
const INSIDE = "Only inside other components";
const ROUTES = /^(?:app|pages|routes|screens|views)$/;
// Read from the last word of a name back to the first, so CardButton is a button and ButtonGroup is one too.
const TYPES = [
  ["Buttons", /^(?:Button|Btn|Fab|Cta|Action|Actions|Toggle)$/],
  ["Inputs", /^(?:Input|Field|Form|Select|Checkbox|Radio|Switch|Slider|Textarea|Upload|Uploader|Picker|Combobox|Search|Autocomplete|Editor|Composer|Otp|Dropzone)$/],
  ["Navigation", /^(?:Nav|Navbar|Navigation|Tab|Tabs|Breadcrumb|Breadcrumbs|Pagination|Sidebar|Header|Footer|Link|Steps|Stepper|Topbar|Toc|Rail)$/],
  ["Pop-ups", /^(?:Modal|Dialog|Drawer|Sheet|Popover|Tooltip|Menu|Dropdown|Overlay|Lightbox|Command)$/],
  ["Messages and status", /^(?:Alert|Toast|Toaster|Banner|Notice|Badge|Status|Progress|Spinner|Loader|Loading|Skeleton|Empty|Error|Feedback|Callout)$/],
  ["Charts", /^(?:Chart|Graph|Gauge|Sparkline|Axis|Legend|Plot|Viz|Heatmap|Histogram)$/],
  ["Tables and lists", /^(?:Table|List|Row|Cell|Column|Grid|Item|Tree|Feed|Timeline)$/],
  ["Cards", /^(?:Card|Tile|Panel|Stat)$/],
  ["Text", /^(?:Text|Heading|Title|Label|Typography|Paragraph|Quote|Code|Markdown|Prose|Kbd)$/],
  ["Pictures and icons", /^(?:Icon|Image|Img|Avatar|Logo|Photo|Picture|Video|Illustration|Wordmark|Thumbnail)$/],
  ["Layout", /^(?:Layout|Page|Shell|Section|Container|Stack|Box|Flex|Divider|Separator|Spacer|Scroll|Wrapper|Accordion|Collapsible)$/],
  ["Tags and chips", /^(?:Chip|Tag|Pill|Token|Filter)$/],
];
const ELEMENTS = { button: "Buttons", input: "Inputs", textarea: "Inputs", select: "Inputs", form: "Inputs", a: "Navigation", nav: "Navigation", header: "Navigation", footer: "Navigation", dialog: "Pop-ups", table: "Tables and lists", tr: "Tables and lists", td: "Tables and lists", th: "Tables and lists", ul: "Tables and lists", ol: "Tables and lists", li: "Tables and lists", h1: "Text", h2: "Text", h3: "Text", p: "Text", img: "Pictures and icons", svg: "Pictures and icons", main: "Layout", section: "Layout" };

const wordsIn = (name) => name.replace(/ \(.*$/, "").split(".")[0].match(/[A-Z]+(?![a-z])|[A-Z][a-z0-9]*/g) || [name];
const foldersOf = (path) => path.split("/").slice(0, -1);

/** Table.Row stays with Table, so a unit is a component and its parts. */
function toUnits(components) {
  const named = new Map(components.map((component, index) => [component.name, index]));
  const units = new Map();
  components.forEach((component, index) => {
    const owner = component.name.includes(" (") ? undefined : named.get(component.name.split(".")[0]);
    const lead = owner ?? index;
    if (!units.has(lead)) units.set(lead, { ...components[lead], items: [lead], parts: [] });
    if (lead !== index) { units.get(lead).items.push(index); units.get(lead).parts.push(component); }
  });
  return [...units.values()];
}

const add = (map, key, unit) => { if (!map.has(key)) map.set(key, []); if (!map.get(key).includes(unit)) map.get(key).push(unit); };

const sizeOf = (units) => units.reduce((sum, { items }) => sum + items.length, 0);

/** Biggest group first, with anything left over at the end. */
function finish(map, { sort = true } = {}) {
  const last = (name) => Number(name === INSIDE) + 2 * Number(name === OTHER);
  // Same order inside a group as in the whole list, most used first.
  const groups = [...map].map(([name, units]) => ({ name, units: [...units].sort((a, b) => a.items[0] - b.items[0]) }));
  if (sort) groups.sort((a, b) => last(a.name) - last(b.name) || sizeOf(b.units) - sizeOf(a.units) || (a.name < b.name ? -1 : 1));
  return groups;
}

/** Sorts by path, moving anything in a folder with fewer than `least` units up to the folder above it. */
function byPath(units, pathsOf, least) {
  let map = new Map();
  for (const unit of units) for (const path of pathsOf(unit)) add(map, path.join("/"), unit);
  for (let depth = Math.max(0, ...[...map.keys()].map((key) => key.split("/").length)); depth > 0; depth -= 1) {
    const next = new Map();
    for (const [key, held] of map) {
      const parts = key ? key.split("/") : [];
      const small = parts.length === depth && held.length < least;
      for (const unit of held) add(next, small ? parts.slice(0, -1).join("/") : key, unit);
    }
    map = next;
  }
  const loose = map.get("") || [];
  map.delete("");
  // Someone shown under a page already doesn't need to be under Other too.
  const placed = new Set([...map.values()].flat());
  for (const unit of loose) if (!placed.has(unit)) add(map, OTHER, unit);
  return map;
}

function byFolder(units, root) {
  const inside = units.map((unit) => foldersOf(unit.file).slice(root ? root.split("/").length : 0));
  let shared = 0;
  while (!root && inside.length && inside.every((path) => path.length > shared && path[shared] === inside[0][shared])) shared += 1;
  return finish(byPath(units, (unit) => [inside[units.indexOf(unit)].slice(shared)], 2));
}

function byFile(units) {
  const files = new Map();
  for (const unit of units) add(files, unit.file, unit);
  const names = [...files].filter(([, held]) => held.length > 1).map(([file]) => file.split("/").pop());
  const map = new Map();
  for (const [file, held] of files) {
    const name = file.split("/").pop();
    const label = names.filter((other) => other === name).length > 1 ? file.split("/").slice(-2).join("/") : name;
    for (const unit of held) add(map, held.length > 1 ? label : OTHER, unit);
  }
  return finish(map);
}

/** Header, HeaderRow and SiteHeader go under Header. A prefix most names carry, such as Vs, says nothing. */
function byName(units) {
  const words = new Map(units.map((unit) => [unit, wordsIn(unit.name)]));
  const first = {};
  for (const [word] of words.values()) first[word] = (first[word] || 0) + 1;
  const prefix = Object.keys(first).find((word) => first[word] > 2 && first[word] / units.length >= 0.6);
  const ends = new Map(units.map((unit) => {
    const all = words.get(unit);
    const kept = all[0] === prefix && all.length > 1 ? all.slice(1) : all;
    return [unit, new Set([kept[0], kept.at(-1)])];
  }));
  const left = new Set(units);
  const map = new Map();
  while (left.size) {
    const count = new Map();
    for (const unit of left) for (const word of ends.get(unit)) count.set(word, (count.get(word) || 0) + 1);
    const [word, size] = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
    if (size < 2) break;
    for (const unit of [...left]) if (ends.get(unit).has(word)) { add(map, word, unit); left.delete(unit); }
  }
  for (const unit of left) add(map, OTHER, unit);
  return finish(map);
}

function byType(units) {
  const map = new Map();
  for (const unit of units) {
    let type;
    // VizAxis and ChartHeader are parts of charts, whatever their last word says.
    if (/^(?:Viz|Chart)$/.test(wordsIn(unit.name)[0])) type = "Charts";
    else for (const word of wordsIn(unit.name).reverse()) if ((type = TYPES.find(([, pattern]) => pattern.test(word) || pattern.test(word.replace(/s$/, "")))?.[0])) break;
    add(map, type || ELEMENTS[unit.element] || OTHER, unit);
  }
  return finish(map);
}

/** The files outside its own library that use a component or one of its parts. */
const usedFrom = (unit, inLibrary) => [...new Set([unit, ...unit.parts].flatMap(({ usedIn }) => Object.keys(usedIn || {})))]
  .filter((file) => !inLibrary(file, unit));

function byPage(units, inLibrary) {
  const area = (file) => {
    const parts = file.replace(/\.[^./]+$/, "").split("/").filter((part) => !/^\(.*\)$/.test(part));
    if (parts[0] === "src") parts.shift();
    if (ROUTES.test(parts[0]) && parts.length > 1) parts.shift();
    if (/^(?:page|index|layout|template)$/.test(parts.at(-1))) parts.pop();
    return parts.length ? parts.slice(0, 2) : ["Home"];
  };
  const map = byPath(units.filter((unit) => usedFrom(unit, inLibrary).length), (unit) => usedFrom(unit, inLibrary).map(area), 5);
  for (const unit of units) if (!usedFrom(unit, inLibrary).length) add(map, INSIDE, unit);
  // What is left of an area once its bigger pages have groups of their own.
  const named = new Map([...map].map(([name, held]) => [[...map.keys()].some((other) => other.startsWith(`${name}/`)) ? `${name}, smaller pages` : name, held]));
  return finish(named);
}

function byUse(units, inLibrary) {
  const map = new Map([["In 5 files or more", []], ["In 2 to 4 files", []], ["In 1 file", []], [INSIDE, []]]);
  for (const unit of units) {
    const files = usedFrom(unit, inLibrary).length;
    add(map, files >= 5 ? "In 5 files or more" : files > 1 ? "In 2 to 4 files" : files ? "In 1 file" : INSIDE, unit);
  }
  return finish(map, { sort: false }).filter(({ units: held }) => held.length);
}

const isUseful = (groups) => groups.filter(({ name }) => name !== OTHER).length > 1;
/** Good enough to show first: most components find a group, and no single group holds nearly everything. */
const isSensible = (groups, all, least) => {
  const other = groups.find(({ name }) => name === OTHER)?.units.length || 0;
  return isUseful(groups) && (all - other) / all >= least && Math.max(...groups.map(({ units }) => units.length)) / all <= 0.75;
};

/**
 * Every way of grouping that tells these components apart, best first choice under "auto".
 * Components are { name, file, usedIn, element }. Groups hold positions in that list, parts right after their owner.
 */
export function groupComponents(components, root, definitionFiles) {
  const units = toUnits(components);
  const definitions = definitionFiles && new Set(definitionFiles);
  const inLibrary = (file, unit) => definitions ? definitions.has(file) : root ? file.startsWith(`${root}/`) : file === unit.file;
  const ways = { folder: byFolder(units, root), file: byFile(units), name: byName(units), type: byType(units), page: byPage(units, inLibrary), use: byUse(units, inLibrary) };
  const auto = [["folder", 0.6], ["file", 0.6], ["name", 0.4]].find(([way, least]) => isSensible(ways[way], units.length, least))?.[0];
  const plain = (groups) => groups.map(({ name, units: held }) => ({ name, items: held.flatMap(({ items }) => items) }));
  return {
    ...(auto ? { auto } : {}),
    ways: Object.fromEntries(Object.entries(ways).filter(([, groups]) => isUseful(groups)).map(([way, groups]) => [way, plain(groups)])),
  };
}
