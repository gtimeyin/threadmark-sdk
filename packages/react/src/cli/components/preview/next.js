// Small stand-ins for the parts of Next.js that need its server or router. Served as virtual modules, so `react` is the project's own.
const navigation = `
const router = { push() {}, replace() {}, refresh() {}, back() {}, forward() {}, prefetch() {} };
export const useRouter = () => router;
export const usePathname = () => "/";
const search = new URLSearchParams();
export const useSearchParams = () => search;
export const useParams = () => ({});
export const useSelectedLayoutSegment = () => null;
export const useSelectedLayoutSegments = () => [];
export const redirect = () => {};
export const permanentRedirect = () => {};
export const notFound = () => {};
export const useServerInsertedHTML = () => {};
export class ReadonlyURLSearchParams extends URLSearchParams {}
export const RedirectType = { push: "push", replace: "replace" };`;

const refused = (names) => `const refuse = () => { throw new Error("This needs the app's server, which a preview doesn't have."); };\n${names.map((name) => `export const ${name} = refuse;`).join("\n")}`;

export const NEXT_SHIMS = {
  "next/link": `import { createElement, forwardRef } from "react";
export default forwardRef(function Link({ href, prefetch, replace, scroll, shallow, legacyBehavior, passHref, locale, onNavigate, ...props }, ref) { return createElement("a", { ...props, ref, href: typeof href === "string" ? href : href?.pathname || "#" }); });
export const useLinkStatus = () => ({ pending: false });`,
  "next/image": `import { createElement } from "react";
export default function Image({ src, fill, priority, loader, quality, placeholder, blurDataURL, unoptimized, preload, ...props }) { return createElement("img", { ...props, src: src?.src ?? src?.default?.src ?? src, style: { ...(fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : {}), ...props.style } }); }`,
  "next/dynamic": `import { createElement, lazy, Suspense } from "react";
export default function dynamic(load, options = {}) { const Part = lazy(async () => { const found = await (typeof load === "function" ? load() : load.loader()); return { default: found.default ?? found }; }); return (props) => createElement(Suspense, { fallback: options.loading ? createElement(options.loading) : null }, createElement(Part, props)); }`,
  "next/navigation": navigation,
  "next/router": `${navigation}\nexport default router;`,
  "next/script": "export default function Script() { return null; }",
  "next/head": "export default function Head() { return null; }",
  "next/headers": refused(["headers", "cookies", "draftMode"]),
  "next/cache": refused(["revalidatePath", "revalidateTag", "unstable_cache", "cacheLife", "cacheTag"]),
  "next/server": `${refused(["after", "connection", "userAgent"])}\nexport class NextResponse extends Response {}\nexport class NextRequest extends Request {}`,
  "server-only": "export {};",
  "client-only": "export {};",
};

/** A "use server" file becomes calls that always fail, so its server code never runs in the preview. */
export function withoutServerCode(code) {
  if (!/^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/.test(code)) return null;
  const names = [...code.matchAll(/^export\s+(?:async\s+)?(?:function|const)\s+(\w+)/gm)].map((match) => match[1]);
  return `${names.map((name) => `export const ${name} = async () => { throw new Error("This needs the app's server, which a preview doesn't have."); };`).join("\n")}\nexport default {};`;
}
