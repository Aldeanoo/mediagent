import { ArrowUpRight, ChevronDown, Globe2, X } from "lucide-react";
import Link from "next/link";
import {
  getDictionary,
  getLocalizedPath,
  getRouteAlternates,
  getSectionAnchor,
  legalDocIds,
  type Locale,
  type PublicRoute,
} from "@/lib/i18n";
import { getVerticals, type LocalizedVertical } from "./verticals";

export const repository = "https://github.com/Aldeanoo/Deskathon-Marketing";

export function Brand({ locale = "es" }: { locale?: Locale }) {
  const href = getLocalizedPath({ kind: "landing" }, locale);
  return (
    <Link className="lp-brand" href={href} prefetch={false} translate="no">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="currentColor" />
        <path
          d="M8 21.5V10.5l8 6.5 8-6.5v11M12 21.5V18m8 3.5V18"
          fill="none"
          stroke="#fff9f0"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Marketing OS</span>
    </Link>
  );
}

function LanguageSwitcher({
  locale,
  route,
  variant,
}: {
  locale: Locale;
  route: PublicRoute;
  variant: "header" | "footer";
}) {
  const dict = getDictionary(locale);
  const alternates = getRouteAlternates(route);

  if (variant === "header") {
    return (
      <div className="lp-lang-switch" role="group" aria-label={dict.chrome.langSwitchAriaLabel}>
        <a
          href={alternates.es}
          hrefLang="es"
          lang="es"
          aria-current={locale === "es" ? "page" : undefined}
          data-locale-switch="es"
        >
          {dict.chrome.langShort.es}
        </a>
        <a
          href={alternates.en}
          hrefLang="en"
          lang="en"
          aria-current={locale === "en" ? "page" : undefined}
          data-locale-switch="en"
        >
          {dict.chrome.langShort.en}
        </a>
      </div>
    );
  }

  return (
    <div className="lp-footer-lang" role="group" aria-label={dict.chrome.langSwitchAriaLabel}>
      <Globe2 size={16} aria-hidden="true" />
      <a
        href={alternates.es}
        hrefLang="es"
        lang="es"
        aria-current={locale === "es" ? "page" : undefined}
        data-locale-switch="es"
      >
        {dict.chrome.langNames.es}
      </a>
      <span className="lp-footer-lang-sep" aria-hidden="true">/</span>
      <a
        href={alternates.en}
        hrefLang="en"
        lang="en"
        aria-current={locale === "en" ? "page" : undefined}
        data-locale-switch="en"
      >
        {dict.chrome.langNames.en}
      </a>
    </div>
  );
}

export function LocaleSuggestionBanner({
  currentLocale,
  suggestedLocale,
  route,
}: {
  currentLocale: Locale;
  suggestedLocale: Locale | null;
  route: PublicRoute;
}) {
  if (!suggestedLocale || suggestedLocale === currentLocale) {
    return null;
  }

  const targetDict = getDictionary(suggestedLocale);
  const targetHref = getLocalizedPath(route, suggestedLocale);

  return (
    <aside
      className="lp-lang-banner"
      aria-label={targetDict.chrome.langBanner.regionAriaLabel}
      lang={suggestedLocale}
      data-locale-banner=""
    >
      <div className="lp-wrap lp-lang-banner-inner">
        <p>{targetDict.chrome.langBanner.prompt}</p>
        <div className="lp-lang-banner-actions">
          <a
            className="lp-lang-banner-link"
            href={targetHref}
            hrefLang={suggestedLocale}
            data-locale-switch={suggestedLocale}
          >
            {targetDict.chrome.langBanner.cta}
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="lp-lang-banner-dismiss"
            aria-label={targetDict.chrome.langBanner.dismissAriaLabel}
            data-dismiss-locale-banner={currentLocale}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </aside>
  );
}

