import { HeroTool, Section, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { EnhanceTool } from "@/components/site/EnhanceTool";
import { CopySections, ToolClosing } from "./PageBits";
import { resolveHref } from "@/lib/content";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/remove-background-noise-from-audio.json";
import type { NativeRouteProps } from "./registry";

const CLOSING_ID = "clean-yours";

const RELATED_TOOLS = [
  {
    href: "/join-audio-online-free-mp3/",
    title: "Join audio online free MP3",
    body: "Combine cleaned speech clips in sequence or mix voice over background music locally in your browser with no upload.",
  },
  {
    href: "/remove-echo-from-audio/",
    title: "Remove echo from audio",
    body: "Target short room reflections and hollow echo from bare walls, hard floors and glass tables.",
  },
  {
    href: "/",
    title: "AI Audio Enhancer",
    body: "Full speech cleanup for steady noise, muffled consonants and uneven loudness in a single pass.",
  },
] as const;

/** The tool-variant page: the same enhancer preset for steady noise, this page's copy, one closing action. */
export default function NoiseRemovalPage({ route, content: routeContent, config }: NativeRouteProps) {
  const page = routeContent ?? content;
  const sections = page.sections.filter((section) => section.id !== CLOSING_ID);
  const closing = page.sections.find((section) => section.id === CLOSING_ID);
  const t = uiStringsFor(config.language);
  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main" className="ae-page">
        <HeroTool id="tool" title={page.h1} lead={page.heroText}>
          <EnhanceTool t={t} />
        </HeroTool>
        <CopySections sections={sections} />
        <Section id="faq" title="Questions about the tool" lead="Short answers to the things people ask before they try it.">
          <Faq items={page.faq ?? []} />
        </Section>
        <Section
          id="related-tools"
          title="Combine or mix your cleaned audio"
          lead="Once steady background noise is lowered, stitch clips together or mix voice with music right in your browser."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {RELATED_TOOLS.map((tool) => {
              const href = resolveHref(tool.href, config.routes);
              return (
                <article key={tool.href} className="card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="m-0 text-lg font-semibold">
                      <a className="quiet" href={href}>{tool.title}</a>
                    </h3>
                    <p className="mt-2 mb-0 text-sm">{tool.body}</p>
                  </div>
                  <div>
                    <a className="quiet text-sm font-medium" href={href}>
                      Open {tool.title.toLowerCase()} &rarr;
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        </Section>
        {closing ? <ToolClosing id={closing.id} title={closing.title} line={closing.body} label={t.backToTop} /> : null}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
