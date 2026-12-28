// Small projects for `threadmark components preview`, using this repository's own React and Vite.
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The same as bin/threadmark.mjs, from the source files.
const RUN = `import { main } from ${JSON.stringify(new URL("../../src/cli/main.js", import.meta.url).href)}; process.exit(await main(process.argv.slice(1)));`;
const MODULES = fileURLToPath(new URL("../../../../node_modules/", import.meta.url));

export async function makeProject(files, packages = ["react", "react-dom", "scheduler", "vite", "@vitejs"]) {
  const root = await mkdtemp(join(tmpdir(), "threadmark-preview-test-"));
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), typeof content === "string" ? content : JSON.stringify(content));
  }
  await mkdir(join(root, "node_modules"), { recursive: true });
  for (const name of packages) await symlink(join(MODULES, name), join(root, "node_modules", name));
  return { root, remove: () => rm(root, { recursive: true, force: true }) };
}

/** Runs the command in its own process, as people do, until it prints its address. `stop()` is Ctrl+C, and gives the exit code. */
export async function preview(root, args = []) {
  const child = spawn(process.execPath, ["--input-type=module", "-e", RUN, "--", "components", "preview", "--root", root, ...args]);
  let out = "";
  let err = "";
  const done = new Promise((resolve) => { child.on("close", (code) => resolve(code)); });
  child.stderr.on("data", (text) => { err += text; });
  const started = new Promise((resolve) => { child.stdout.on("data", (text) => { out += text; if (/http:\/\/\S+\n/.test(out)) resolve(); }); });
  await Promise.race([started, done]);
  const url = /http:\/\/\S+/.exec(out)?.[0];
  return { url, code: url ? undefined : await done, out: () => out, err: () => err, stop: () => { child.kill("SIGINT"); return done; } };
}

export const VITE_APP = {
  "package.json": { name: "vite-app", dependencies: { react: "*", "react-dom": "*" } },
  "vite.config.js": `import react from "@vitejs/plugin-react";
    export default { plugins: [react(), { name: "own-api", enforce: "pre", configureServer(server) { server.middlewares.use((request, response, next) => (request.url.startsWith("/api") || request.method === "POST" ? response.end("real data") : next())); } }], server: { port: 4000, proxy: { "/backend": "http://127.0.0.1:1" } } };`,
  "index.html": `<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>`,
  "src/main.jsx": `import "./app.css"; import { App } from "./App"; export { App };`,
  "src/app.css": ":root { --brand: rgb(3, 93, 71); --accent: var(--brand); --radius-md: 6px; --text-title: 32px; --text-title--font-weight: 600; --duration-fast: 150ms; } .dark { --brand: rgb(224, 243, 84); } .btn { background: var(--brand); color: white; }",
  "src/ui/button.tsx": `export function Button({ tone = "calm", children, onClick }: { tone?: "calm" | "loud"; children: React.ReactNode; onClick?: () => void }) { return <button className="btn" data-tone={tone} onClick={onClick}>{children}</button>; }`,
  "src/ui/table.tsx": `function Root({ children }: { children: React.ReactNode }) { return <table><tbody>{children}</tbody></table>; }
    function Row({ children }: { children: React.ReactNode }) { return <tr>{children}</tr>; }
    export const Table = Object.assign(Root, { Row });`,
  "src/ui/caller.tsx": `import { useEffect, useState } from "react";
    export function Caller({ label }: { label: string }) {
      const [said, say] = useState("waiting");
      useEffect(() => { Promise.allSettled([fetch("/api/me").then((r) => r.status), fetch("https://example.com/")]).then(([own, other]) => say(\`\${own.value} \${other.status}\`)); }, []);
      return <p>{label}: {said}</p>;
    }`,
  "src/ui/broken.tsx": `export function Broken({ label }: { label: string }) { if (label) throw new Error("No theme found"); return <p />; }`,
  "src/App.tsx": `import { Button } from "./ui/button"; import { Table } from "./ui/table"; import { Caller } from "./ui/caller"; import { Broken } from "./ui/broken";
    export function App() { return <main><Button tone="loud" onClick={() => {}}>Save it</Button><Button>Cancel</Button><Table><Table.Row><td>Ada</td></Table.Row></Table><Caller label="Status" /><Broken label="Oh" /></main>; }`,
};

export const NEXT_APP = {
  "package.json": { name: "next-app", dependencies: { next: "*", react: "*" } },
  "tsconfig.json": `{ // Next's own default
    "compilerOptions": { "jsx": "preserve", "paths": { "@/*": ["./src/*"] } } }`,
  ".env.local": "NEXT_PUBLIC_KEY=do-not-read-me",
  "vite.config.js": `throw new Error("A Next.js project's Vite config is for something else, so it is left alone");`,
  "src/app/layout.tsx": `import "./globals.css"; export default function Layout({ children }) { return <html lang="en" className="theme"><body>{children}</body></html>; }`,
  "src/app/globals.css": ".theme a { color: rgb(241, 87, 34); }",
  "src/app/actions.ts": `"use server";\nimport { readFile } from "node:fs/promises";\nexport async function save() { return readFile("secret"); }`,
  "src/ui/nav-link.tsx": `import Link from "next/link"; import { usePathname } from "next/navigation"; import { save } from "@/app/actions";
    export function NavLink({ href, children }: { href: string; children: React.ReactNode }) { return <Link href={href} data-path={usePathname()} data-key={process.env.NEXT_PUBLIC_KEY ?? "none"} onClick={() => save()}>{children}</Link>; }`,
  "src/ui/tag.tsx": `export function Tag({ children }: { children: React.ReactNode }) { return <span>{children}</span>; }`,
  "src/app/page.tsx": `import { NavLink } from "@/ui/nav-link"; import { Tag } from "@/ui/tag"; export default function Page() { return <><Tag>New</Tag><NavLink href="/a">Pricing</NavLink><NavLink href="/b">About</NavLink></>; }`,
};
