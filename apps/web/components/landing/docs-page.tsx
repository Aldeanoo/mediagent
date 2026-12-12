import Link from "next/link";
import { getDictionary, getLocalizedPath, type Locale } from "@/lib/i18n";
import { publicSchema } from "./public-metadata";
import { repository, SiteFooter, SiteHeader } from "./site-chrome";

export function DocsPageView({
  locale,
  suggestedLocale = null,
}: {
  locale: Locale;
  suggestedLocale?: Locale | null;
}) {
  const dict = getDictionary(locale);
  const copy = dict.docs;
  const route = { kind: "docs" } as const;
  const pizzeriaHref = getLocalizedPath({ kind: "vertical", verticalId: "pizzerias" }, locale);
  const schema = publicSchema(route, locale, dict.meta.docsTitle, dict.meta.docsDescription);

  return (
    <div className="lp-root">
      <SiteHeader locale={locale} route={route} suggestedLocale={suggestedLocale} />
      <main id="main-content" className="lp-wrap lp-legal" tabIndex={-1}>
        <h1>{copy.title}</h1>
        <p className="lp-legal-lead">{copy.lead}</p>
        <section>
          <h2>{copy.sections.prepare.title}</h2>
          <p>{copy.sections.prepare.body}</p>
        </section>
        <section>
          <h2>{copy.sections.review.title}</h2>
          <p>{copy.sections.review.body}</p>
        </section>
        <section>
          <h2>{copy.sections.approve.title}</h2>
          <p>
            {copy.sections.approve.bodyBeforeLink}
            <Link href={pizzeriaHref} prefetch={false}>
              {copy.sections.approve.linkText}
            </Link>
            {copy.sections.approve.bodyAfterLink}
          </p>
        </section>
        <section>
          <h2>{copy.sections.repo.title}</h2>
          <p>
            {copy.sections.repo.bodyBeforeLink}
            <a href={repository}>{copy.sections.repo.linkText}</a>
            {copy.sections.repo.bodyAfterLink}
          </p>
        </section>
      </main>
      <SiteFooter locale={locale} route={route} />
      <script src="/landing/footage.js" defer />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}
