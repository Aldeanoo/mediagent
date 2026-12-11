import { expect, test } from "../fixtures/a11y.ts";

const DEMO_VIEWS = [
  { name: "Landing", path: "/", readyHeading: /Tu material real de cocina o taller/i },
  { name: "Dashboard demo", path: "/app", readyHeading: "Pizzeria Fuoco Lento" },
  { name: "Content Studio", path: "/app/studio", readyHeading: "Content Studio" },
  { name: "Reglas del negocio", path: "/app/rules", readyHeading: "Reglas del negocio" },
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
});
