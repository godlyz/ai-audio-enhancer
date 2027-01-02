import { HeroTool, Section } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { EnhanceTool } from "@/components/site/EnhanceTool";
import { CopySections, ToolClosing } from "./PageBits";
import { resolveHref, type Route } from "@/lib/content";
import { uiStringsFor } from "@/lib/ui-strings";
import home from "@/content/home.json";
import siteConfig from "@/lib/site-config.json";
import type { NativeRouteProps } from "./registry";

const RELATED_TOOLS = [
  {
    href: "/join-audio-online-free-mp3/",
    title: "Join audio online free MP3",
    body: "Merge multiple MP3 or WAV clips in sequence or mix voice over background music locally in your browser.",
  },
  {
    href: "/remove-background-noise-from-audio/",
    title: "Remove background noise from audio",
    body: "Focused single-pass cleanup for steady fan hum, air conditioning and computer whine under recorded speech.",
  },
  {
    href: "/remove-echo-from-audio/",
    title: "Remove echo from audio",
    body: "Reduce short room echo and bare-wall reflections so voice recordings sound closer and drier.",
  },
] as const;

export default function HomePage(props?: Partial<NativeRouteProps>) {
  const page = props?.content ?? home;
  const language = props?.config?.language ?? siteConfig.language;
  const routes: Route[] = props?.config?.routes ?? [];
  const currentPath = props?.route?.path ?? "/";
  const t = uiStringsFor(language);
  const sections = page.sections.filter((section) => section.id !== "start");
  const closing = page.sections.find((section) => section.id === "start");

  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      {props?.config ? <SiteHeader config={props.config} currentPath={currentPath} /> : <SiteHeader />}
      <main id="main">
        <HeroTool id="tool" title={page.h1} lead={page.heroText}>
          <EnhanceTool t={t} />
        </HeroTool>
        <CopySections
          sections={sections}
          faq={page.faq}
          cards={["what-it-fixes", "made-for"]}
          duos={[["how-to", "listen-for"], ["on-your-device", "made-for"], ["free-and-paid", "record-cleaner"], ["about", "faq"]]}
        />
        <Section
          id="related-tools"
          title="More free browser audio tools"
          lead="Need to combine MP3 clips or focus on one specific speech cleanup job? Every tool on AI Audio Enhancer runs locally with no sign-up."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {RELATED_TOOLS.map((tool) => {
              const href = resolveHref(tool.href, routes);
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
      {props?.config ? <SiteFooter config={props.config} /> : <SiteFooter />}
    </>
  );
}