export function SiteHeader({
  locale = "es",
  route = { kind: "landing" },
  vertical,
  suggestedLocale = null,
}: {
  locale?: Locale;
  route?: PublicRoute;
  vertical?: LocalizedVertical;
  suggestedLocale?: Locale | null;
}) {
  const dict = getDictionary(locale);
  const verticals = getVerticals(locale);
  const homePath = getLocalizedPath({ kind: "landing" }, locale);
  const anchorBase = route.kind === "landing" || route.kind === "vertical" ? "" : homePath;
  const workflowAnchor = getSectionAnchor("workflow", locale);
  const exampleAnchor = getSectionAnchor("example", locale);

  return (
    <>
      <a className="lp-skip" href="#main-content">
        {dict.chrome.skipLink}
      </a>
      <LocaleSuggestionBanner
        currentLocale={locale}
        suggestedLocale={suggestedLocale}
        route={route}
      />
      <header className="lp-header lp-wrap">
        <Brand locale={locale} />
        <nav className="lp-nav" aria-label={dict.chrome.navAriaLabel}>
          <a className="lp-nav-flow" href={`${anchorBase}#${workflowAnchor}`}>
            {dict.chrome.navHowItWorks}
          </a>
          <details className="lp-business-menu">
            <summary>
              {vertical?.name ?? dict.chrome.navBusinessPrompt}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <ul>
              {verticals.map((item) => {
                const href = getLocalizedPath({ kind: "vertical", verticalId: item.id }, locale);
                return (
                  <li key={item.id}>
                    <a
                      href={href}
                      aria-current={vertical?.id === item.id ? "page" : undefined}
                    >
                      {item.name}
                    </a>
                  </li>
                );
              })}
            </ul>
          </details>
          <a className="lp-nav-example" href={`${anchorBase}#${exampleAnchor}`}>
            {dict.chrome.navExample}
          </a>
        </nav>
        <div className="lp-header-controls">
          <LanguageSwitcher locale={locale} route={route} variant="header" />
          <a className="lp-button lp-button-dark lp-header-action" href="/auth/login">
            {dict.chrome.loginCta} <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>
      </header>
    </>
  );
}

export function SiteFooter({
  locale = "es",
  route = { kind: "landing" },
  vertical,
}: {
  locale?: Locale;
  route?: PublicRoute;
  vertical?: LocalizedVertical;
}) {
  const dict = getDictionary(locale);
  const verticals = getVerticals(locale);
  const homePath = getLocalizedPath({ kind: "landing" }, locale);
  const docsPath = getLocalizedPath({ kind: "docs" }, locale);
  const workflowAnchor = getSectionAnchor("workflow", locale);
  const exampleAnchor = getSectionAnchor("example", locale);
  const legalDocs = dict.legal.documents(dict.legal.fallbackRegion);

  const columns = [
    {
      title: dict.chrome.footerColumns.product,
      links: [
        [`${homePath}#${workflowAnchor}`, dict.chrome.footerLinks.howItWorks],
        [`${homePath}#${exampleAnchor}`, dict.chrome.footerLinks.exampleFuoco],
        ["/auth/register", dict.chrome.footerLinks.createAccount],
        ["/auth/login", dict.chrome.footerLinks.signIn],
      ] as const,
    },
    {
      title: dict.chrome.footerColumns.forBusinesses,
      links: verticals.map(
        (item) =>
          [getLocalizedPath({ kind: "vertical", verticalId: item.id }, locale), item.plural] as const,
      ),
    },
    {
      title: dict.chrome.footerColumns.resources,
      links: [
        [docsPath, dict.chrome.footerLinks.docs],
        [repository, dict.chrome.footerLinks.github],
      ] as const,
    },
    {
      title: dict.chrome.footerColumns.legal,
      links: legalDocIds.map(
        (docId) =>
          [getLocalizedPath({ kind: "legal", docId }, locale), legalDocs[docId].navLabel] as const,
      ),
    },
  ];

  const currentPath = getLocalizedPath(route, locale);

  return (
    <footer className="lp-site-footer">
      <div className="lp-wrap">
        <div className="lp-footer-grid">
          <div className="lp-footer-identity">
            <Brand locale={locale} />
            <p>{dict.chrome.footerTagline}</p>
            <LanguageSwitcher locale={locale} route={route} variant="footer" />
          </div>
          {columns.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>
                {links.map(([href, label]) => (
                  <li key={href}>
                    <a
                      href={href}
                      aria-current={
                        (vertical && href === getLocalizedPath({ kind: "vertical", verticalId: vertical.id }, locale)) ||
                        href === currentPath
                          ? "page"
                          : undefined
                      }
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="lp-footer-credit">{dict.chrome.footerCredit}</p>
      </div>
    </footer>
  );
}
