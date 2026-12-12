import { expect, test } from "../fixtures/a11y.ts";

const authPort = process.env.E2E_AUTH2_PORT || process.env.E2E_AUTH_PORT || String(Number(process.env.E2E_PORT || 3105) + 2);
const authOrigin = process.env.E2E_AUTH2_URL || `http://localhost:${authPort}`;
const supabaseOrigin = "https://auth-test.supabase.co";

function corsHeaders(origin: string) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "apikey, authorization, content-type, x-client-info, x-supabase-api-version",
    "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  };
}

function fakeSessionPayload(overrides?: { id?: string; email?: string; is_anonymous?: boolean }) {
  const userId = overrides?.id ?? "11111111-1111-4111-8111-111111111111";
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      aud: "authenticated",
      role: "authenticated",
      email: overrides?.email ?? "",
      is_anonymous: Boolean(overrides?.is_anonymous),
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const accessToken = `${header}.${payload}.e2e-signature`;
  return {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: now + 3600,
    refresh_token: "e2e-refresh-token",
    user: {
      id: userId,
      aud: "authenticated",
      role: "authenticated",
      email: overrides?.email ?? "",
      is_anonymous: Boolean(overrides?.is_anonymous),
      app_metadata: { provider: overrides?.is_anonymous ? "anonymous" : "email" },
      user_metadata: {},
      created_at: new Date().toISOString(),
    },
  };
}

test("orders zero-third-party methods before OAuth, shows upcoming safely when enabled, and passes axe at 1440 and 390", async ({
  page,
  makeAxeBuilder,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${authOrigin}/auth/login?next=%2Fapp%2Fstudio`);

  const passkeyBtn = page.getByRole("button", { name: /continuar con passkey/i });
  const emailInput = page.getByLabel("Correo electrónico");
  const guestBtn = page.getByRole("button", { name: /continuar como invitado/i });
  const oauthSection = page.getByTestId("auth-oauth-section");

  await expect(passkeyBtn).toBeVisible();
  await expect(emailInput).toBeVisible();
  await expect(guestBtn).toBeVisible();
  await expect(oauthSection).toBeVisible();

  const [passkeyBox, emailBox, guestBox, oauthBox] = await Promise.all([
    passkeyBtn.boundingBox(),
    emailInput.boundingBox(),
    guestBtn.boundingBox(),
    oauthSection.boundingBox(),
  ]);
  expect(passkeyBox!.y).toBeLessThan(emailBox!.y);
  expect(emailBox!.y).toBeLessThan(guestBox!.y);
  expect(guestBox!.y).toBeLessThan(oauthBox!.y);

  // If NEXT_PUBLIC_AUTH_SHOW_UPCOMING=1 is active, verify disabled upcoming providers and Apple last
  const moreSummary = page.locator(".auth-more summary");
  if (await moreSummary.count()) {
    await moreSummary.click();
    const upcomingButtons = page.locator(".auth-provider-upcoming");
    if ((await upcomingButtons.count()) > 0) {
      const count = await upcomingButtons.count();
      for (let i = 0; i < count; i++) {
        await expect(upcomingButtons.nth(i)).toBeDisabled();
      }
      const last = upcomingButtons.last();
      await expect(last).toContainText("Apple");
      await expect(last).toContainText("Próximamente");
      await expect(last).toContainText("Requiere cuenta Apple Developer");
    }
  }

  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  // Mobile 390px check on login + register with zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${authOrigin}/auth/login`);
  const loginOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(loginOverflow).toBe(false);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await page.goto(`${authOrigin}/auth/register`);
  await expect(page.getByRole("heading", { name: "Crea tu cuenta", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /continuar con passkey/i })).toHaveCount(0);
  const registerOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(registerOverflow).toBe(false);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
});

