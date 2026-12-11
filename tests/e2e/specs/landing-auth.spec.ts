import { expect, test } from "../fixtures/a11y.ts";

const authURL = `http://127.0.0.1:${process.env.E2E_AUTH_PORT || 3106}`;

test("the business selector changes the reel and editorial workflow", async ({ page, makeAxeBuilder }) => {
  await page.goto(authURL);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
  const nav = page.getByRole("navigation", { name: "Navegación principal" });
  await nav.getByText("¿Cuál es tu negocio?").click();
  await nav.getByRole("link", { name: "Taller mecánico" }).click();
  await expect(page).toHaveURL(/\/para\/talleres$/);
  await expect(page.getByRole("heading", { name: /Enseña la reparación/ })).toBeVisible();
  await expect(page.getByText("Ejemplo ilustrativo").first()).toBeVisible();
  const gallery = page.getByRole("group", { name: "Pasos en el estudio" });
  await gallery.locator('label[for="lp-view-rules"]').click();
  await expect(gallery.getByText(/Descarta tomas donde se lean matrículas/).first()).toBeVisible();
  await gallery.locator('label[for="lp-view-chat"]').click();
  await expect(gallery.getByRole("blockquote")).toHaveText(/cambia el primer plano/i);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await nav.getByText("Taller mecánico", { exact: true }).first().click();
  await nav.getByRole("link", { name: "Pizzería" }).click();
  await expect(page).toHaveURL(/\/para\/pizzerias$/);
  await expect(page.getByRole("link", { name: "Reproducir reel de ejemplo" })).toBeVisible();
  await expect(page.getByText("Ejemplo ilustrativo")).toHaveCount(0);
});

test("footer leads to each legal page and the public sitemap lists the verticals", async ({ page, request, makeAxeBuilder }) => {
  await page.goto(authURL);
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByText(/Proyecto patrocinado por Deska/)).toBeVisible();
  await expect(footer.getByRole("navigation", { name: "Para negocios" }).getByRole("link")).toHaveCount(8);
  for (const [label, heading] of [
    ["Términos de uso", "Términos de uso"],
    ["Privacidad", "Política de privacidad"],
    ["Cookies", "Política de cookies"],
    ["Aviso legal", "Aviso legal"],
  ]) {
    await footer.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expect(page.getByText(/Última actualización/)).toBeVisible();
    expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
  }
  const sitemap = await request.get(`${authURL}/sitemap.xml`);
  expect(await sitemap.text()).toContain(`<loc>${authURL}/para/talleres</loc>`);
  const vertical = await request.get(`${authURL}/para/talleres`);
  expect(await vertical.text()).toContain(`content="${authURL}/para/talleres/opengraph-image"`);
  const image = await request.get(`${authURL}/para/talleres/opengraph-image`);
  expect(image.headers()["content-type"]).toBe("image/png");
});

test("only configured OAuth providers render and Supabase receives a PKCE authorization request", async ({ page, makeAxeBuilder }) => {
  await page.goto("/auth/login");
  await expect(page.getByRole("button", { name: /^Continuar con/ })).toHaveCount(0);
  await page.goto(`${authURL}/auth/login?next=%2Fapp%2Fstudio`);

  for (const provider of ["Google", "Discord", "GitHub", "Apple"]) {
    await expect(page.getByRole("button", { name: `Continuar con ${provider}` })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Continuar con Spotify" })).toBeHidden();
  await page.getByText("Más opciones").click();
  await expect(page.getByRole("button", { name: "Continuar con Spotify" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuar con Zoom" })).toHaveCount(0);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await page.route("https://auth-test.supabase.co/auth/v1/authorize?**", (route) =>
    route.fulfill({ contentType: "text/plain", body: "OAuth test fixture" }),
  );
  const request = page.waitForRequest("https://auth-test.supabase.co/auth/v1/authorize?**");
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  const authorization = new URL((await request).url());
  expect(authorization.searchParams.get("provider")).toBe("google");
  expect(authorization.searchParams.get("code_challenge_method")).toBe("s256");
  const callback = new URL(authorization.searchParams.get("redirect_to")!);
  expect(callback.pathname).toBe("/auth/callback");
  expect(callback.searchParams.get("next")).toBe("/app/studio");

  await page.goto(`${authURL}/auth/callback?error=access_denied&next=%2F%2Fexample.invalid`);
  await expect(page).toHaveURL(/\/auth\/login\?error=cancelled&next=%2Fonboarding$/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Cancelaste el acceso");

  await page.goto(`${authURL}/auth/register`);
  await expect(page.getByRole("heading", { name: "Crea tu cuenta", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Usar un enlace mágico" }).click();
  await expect(page.getByRole("button", { name: "Enviar enlace mágico" })).toBeVisible();
  await expect(page.getByLabel("Contraseña", { exact: true })).toHaveCount(0);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
});
