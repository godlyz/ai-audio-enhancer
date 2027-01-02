// Build-time content loader — the SERVER-ONLY half of the content data plane.
//
// `next build` with output: "export" renders every page in Node, so reading
// the frozen copy documents off disk is legal here and only here. It lives in
// its own module so ./content can stay client-safe: a "use client" component
// that imports a type or `resolveHref` from ./content must not drag "fs" into
// the browser bundle with it.
//
// Import this module from Server Components only (app/**/page.tsx,
// app/llms.txt/route.ts). Authored route components never call it — the page
// they render inside receives the parsed `content` as a prop.
import { promises as fs } from "fs";
import path from "path";
import type { Route } from "./site-config";
import { normalizeRoutePath } from "./site-config";
import { contentFromRoute, sanitizePageContent, type PageContent } from "./content";

export type SupplementalRouteSpec = {
  path: string;
  contentKey: string;
  navLabel: string;
};

export const SUPPLEMENTAL_ROUTES: readonly SupplementalRouteSpec[] = [
  {
    path: "/join-audio-online-free-mp3/",
    contentKey: "join-audio-online-free-mp3",
    navLabel: "Join Audio",
  },
];

export async function loadPageContent(key: string, route?: Route): Promise<PageContent> {
  const candidates = [key, normalizeRoutePath(route?.path ?? "/").slice(1) || "home"];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const raw = await fs.readFile(path.join(process.cwd(), "content", `${candidate}.json`), "utf-8");
      const parsed = JSON.parse(raw) as PageContent;
      if (parsed && typeof parsed.h1 === "string") return sanitizePageContent(parsed);
    } catch {
      continue;
    }
  }
  return contentFromRoute(route);
}

export async function resolveSupplementalRoute(rawPath: string): Promise<Route | null> {
  const normalized = normalizeRoutePath(rawPath);
  const spec = SUPPLEMENTAL_ROUTES.find((entry) => normalizeRoutePath(entry.path) === normalized);
  if (!spec) return null;
  const content = await loadPageContent(spec.contentKey);
  const canonical = content.canonical || spec.path;
  return {
    path: canonical,
    contentKey: spec.contentKey,
    title: content.title || content.h1,
    description: content.description || content.heroText,
    navLabel: spec.navLabel,
    canonical,
    index: true,
  } as unknown as Route;
}
