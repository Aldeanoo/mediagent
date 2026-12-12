import Link from "next/link";
import { getDictionary, getLocalizedPath, type LegalDocId, type Locale } from "@/lib/i18n";
import { getLegalConfig } from "@/app/legal/config";
import { publicSchema } from "./public-metadata";
import { SiteFooter, SiteHeader } from "./site-chrome";

export function LegalPageView({
  docId,
  locale,
  suggestedLocale = null,
}: {
  docId: LegalDocId;
  locale: Locale;
  suggestedLocale?: Locale | null;
}) {
  const dict = getDictionary(locale);
  const config = getLegalConfig(locale);
  const page = dict.legal.documents(config.storageRegion)[docId];
  const route = { kind: "legal", docId } as const;
  const schema = publicSchema(route, locale, `${page.title} | ${dict.meta.siteName}`, page.intro);

  const privacyHref = getLocalizedPath({ kind: "legal", docId: "privacy" }, locale);
  const cookiesHref = getLocalizedPath({ kind: "legal", docId: "cookies" }, locale);

  return (
    <div className="lp-root">
      <SiteHeader locale={locale} route={route} suggestedLocale={suggestedLocale} />
      <main id="main-content" tabIndex={-1} className="lp-wrap lp-legal">
        <h1>{page.title}</h1>
        <p className="lp-legal-date">
          {dict.legal.lastUpdatedPrefix} · <time dateTime={config.updated}>{config.updatedLabel}</time>
        </p>
        <p className="lp-legal-lead">{page.intro}</p>
        {page.sections.map(([title, body]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p>{body}</p>
          </section>
        ))}
        <section>
          <h2>{dict.legal.controllerHeading}</h2>
          <dl>
            <dt>{dict.legal.controllerLabel}</dt>
            <dd>{config.controller}</dd>
            <dt>{dict.legal.addressLabel}</dt>
            <dd>{config.address}</dd>
            <dt>{dict.legal.emailLabel}</dt>
            <dd>
              {config.contact.href ? (
                <a href={config.contact.href}>{config.contact.label}</a>
              ) : (
                config.contact.label
              )}
            </dd>
          </dl>
          <p>
            {dict.legal.crossLinkPrefix}
            <Link href={privacyHref} prefetch={false}>
              {dict.legal.crossLinkPrivacy}
            </Link>
            {dict.legal.crossLinkAnd}
            <Link href={cookiesHref} prefetch={false}>
              {dict.legal.crossLinkCookies}
            </Link>
            {dict.legal.crossLinkSuffix}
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
