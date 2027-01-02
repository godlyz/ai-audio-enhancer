import type { MetadataRoute } from "next";
import { absoluteSiteUrl, localePublicPath, normalizeRoutePath, siteConfig } from "../lib/site-config";
import { SUPPLEMENTAL_ROUTES } from "../lib/content-loader";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  const primary: MetadataRoute.Sitemap = siteConfig.routes.filter((route) => route.index !== false).map((route) => ({
    url: absoluteSiteUrl(route.path === "/" ? "/" : route.path),
    // The page's own last content change (written when its words are), never the build time.
    ...(route.lastModified ? { lastModified: route.lastModified } : {}),
    changeFrequency: normalizeRoutePath(route.path) === "/" ? "weekly" : "monthly",
    priority: normalizeRoutePath(route.path) === "/" ? 1 : 0.7,
  }));
  const seenPaths = new Set(siteConfig.routes.map((route) => normalizeRoutePath(route.path)));
  const supplemental: MetadataRoute.Sitemap = SUPPLEMENTAL_ROUTES
    .filter((route) => !seenPaths.has(normalizeRoutePath(route.path)))
    .map((route) => ({
      url: absoluteSiteUrl(route.path),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    }));
  // Locale pages ship in the same sitemap under their public /{code}/ paths;
  // a site without locales contributes nothing here.
  const locales: MetadataRoute.Sitemap = (siteConfig.locales ?? []).flatMap((locale) =>
    locale.routes.filter((route) => route.index !== false).map((route) => ({
      url: absoluteSiteUrl(localePublicPath(locale.code, route.path)),
      ...(route.lastModified ? { lastModified: route.lastModified } : {}),
      changeFrequency: normalizeRoutePath(route.path) === "/" ? "weekly" as const : "monthly" as const,
      priority: normalizeRoutePath(route.path) === "/" ? 0.8 : 0.6,
    })));
  return [...primary, ...supplemental, ...locales];
}
