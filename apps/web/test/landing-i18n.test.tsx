import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ProductionJourney } from "@/components/landing/production-journey";
import { publicMetadata, publicSchema } from "@/components/landing/public-metadata";
import { SiteFooter, SiteHeader } from "@/components/landing/site-chrome";
import { getVertical, getVerticals } from "@/components/landing/verticals";
import {
  detectPreferredLocale,
  getAllPublicRoutes,
  getLocalizedPath,
  getRouteAlternates,
  localeFromPathname,
  resolveLegalDocIdBySlug,
  resolveVerticalIdBySlug,
} from "@/lib/i18n";

describe("i18n routing and Accept-Language detection", () => {
  it("parses Accept-Language headers with quality weights without forcing fallback", () => {
    expect(detectPreferredLocale("en-US,en;q=0.9,es;q=0.8")).toBe("en");
    expect(detectPreferredLocale("es-MX,es;q=0.9,en;q=0.8")).toBe("es");
    expect(detectPreferredLocale("es;q=0.4, en-GB;q=0.9")).toBe("en");
    expect(detectPreferredLocale("fr-FR,de;q=0.9")).toBeNull();
    expect(detectPreferredLocale("en;q=0,es;q=0.8")).toBe("es");
    expect(detectPreferredLocale("")).toBeNull();
    expect(detectPreferredLocale(null)).toBeNull();
  });

  it("maps every public route cleanly between ES and EN", () => {
    expect(getRouteAlternates({ kind: "landing" })).toEqual({ es: "/", en: "/en" });
    expect(getRouteAlternates({ kind: "docs" })).toEqual({ es: "/documentacion", en: "/en/docs" });
    expect(getRouteAlternates({ kind: "vertical", verticalId: "pizzerias" })).toEqual({
      es: "/para/pizzerias",
      en: "/en/for/pizzerias",
    });
    expect(getRouteAlternates({ kind: "vertical", verticalId: "talleres" })).toEqual({
      es: "/para/talleres",
      en: "/en/for/auto-shops",
    });
    expect(getRouteAlternates({ kind: "legal", docId: "privacy" })).toEqual({
      es: "/legal/privacidad",
      en: "/en/legal/privacy",
    });
    expect(resolveVerticalIdBySlug("auto-shops", "en")).toBe("talleres");
    expect(resolveLegalDocIdBySlug("legal-notice", "en")).toBe("legalNotice");
    expect(localeFromPathname("/en")).toBe("en");
    expect(localeFromPathname("/en/for/pizzerias")).toBe("en");
    expect(localeFromPathname("/para/pizzerias")).toBe("es");
    expect(getAllPublicRoutes()).toHaveLength(14);
  });

  it("keeps only pizzerias as a real example and marks all other 7 verticals as illustrative", () => {
    const esVerticals = getVerticals("es");
    const enVerticals = getVerticals("en");
    expect(esVerticals).toHaveLength(8);
    expect(enVerticals).toHaveLength(8);
    expect(esVerticals.filter((item) => item.isReal).map((item) => item.id)).toEqual(["pizzerias"]);
    expect(enVerticals.filter((item) => !item.isReal)).toHaveLength(7);
  });

  it("produces self-referencing canonical, hreflang alternates, and localized JSON-LD", () => {
    const route = { kind: "vertical", verticalId: "talleres" } as const;
    const enMeta = publicMetadata(route, "en", "Reels for auto shops | Marketing OS", "Intro copy");
    expect(enMeta.alternates?.canonical).toBe("/en/for/auto-shops");
    expect(enMeta.alternates?.languages).toEqual({
      es: "/para/talleres",
      en: "/en/for/auto-shops",
      "x-default": "/para/talleres",
    });

    const schemaEs = publicSchema(route, "es", "Reels para talleres mecánicos", "Intro ES");
    const schemaEn = publicSchema(route, "en", "Reels for auto shops", "Intro EN");
    expect(schemaEs.inLanguage).toBe("es");
    expect(schemaEn.inLanguage).toBe("en");
    expect(schemaEn.url).toBe(getLocalizedPath(route, "en"));
  });
});

describe("ProductionJourney workflow section", () => {
  it("replaces Panel/Estudio/Reglas/Chat with the 4-step workflow in Spanish and supports keyboard + button controls", async () => {
    const user = userEvent.setup();
    render(<ProductionJourney locale="es" />);

    expect(screen.queryByRole("radio", { name: "Panel" })).toBeNull();
    expect(screen.queryByRole("tab", { name: /Chat/i })).toBeNull();

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    expect(tabs[0]).toHaveTextContent(/Importar material/i);
    expect(within(screen.getByRole("tabpanel")).getByText(/12 tomas reales/i)).toBeVisible();

    tabs[0]!.focus();
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    const panel2 = screen.getByRole("tabpanel");
    expect(within(panel2).getByText(/QA 20\/21/i)).toBeVisible();

    await user.click(within(panel2).getByRole("button", { name: "Siguiente paso" }));
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tabpanel")).getByText(/Empieza con la pizza entrando al horno/i)).toBeVisible();

    tabs[2]!.focus();
    await user.keyboard("{End}");
    expect(tabs[3]).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tabpanel")).getByText(/Analíticas etiquetadas como ejemplo/i)).toBeVisible();
  });

  it("renders natural English copy and adapts to non-real verticals with Illustrative example labels", async () => {
    const user = userEvent.setup();
    const autoShop = getVertical("talleres", "en");
    render(<ProductionJourney locale="en" vertical={autoShop} />);

    const panel1 = screen.getByRole("tabpanel");
    expect(within(panel1).getByText("Illustrative example")).toBeVisible();
    expect(within(panel1).getByText("Bay inspection")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /Correction → rule/i }));
    const panel3 = screen.getByRole("tabpanel");
    expect(within(panel3).getByText(/Swap the opening shot/i)).toBeVisible();
    expect(within(panel3).getAllByText(/Drop any clip showing a readable license plate/i)[0]).toBeVisible();
  });
});

describe("Public chrome language switchers and suggestion banner", () => {
  it("preserves the current route in navbar, footer, and Accept-Language suggestion banner", () => {
    const autoShop = getVertical("talleres", "es");
    const route = { kind: "vertical", verticalId: "talleres" } as const;
    render(
      <>
        <SiteHeader locale="es" route={route} vertical={autoShop} suggestedLocale="en" />
        <SiteFooter locale="es" route={route} vertical={autoShop} />
      </>,
    );

    const banner = screen.getByRole("complementary", { name: "Language suggestion" });
    expect(banner).toHaveAttribute("lang", "en");
    expect(screen.getByRole("link", { name: "Switch to English" })).toHaveAttribute(
      "href",
      "/en/for/auto-shops",
    );

    const headerEnLink = screen.getByRole("link", { name: "EN" });
    expect(headerEnLink).toHaveAttribute("href", "/en/for/auto-shops");
    expect(screen.getByRole("link", { name: "ES" })).toHaveAttribute("aria-current", "page");

    const footerEnLink = screen.getByRole("link", { name: "English" });
    expect(footerEnLink).toHaveAttribute("href", "/en/for/auto-shops");
    expect(
      screen.getByText("Proyecto patrocinado por Deska y realizado para el Deskathon 2026 en Guadalajara."),
    ).toBeVisible();
  });
});
