// The four plain policy documents share this reading page: hero, the
// approved sections in order, an optional FAQ, and an optional closing band
// when the document carries a CTA. Each route keeps its own content.
import { Closing, Faq, Section } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";

import { chromeConfigFrom, ContentSection, CtaRow, PageHero } from "./inner";
import type { NativeRouteProps } from "./registry";

const KICKERS: Record<string, string> = {
  "/privacy/": "Privacy policy",
  "/terms/": "Terms of use",
  "/refunds/": "Refunds and cancellation",
  "/cookies/": "Cookie policy",
};

export default function DocPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  const kicker = KICKERS[route.path] ?? "AI Detector Humanizer";
  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero kicker={kicker} title={content.h1} lead={content.heroText} />
        {content.sections.map((section, index) => (
          <ContentSection key={section.id} section={section} band={index % 2 === 1} />
        ))}
        {content.faq && content.faq.length > 0 ? (
          <Section id="page-faq" title="Questions this page answers" band>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        {content.ctas.length > 0 ? (
          <Closing id="next-step" title="Back to the tool" action={<CtaRow ctas={content.ctas} />} />
        ) : null}
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}
