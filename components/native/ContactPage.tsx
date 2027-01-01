// Contact: the working message form first, beside the hero; then what to
// write about and what the site cannot help with; the tool link closes.
import { Closing } from "../../components/Layout";
import { SiteFooter, SiteFrame, SiteHeader } from "../site/SiteChrome";

import { ContactForm } from "./contact-form";
import { chromeConfigFrom, ContentSection, CtaRow, PageHero } from "./inner";
import type { NativeRouteProps } from "./registry";

export default function ContactPage({ route, content, config }: NativeRouteProps) {
  const chrome = chromeConfigFrom(config);
  return (
    <SiteFrame>
      <SiteHeader config={chrome} currentPath={route.path} />
      <main id="main">
        <PageHero
          kicker="Contact"
          title={content.h1}
          lead={content.heroText}
          aside={
            <div className="pg-card">
              <ContactForm path="/contact/" />
            </div>
          }
        />
        {content.sections.map((section, index) => (
          <ContentSection key={section.id} section={section} band={index % 2 === 1} />
        ))}
        <Closing id="back-to-tool" title="Done here? Head back to the tool" action={<CtaRow ctas={content.ctas} />} />
      </main>
      <SiteFooter config={chrome} />
    </SiteFrame>
  );
}
