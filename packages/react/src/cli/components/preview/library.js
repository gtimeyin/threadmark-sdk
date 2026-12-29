import { node, button } from "./workspace.js";
import { capture, figure, storage } from "./checks.js";

const uuid = value => typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
const field = (value, limit) => typeof value === "string" && value.length <= limit;

// The only inbound format is a bounded list of plain feedback records. Never
// read images, HTML, prop values or source code from reviewers.
export function mergeFeedback(entries, data) {
  if (data?.format !== "threadmark-feedback/1" || !Array.isArray(data.items) || data.items.length > 2000) {
    throw new Error("Choose a Threadmark feedback JSON file with up to 2,000 entries.");
  }
  const byRevision = new Map(entries.map(entry => [entry.id, entry]));
  const seen = new Set(entries.flatMap(entry => entry.feedback.map(item => item.id)));
  const added = [];
  for (const item of data.items) {
    if (!item || !uuid(item.id) || !uuid(item.revision) || !field(item.author, 80) || !item.author.trim() ||
      !["Comment", "Approved", "Changes requested"].includes(item.action) || !field(item.note, 4000) ||
      (item.action === "Comment" && !item.note.trim()) || !Number.isSafeInteger(item.time) ||
      item.time < 0 || item.time > 8640000000000000) throw new Error("This file contains invalid feedback.");
    if (!byRevision.has(item.revision)) throw new Error("Feedback is for a different library or a removed snapshot. No changes made.");
    if (seen.has(item.id)) continue;
    const { id, revision, author, action, note, time } = item;
    added.push({ id, revision, author, action, note, time });
    seen.add(id);
  }
  for (const item of added) byRevision.get(item.revision).feedback.push(item);
  for (const entry of entries) entry.feedback.sort((a, b) => a.time - b.time);
  return added.length;
}

export function decision(feedback) {
  const latest = new Map();
  for (const item of feedback) if (item.action !== "Comment") latest.set(item.author, item.action);
  if ([...latest.values()].includes("Changes requested")) return "Changes requested";
  return latest.size ? "Approved" : "Awaiting review";
}

export function renderLibrary(template, entries) {
  const snapshots = entries.map(({ id, name, variant, png, width, height, date, feedback }) =>
    ({ id, name, variant, png, width, height, date, feedback }));
  // Script data still has an HTML end tag. Never substitute literal '<' or
  // let user text be interpreted as a String.replace replacement pattern.
  const content = JSON.stringify(snapshots).replaceAll("<", "\\u003c");
  return template.replace("/*LIBRARY_DATA*/", () => content);
}

function download(html) {
  const link = node("a");
  link.href = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  link.download = "threadmark-library.html";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export async function library(panel, project, component, frame, variant) {
  const key = "library:1:" + project;
  const body = node("div", "library");
  panel.replaceChildren(body);
  const { value: entries = [], temporary } = await storage(key);
  if (!body.isConnected) return;
  const actions = node("div", "group");
  const status = node("p", "muted");
  status.setAttribute("role", "status");
  const list = node("div");
  const heading = node("h3");
  const input = node("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.hidden = true;
  input.setAttribute("aria-label", "Feedback file");
  body.append(node("h2", "", "Review library"), node("p", "muted",
    "Add snapshots from the canvas, then share the HTML file. Reviewers can comment, approve or request changes offline. Import their JSON feedback here."),
    actions, input, status, heading, list);
  const persist = async message => {
    for (const action of actions.children) action.disabled = true;
    const result = await storage(key, entries);
    for (const action of actions.children) action.disabled = false;
    draw();
    status.textContent = message + (result.temporary ? " Storage unavailable. This visit only." : "");
  };
  const add = button("Add snapshot", async () => {
    add.disabled = true;
    status.textContent = "Capturing " + component.name + "…";
    try {
      const label = variant();
      const image = await capture(frame, { share: true });
      if (!body.isConnected) return;
      if (entries.some(e => e.name === component.name && e.variant === label && e.png === image.png)) {
        status.textContent = "This snapshot is already in the library.";
        return;
      }
      entries.unshift({ id: crypto.randomUUID(), name: component.name, variant: label, ...image, feedback: [] });
      await persist("Snapshot added. Check the images for private information before sharing.");
    } catch (error) { status.textContent = "Couldn’t add snapshot. " + error.message; }
    finally { add.disabled = false; }
  }, true);
  const save = button("Download library", async () => {
    try {
      const response = await fetch("./library.html");
      if (!response.ok) throw new Error();
      download(renderLibrary(await response.text(), entries));
      status.textContent = "Share the HTML file with reviewers. Ask them to return their feedback file.";
    } catch { status.textContent = "Couldn’t download the library. Check the preview server and try again."; }
  });
  const receive = button("Import feedback", () => input.click());
  actions.append(add, save, receive);
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = "";
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error("Feedback files must be under 16 MB.");
      const data = JSON.parse(await file.text());
      if (!body.isConnected) return;
      const count = mergeFeedback(entries, data);
      await persist(count ? "Imported " + count + (count === 1 ? " response." : " responses.") : "No new feedback.");
    } catch (error) { status.textContent = error instanceof SyntaxError ? "Choose a valid feedback JSON file." : error.message; }
  };
  function draw() {
    heading.textContent = entries.length + (entries.length === 1 ? " snapshot" : " snapshots");
    save.disabled = receive.disabled = !entries.length;
    list.replaceChildren(node("p", "muted", "Files include the images, names and feedback below. Form fields and embedded media are hidden. Check for private text before sharing. Reviewer names are self-reported."));
    for (const entry of entries) {
      const row = node("article", "review-entry");
      const info = node("div");
      const remove = button("Remove", () => {
        if (remove.textContent !== "Confirm removal") { remove.textContent = "Confirm removal"; return; }
        entries.splice(entries.indexOf(entry), 1);
        persist("Removed the snapshot and its feedback.");
      });
      const controls = node("div", "group");
      controls.append(remove);
      info.append(node("h3", "", entry.name + " · " + entry.variant), node("small", "muted", new Date(entry.date).toLocaleString()),
        node("p", "", decision(entry.feedback)), controls);
      row.append(figure(entry.width + " × " + entry.height, entry.png), info);
      if (entry.feedback.length) {
        const details = node("details");
        details.open = true;
        details.append(node("summary", "", "Feedback · " + entry.feedback.length));
        for (const item of entry.feedback) {
          const feedback = node("blockquote");
          feedback.append(node("strong", "", item.author + " · " + item.action), node("p", "", item.note), node("small", "muted", new Date(item.time).toLocaleString()));
          details.append(feedback);
        }
        row.append(details);
      }
      list.append(row);
    }
  }
  if (temporary) status.textContent = "Storage unavailable. This visit only.";
  draw();
}
