import { Closing, HeroTool, Section, Faq } from "@/components/Layout";
import { SiteHeader, SiteFooter } from "@/components/site/SiteChrome";
import { JoinAudioTool } from "@/components/site/JoinAudioTool";
import { CopySections } from "./PageBits";
import { resolveHref, type PageContent } from "@/lib/content";
import content from "@/content/join-audio-online-free-mp3.json";
import type { NativeRouteProps } from "./registry";

const CARD_SECTION_IDS = ["join-vs-mix", "when-to-use", "privacy-and-workflow"];
const STEP_SECTION_IDS = new Set(["how-to", "worked-example"]);

const RELATED_TOOLS = [
  {
    href: "/",
    title: "AI Audio Enhancer",
    body: "Remove steady background noise, restore muffled consonants and level uneven speech volume in one browser pass before layering music.",
  },
  {
    href: "/remove-background-noise-from-audio/",
    title: "Remove background noise from audio",
    body: "Preset for steady fan hum, air conditioning and computer whine sitting under podcasts, interviews and voiceovers.",
  },
  {
    href: "/remove-echo-from-audio/",
    title: "Remove echo from audio",
    body: "Preset for short room reflections from bare walls, wooden floors and glass tables so voice tracks sound close and dry.",
  },
] as const;

/** Browser-based MP3/WAV joiner and mixer tool page with companion speech-cleanup links. */
export default function JoinAudioPage({ route, content: routeContent, config }: NativeRouteProps) {
  const page: PageContent = routeContent ?? content;
  const sections = page.sections.map((section) => {
    if (STEP_SECTION_IDS.has(section.id) && section.items?.length && !section.steps?.length) {
      return {
        ...section,
        items: undefined,
        steps: section.items.map((item) => ({ title: item.title, body: item.body })),
      };
    }
    return section;
  });
  const faqItems = page.faq ?? [];

  return (
    <>
      <a className="ss-skip" href="#main">Skip to content</a>
      <SiteHeader config={config} currentPath={route.path} />
      <main id="main" className="ae-page">
        <HeroTool id="tool" title={page.h1} lead={page.heroText}>
          <JoinAudioTool />
        </HeroTool>
        <CopySections sections={sections} cards={CARD_SECTION_IDS} />
        {faqItems.length ? (
          <Section
            id="faq"
            title="Questions about joining and mixing MP3 audio"
            lead="Short answers on file formats, privacy, quality and preparing speech tracks."
          >
            <Faq items={faqItems} />
          </Section>
        ) : null}
        <Section
          id="related-tools"
          title="Clean your voice tracks before mixing"
          lead="If a voice recording carries background hum, muffled consonants or bare-room echo, clean it locally on AI Audio Enhancer before layering music underneath."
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
        <Closing
          id="start"
          title="Join or mix your audio files now"
          line="Drop two or more MP3 or WAV tracks into the tool at the top of this page, preview the result locally and download your MP3."
          action={(
            <a className="ss-primary ae-button-link" href="#tool">
              Join or mix MP3 files
            </a>
          )}
        />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
