import { describe, expect, it } from "vitest";
import {
  buildGoogleFontsUrl,
  contrastRatio,
  deriveBrandTheme,
  detectArchetype,
  renderThemeCss,
} from "../src/theme.ts";

describe("theme derivation", () => {
  it("classifies Fuoco Lento colors accurately and guarantees WCAG contrast", () => {
    const theme = deriveBrandTheme(
      {
        tone: "Cercano, artesano y con humor; el pizzaiolo habla como en su cocina",
        colors: ["#B3261E", "#F4E9D8", "#2E2A24"],
        fonts: { heading: "Fraunces", body: "Nunito", subtitles: "Nunito" },
      },
      {
        sector: "Pizzería napolitana con horno de leña",
        offering: "Pizza napolitana de masa madre",
      },
    );

    expect(theme.archetype).toBe("artisan");
    expect(theme.colors.primary).toBe("#B3261E");
    expect(theme.colors.canvas).toBe("#F4E9D8");
    expect(theme.colors.darkBg).toBe("#2E2A24");
    expect(theme.fonts.heading).toBe("Fraunces");
    expect(theme.fonts.body).toBe("Nunito");
    expect(theme.fonts.googleFontsUrl).toContain("family=Fraunces");
    expect(theme.fonts.googleFontsUrl).toContain("family=Nunito");

    expect(contrastRatio(theme.colors.ink, theme.colors.canvas)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(theme.colors.muted, theme.colors.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme.colors.onPrimary, theme.colors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme.colors.onDark, theme.colors.darkBg)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(theme.colors.primaryText, theme.colors.canvas)).toBeGreaterThanOrEqual(4.5);
  });

  it("handles bright low-contrast brand colors without breaking accessibility", () => {
    const theme = deriveBrandTheme(
      { tone: "Moderno y minimalista", colors: ["#FACC15", "#FFFFFF"], fonts: {} },
      { sector: "Estudio de arquitectura" },
    );

    expect(theme.archetype).toBe("modern");
    expect(theme.fonts.heading).toBe("Syne");
    expect(theme.fonts.body).toBe("DM Sans");
    expect(contrastRatio(theme.colors.primaryText, theme.colors.canvas)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(theme.colors.onPrimary, theme.colors.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it("selects bold archetype for street/fitness brands and deduplicates identical fonts", () => {
    expect(detectArchetype({ tone: "Urbano y vibrante" }, { sector: "Street burger" })).toBe("bold");
    const url = buildGoogleFontsUrl("Work Sans", "Work Sans");
    expect(url).toBe("https://fonts.googleapis.com/css2?family=Work+Sans:wght@400;500;600;700&display=swap");
  });

  it("renders valid CSS custom properties", () => {
    const theme = deriveBrandTheme({ colors: [], fonts: {} }, {});
    const css = renderThemeCss(theme);
    expect(css).toContain(":root {");
    expect(css).toContain("--color-primary:");
    expect(css).toContain("--font-heading:");
  });
});
