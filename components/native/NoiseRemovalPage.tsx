import { HeroTool, Section, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { EnhanceTool } from "@/components/site/EnhanceTool";
import { CopySections, ToolClosing } from "./PageBits";
import { uiStringsFor } from "@/lib/ui-strings";
import content from "@/content/remove-background-noise-from-audio.json";
import type { NativeRouteProps } from "./registry";

const CLOSING_ID = "clean-yours";

const SECTIONS = content.sections.filter((section) => section.id !== CLOSING_ID);
const CLOSING = content.sections.find((section) => section.id === CLOSING_ID);

/** The tool-variant page: the same enhancer preset for steady noise, this page's copy, one closing action. */
export default function NoiseRemovalPage({ route, config }: NativeRouteProps) {
  const t = uiStringsFor(config.language);
  return (
    <>
      <a className="ss-skip" href="#main">{content.title}</a>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main" className="ae-page">
        <HeroTool id="tool" title={content.h1} lead={content.heroText}>
          <EnhanceTool t={t} />
        </HeroTool>
        <CopySections sections={SECTIONS} />
        <Section id="faq" title="Questions about the tool" lead="Short answers to the things people ask before they try it.">
          <Faq items={content.faq} />
        </Section>
        {CLOSING ? <ToolClosing id={CLOSING.id} title={CLOSING.title} line={CLOSING.body} label={t.backToTop} /> : null}
      </main>
      <SiteFooter config={config} />
    </>
  );
}