test("signs in as an anonymous guest and redirects to the requested path", async ({
  page,
  makeAxeBuilder,
}) => {
  const origin = new URL(authOrigin).origin;
  await page.route(`${supabaseOrigin}/auth/v1/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders(origin) });
      return;
    }
    if (req.url().includes("/auth/v1/signup") && req.method() === "POST") {
      await route.fulfill({
        status: 200,
        headers: corsHeaders(origin),
        json: fakeSessionPayload({ id: "22222222-2222-4222-8222-222222222222", is_anonymous: true }),
      });
      return;
    }
    await route.fulfill({ status: 200, headers: corsHeaders(origin), json: {} });
  });

  await page.goto(`${authOrigin}/auth/login?next=%2Fapp%2Fstudio`);
  await expect(page.getByText(/convertir tu cuenta después/i)).toBeVisible();

  const signupReq = page.waitForRequest(
    (req) => req.url().includes("/auth/v1/signup") && req.method() === "POST",
  );
  await page.getByRole("button", { name: /continuar como invitado/i }).click();
  await signupReq;

  await expect(page).toHaveURL(/\/app\/studio$/);
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);
});

test("sends and verifies a 6-digit email OTP code against simulated Supabase", async ({
  page,
  makeAxeBuilder,
}) => {
  const origin = new URL(authOrigin).origin;
  await page.route(`${supabaseOrigin}/auth/v1/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders(origin) });
      return;
    }
    if (req.url().includes("/auth/v1/otp") && req.method() === "POST") {
      await route.fulfill({ status: 200, headers: corsHeaders(origin), json: {} });
      return;
    }
    if (req.url().includes("/auth/v1/verify") && req.method() === "POST") {
      await route.fulfill({
        status: 200,
        headers: corsHeaders(origin),
        json: fakeSessionPayload({
          id: "33333333-3333-4333-8333-333333333333",
          email: "otp-demo@example.test",
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, headers: corsHeaders(origin), json: {} });
  });

  await page.goto(`${authOrigin}/auth/login?next=%2Fapp%2Fstudio`);
  await page.getByRole("button", { name: /código \(6 dígitos\)/i }).click();
  await page.getByLabel("Correo electrónico").fill("otp-demo@example.test");

  const otpReqPromise = page.waitForRequest(
    (req) => req.url().includes("/auth/v1/otp") && req.method() === "POST",
  );
  await page.getByRole("button", { name: "Enviar código de 6 dígitos" }).click();
  const otpReq = await otpReqPromise;
  expect(otpReq.postDataJSON()).toMatchObject({
    email: "otp-demo@example.test",
    create_user: false,
  });

  const otpInput = page.getByLabel("Código de 6 dígitos");
  await expect(otpInput).toBeVisible();
  expect((await makeAxeBuilder().analyze()).violations).toEqual([]);

  await otpInput.fill("654321");
  const verifyReqPromise = page.waitForRequest(
    (req) => req.url().includes("/auth/v1/verify") && req.method() === "POST",
  );
  await page.getByRole("button", { name: "Verificar código" }).click();
  const verifyReq = await verifyReqPromise;
  expect(verifyReq.postDataJSON()).toMatchObject({
    email: "otp-demo@example.test",
    token: "654321",
    type: "email",
  });

  await expect(page).toHaveURL(/\/app\/studio$/);
});

test("authenticates with a real WebAuthn passkey via Chromium virtual authenticator", async ({
  page,
}) => {
  const origin = new URL(authOrigin).origin;
  const rpId = new URL(authOrigin).hostname;
  const challengeB64Url = Buffer.from("e2e-passkey-challenge-bytes-123456").toString("base64url");

  let verifiedBody: Record<string, unknown> | null = null;
  await page.route(`${supabaseOrigin}/auth/v1/**`, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: corsHeaders(origin) });
      return;
    }
    if (req.url().includes("/passkeys/authentication/options") && req.method() === "POST") {
      await route.fulfill({
        status: 200,
        headers: corsHeaders(origin),
        json: {
          challenge_id: "chg_e2e_passkey_01",
          expires_at: Math.floor(Date.now() / 1000) + 300,
          options: {
            challenge: challengeB64Url,
            rpId,
            timeout: 60000,
            userVerification: "preferred",
            allowCredentials: [],
          },
        },
      });
      return;
    }
    if (req.url().includes("/passkeys/authentication/verify") && req.method() === "POST") {
      verifiedBody = req.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        headers: corsHeaders(origin),
        json: fakeSessionPayload({
          id: "44444444-4444-4444-8444-444444444444",
          email: "passkey-demo@example.test",
        }),
      });
      return;
    }
    await route.fulfill({ status: 200, headers: corsHeaders(origin), json: {} });
  });

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  try {
    await page.goto(`${authOrigin}/auth/login?next=%2Fapp%2Fstudio`);

    // Seed a discoverable passkey into the virtual authenticator for this RP ID
    const createdId = await page.evaluate(async (currentRpId) => {
      const challenge = new Uint8Array(32);
      crypto.getRandomValues(challenge);
      const userId = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { id: currentRpId, name: "Marketing OS" },
          user: { id: userId, name: "passkey-demo@example.test", displayName: "Demo" },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: {
            residentKey: "required",
            userVerification: "required",
          },
        },
      });
      return credential?.id ?? null;
    }, rpId);
    expect(createdId).toBeTruthy();

    await page.getByRole("button", { name: /continuar con passkey/i }).click();
    await expect(page).toHaveURL(/\/app\/studio$/);

    expect(verifiedBody).not.toBeNull();
    expect(verifiedBody!["challenge_id"]).toBe("chg_e2e_passkey_01");
    expect(verifiedBody!["credential"]).toMatchObject({
      type: "public-key",
    });
  } finally {
    await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
    await cdp.send("WebAuthn.disable");
  }
});
