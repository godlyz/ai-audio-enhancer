import type { NativeRouteProps } from "./registry";
import { LegalShell } from "./LegalPage";
import { CopySectionView, type CopySection } from "./PageBits";

export default function PrivacyPage({ route, content, config }: NativeRouteProps) {
  const sections = (content.sections ?? []) as unknown as CopySection[];
  return (
    <LegalShell route={route} content={content} config={config}
      sections={sections.map((section) => (
        <CopySectionView key={section.id} id={section.id} section={section} faq={content.faq} />
      ))}
    />
  );
}
