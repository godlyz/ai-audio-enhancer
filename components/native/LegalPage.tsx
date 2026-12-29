import type { ReactNode } from "react";
import type { NativeRouteProps } from "./registry";
import { HeroTool } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { CopySectionView, type CopySection } from "./PageBits";

/** A policy page's shell: its approved heading and lead, the sections a page file names by id, a way back to the tool. */
export function LegalShell({ route, content, config, sections, toolLine = true }: NativeRouteProps & { sections: ReactNode; toolLine?: boolean }) {
  return (
    <>
      <a className="ss-skip" href="#main">{content.h1 ?? content.title}</a>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main" className="ae-page ae-legal">
        <HeroTool title={content.h1 ?? content.title} lead={content.heroText}>{null}</HeroTool>
        <article>
        {sections}
        </article>
        {toolLine ? (
          <p className="ae-legal-tool">
            Cleaning a recording needs no account: <a href="/#tool">open the free enhancer</a>.
          </p>
        ) : null}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
