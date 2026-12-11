import { expect, test } from "../fixtures/a11y.ts";

const DEMO_VIEWS = [
  {
    name: "Landing",
    path: "/",
    readyHeading: /De tu cocina al reel final, sin perder tu oficio\./i,
  },
  {
    name: "Inicio de sesión",
    path: "/auth/login",
    readyHeading: /Entra a tu estudio/i,
  },
  {
    name: "Dashboard demo",
    path: "/app",
    readyHeading: "Pizzeria Fuoco Lento",
  },
  {
    name: "Estudio de contenido",
    path: "/app/studio",
    readyHeading: "Estudio de contenido",
  },
  {
    name: "Ficha de pieza",
    path: "/app/studio/cnt_01M9HVSFDJ713KNY193AW061VN",
    readyHeading: "Dal banco al forno",
  },
  {
    name: "Reglas del negocio",
    path: "/app/rules",
    readyHeading: "Reglas del negocio",
  },
  {
    name: "Analíticas e informes",
    path: "/app/analytics",
    readyHeading: "Analíticas e informes",
  },
  {
    name: "Estudio web",
    path: "/app/website",
    readyHeading: "Estudio web",
  },
] as const;

test.describe("Accessibility (axe-core WCAG 2.0/2.1/2.2 A/AA)", () => {
  for (const view of DEMO_VIEWS) {
    test(`${view.name} (${view.path}) has no axe-core WCAG A/AA violations`, async ({
      page,
      makeAxeBuilder,
    }) => {
      await page.goto(view.path);
      await expect(
        page.getByRole("heading", { level: 1, name: view.readyHeading }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(
        page.getByRole("link", { name: "Saltar al contenido principal" }),
      ).toHaveAttribute("href", "#main-content");

      const results = await makeAxeBuilder().analyze();
      const summary = results.violations.map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.map((node) => ({
          target: node.target,
          failureSummary: node.failureSummary,
        })),
      }));

      expect(summary, JSON.stringify(summary, null, 2)).toEqual([]);
    });
  }

  test("mobile navigation drawer opens as dialog and closes with Escape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app");
    await expect(
      page.getByRole("heading", { level: 1, name: "Pizzeria Fuoco Lento" }),
    ).toBeVisible();

    const trigger = page.getByRole("button", { name: "Alternar barra lateral" });
    await trigger.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Estudio de contenido" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
