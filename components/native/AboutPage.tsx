// About: what the tool does and how it works, then the two approved ways
// forward — the tool itself and the pricing page.
import { Closing } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";

import { chromeConfigFrom, ContentSection, CtaRow, PageHero } from "./inner";
import type { NativeRouteProps } from "./registry";

export default function AboutPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero kicker="About" title={content.h1} lead={content.heroText} />
        {content.sections.map((section, index) => (
          <ContentSection key={section.id} section={section} band={index % 2 === 1} />
        ))}
        <Closing id="try-it" title="Put a draft through it" action={<CtaRow ctas={content.ctas} />} />
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}
