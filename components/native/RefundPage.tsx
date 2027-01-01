// Request a refund: the three steps first, then how requests are handled,
// cancelling versus refunding, the FAQ, and the contact form as the action.
import { Closing, Faq, Section } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";

import { chromeConfigFrom, ContentSection, CtaRow, PageHero } from "./inner";
import type { NativeRouteProps } from "./registry";

export default function RefundPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero kicker="Refunds" title={content.h1} lead={content.heroText} />
        {content.sections.map((section, index) => (
          <ContentSection key={section.id} section={section} band={index % 2 === 1} />
        ))}
        {content.faq && content.faq.length > 0 ? (
          <Section id="refund-faq" title="Refund questions" band>
            <Faq items={content.faq.map((entry) => ({ question: entry.question, answer: entry.answer }))} />
          </Section>
        ) : null}
        <Closing id="write-to-us" title="Write through the contact form" action={<CtaRow ctas={content.ctas} />} />
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}
