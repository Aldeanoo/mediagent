import { beforeEach, describe, expect, it, vi } from "vitest";
import { API_ROUTES } from "@mos/schemas";
import { ApiClientError, buildRoutePath, createApiClient } from "../lib/api.ts";
import { createInitialMockState, DEMO_IDS } from "../lib/mock-data.ts";
import { resetMockState } from "../lib/mock-store.ts";
import { formatAuthError } from "../lib/supabase/auth-errors.ts";

describe("API client (real mode)", () => {
  it("builds route paths from API_ROUTES with params and query", () => {
    expect(buildRoutePath("getBusiness", { businessId: DEMO_IDS.business })).toBe(
      `/v1/businesses/${DEMO_IDS.business}`
    );
    expect(buildRoutePath("listJobs", undefined, { businessId: DEMO_IDS.business })).toBe(
      `/v1/jobs?businessId=${DEMO_IDS.business}`
    );
    expect(buildRoutePath("listAssets", { businessId: DEMO_IDS.business })).toBe(
      `/v1/businesses/${DEMO_IDS.business}/assets`
    );
    expect(API_ROUTES.deliverableUrl.path).toBe("/v1/deliverables/:deliverableId/url");
  });

  it("sends Bearer token and validates Zod responses", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          location: "local",
          deviceId: DEMO_IDS.deviceStudio,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = createApiClient({
      baseUrl: "http://localhost:8787",
      mockMode: false,
      getAccessToken: () => "supa_jwt_123",
      fetchImpl: fetchMock,
    });

    const signed = await client.deliverableUrl(DEMO_IDS.dlvOven1Preview);
    expect(signed).toEqual({ location: "local", deviceId: DEMO_IDS.deviceStudio });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe(
      `http://localhost:8787/v1/deliverables/${DEMO_IDS.dlvOven1Preview}/url`
    );
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      "Bearer supa_jwt_123"
    );
  });

  it("saves the calendar via sync with its expected version", async () => {
    const calendar = createInitialMockState().calendars[0]!;
    const ref = { entity: "calendar", id: calendar.businessId };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ applied: [{ ...ref, version: 2 }], conflicts: [] }))
      .mockResolvedValueOnce(Response.json({ applied: [], conflicts: [{ ...ref, current: { version: 2 } }] }));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl });
    await expect(client.saveCalendar(calendar)).resolves.toEqual({ ...calendar, version: 2 });
    expect(fetchImpl).toHaveBeenNthCalledWith(1, expect.stringContaining("/v1/sync/push"),
      expect.objectContaining({ method: "POST", body: JSON.stringify({
        businessId: calendar.businessId, changes: [{ ...ref, expectedVersion: 1, data: calendar }],
      }) }));
    await expect(client.saveCalendar(calendar)).rejects.toMatchObject({ status: 409 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("shows why the API refused the calendar instead of a version conflict", async () => {
    const calendar = createInitialMockState().calendars[0]!;
    const reason = { code: "validation_error", message: "Elige una versión en uso de «Reel» antes de confirmar su fecha." };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
      applied: [], conflicts: [{ entity: "calendar", id: calendar.businessId, current: { version: 1 }, reason }],
    }));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl });
    const error = await client.saveCalendar(calendar).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 400, ...reason });
    expect(error).toHaveProperty("isVersionConflict", false);
  });

  it("surfaces HTTP 409 version_conflict as ApiClientError", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "version_conflict",
            message: "Expected version 2, current is 3",
          },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )
    );

    const client = createApiClient({
      baseUrl: "http://localhost:8787",
      mockMode: false,
      getAccessToken: () => null,
      fetchImpl: fetchMock,
    });

    await expect(
      client.updateBusiness(DEMO_IDS.business, { name: "Updated", expectedVersion: 2 })
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiClientError &&
        err.status === 409 &&
        err.isVersionConflict === true &&
        err.code === "version_conflict"
      );
    });
  });

  it("queues a real website build with an idempotency key and reads its status", async () => {
    const handle = { jobId: DEMO_IDS.jobRenderV2, status: "queued" };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(handle, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ ...handle, progress: 0 }));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl: fetchMock });

    await expect(client.buildWebsite(DEMO_IDS.business, { locale: "it" }, "website-build-1")).resolves.toEqual(handle);
    await expect(client.latestWebsiteBuild(DEMO_IDS.business)).resolves.toEqual({ ...handle, progress: 0 });
    expect(fetchMock).toHaveBeenNthCalledWith(1,
      expect.stringContaining(`/v1/businesses/${DEMO_IDS.business}/website/build`),
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ "Idempotency-Key": "website-build-1" }),
        body: JSON.stringify({ locale: "it" }),
      }),
    );
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("GET");
  });

  it("requests a ZIP link scoped to the business and the completed job", async () => {
    const zip = { location: "remote", url: "https://storage.example.test/site.zip", expiresAt: "2030-01-01T00:00:00Z" };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(zip));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl });
    await expect(client.websiteZipUrl(DEMO_IDS.business, DEMO_IDS.jobRenderV2)).resolves.toEqual(zip);
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/businesses/${DEMO_IDS.business}/website/builds/${DEMO_IDS.jobRenderV2}/zip-url`),
      expect.objectContaining({ method: "GET", cache: "no-store" }),
    );
  });

  it("reads compute availability for the active business", async () => {
    const capabilities = {
      local: { available: true },
      modal: { available: false, types: [], reason: "Sin proveedor activo." },
      colab: { available: false, types: [] },
    };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(capabilities));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl });
    await expect(client.computeCapabilities(DEMO_IDS.business)).resolves.toEqual(capabilities);
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/businesses/${DEMO_IDS.business}/compute/capabilities`),
      expect.objectContaining({ method: "GET", headers: expect.objectContaining({ Authorization: "Bearer test-token" }) }),
    );
  });

  it("validates the MediaAsset registered for the exact uploaded object", async () => {
    const asset = { ...createInitialMockState().assets[0]!, objectKey: "fixture/clip", location: "synced" };
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(asset))
      .mockResolvedValueOnce(Response.json({ ...asset, objectKey: "fixture/other" }));
    const client = createApiClient({ mockMode: false, getAccessToken: () => "test-token", fetchImpl });
    await expect(client.completeAssetUpload(asset.businessId, asset.objectKey)).resolves.toMatchObject({ id: asset.id });
    expect(fetchImpl).toHaveBeenCalledWith(
      expect.stringContaining(`/v1/businesses/${asset.businessId}/uploads/complete`),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ objectKey: asset.objectKey }) }),
    );
    await expect(client.completeAssetUpload(asset.businessId, asset.objectKey)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("never silently falls back to mock data when mockMode is false", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("Failed to fetch"));
    const client = createApiClient({
      baseUrl: "http://localhost:8787",
      mockMode: false,
      getAccessToken: () => null,
      fetchImpl: fetchMock,
    });

    await expect(client.listBusinesses()).rejects.toBeInstanceOf(ApiClientError);
  });

  it("calls real setRuleActive, markNotificationRead, listDevices, and revokeDevice routes", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: DEMO_IDS.ruleLearned1,
            text: "Subtítulos siempre abajo",
            scope: "video",
            source: { kind: "manual" },
            active: false,
            createdAt: "2026-12-10T18:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: DEMO_IDS.ntfRev2Ready,
            businessId: DEMO_IDS.business,
            title: "Preview lista",
            body: "Lista para usar",
            read: true,
            createdAt: "2026-12-10T18:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: DEMO_IDS.deviceStudio,
              name: "Estudio Local",
              businessIds: [DEMO_IDS.business],
              workerOnline: true,
            },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: DEMO_IDS.deviceStudio,
            name: "Estudio Local",
            businessIds: [DEMO_IDS.business],
            workerOnline: false,
            revokedAt: "2026-12-11T05:00:00.000Z",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const client = createApiClient({
      baseUrl: "http://localhost:8787",
      mockMode: false,
      getAccessToken: () => "supa_jwt_real",
      fetchImpl: fetchMock,
    });

    const rule = await client.setRuleActive(DEMO_IDS.business, DEMO_IDS.ruleLearned1, false);
    expect(rule.active).toBe(false);
    expect(fetchMock.mock.calls[0]![0]).toBe(
      `http://localhost:8787/v1/businesses/${DEMO_IDS.business}/rules/${DEMO_IDS.ruleLearned1}`
    );
    expect(fetchMock.mock.calls[0]![1]?.method).toBe("PATCH");

    const notif = await client.markNotificationRead(DEMO_IDS.ntfRev2Ready);
    expect(notif.read).toBe(true);
    expect(fetchMock.mock.calls[1]![0]).toBe(
      `http://localhost:8787/v1/notifications/${DEMO_IDS.ntfRev2Ready}/read`
    );
    expect(fetchMock.mock.calls[1]![1]?.method).toBe("PATCH");

    const devices = await client.listDevices(DEMO_IDS.business);
    expect(devices).toHaveLength(1);
    expect(devices[0]!.id).toBe(DEMO_IDS.deviceStudio);
    expect(fetchMock.mock.calls[2]![0]).toBe(
      `http://localhost:8787/v1/businesses/${DEMO_IDS.business}/devices`
    );

    const revoked = await client.revokeDevice(DEMO_IDS.deviceStudio);
    expect(revoked.revokedAt).toBeDefined();
    expect(fetchMock.mock.calls[3]![0]).toBe(
      `http://localhost:8787/v1/devices/${DEMO_IDS.deviceStudio}/revoke`
    );
    expect(fetchMock.mock.calls[3]![1]?.method).toBe("POST");
  });

  it("maps Supabase auth errors to Spanish", () => {
    expect(formatAuthError("Invalid login credentials")).toMatch(/incorrectos/i);
    expect(formatAuthError("Email not confirmed")).toMatch(/confirmado/i);
    expect(formatAuthError("User already registered")).toMatch(/ya existe/i);
  });
});

describe("API client (mock mode fixtures)", () => {
  beforeEach(() => {
    resetMockState();
  });

  it("returns valid Zod fixtures for Fuoco Lento and supports version mutations", async () => {
    const client = createApiClient({ mockMode: true });

    const businesses = await client.listBusinesses();
    expect(businesses).toHaveLength(1);
    expect(businesses[0]!.name).toBe("Pizzeria Fuoco Lento");
    expect(businesses[0]!.isExample).toBe(true);

    const assets = await client.listAssets(DEMO_IDS.business);
    expect(assets.some((a) => a.location === "local")).toBe(true);

    const v1Url = await client.deliverableUrl(DEMO_IDS.dlvOven1Preview);
    expect(v1Url.location).toBe("remote");

    const remoteUrl = await client.deliverableUrl(DEMO_IDS.dlvOven2Preview);
    expect(remoteUrl.location).toBe("remote");

    const localOnlyUrl = await client.deliverableUrl("dlv_01M9HVTW6QA3JR0DJY3WJ2ZZZZ");
    expect(localOnlyUrl.location).toBe("local");

    const fb = await client.sendFeedback(DEMO_IDS.contentOvenReel, {
      revisionId: DEMO_IDS.revOven2,
      feedback: "Acorta el gancho inicial a 2 segundos",
      learnRule: true,
    });
    expect(fb.rule?.source.kind).toBe("correction");
    expect(fb.job).toBeUndefined();

    const used = await client.useRevision(DEMO_IDS.contentOvenReel, DEMO_IDS.revOven2);
    expect(used.content.inUseRevisionId).toBe(DEMO_IDS.revOven2);
    expect(used.content.status).toBe("ready");
    expect(used.job).toBeUndefined();

    const link = await client.linkStart(DEMO_IDS.business);
    expect(link.code).toHaveLength(8);
  });

  it("creates a campaign in demo mode with the API input rules, scoped to the business", async () => {
    const client = createApiClient({ mockMode: true });
    const created = await client.createCampaign(DEMO_IDS.business, { title: "  Verano  ", objective: " Abrir la terraza " });
    expect(created).toMatchObject({ businessId: DEMO_IDS.business, title: "Verano", objective: "Abrir la terraza", status: "planning", contentIds: [] });
    expect((await client.listCampaigns(DEMO_IDS.business)).map(({ id }) => id)).toContain(created.id);
    await expect(client.createCampaign(DEMO_IDS.business, { title: "   ", objective: "x" })).rejects.toThrow();
    await expect(client.createCampaign(DEMO_IDS.business, { title: "x".repeat(121), objective: "x" })).rejects.toThrow();
    await expect(client.createCampaign("business_unknown", { title: "Verano", objective: "x" })).rejects.toMatchObject({ status: 404 });
  });
});

it("keeps web media requests unpaginated unless the caller asks for a limit", async () => {
  const asset = createInitialMockState().assets[0]!;
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(Response.json(Array.from({ length: 101 }, () => asset)));
  const client = createApiClient({ baseUrl: "https://api.example.test", mockMode: false, fetchImpl });
  expect(await client.listAssets(DEMO_IDS.business)).toHaveLength(101);
  expect(fetchImpl.mock.calls[0]![0]).toBe(`https://api.example.test/v1/businesses/${DEMO_IDS.business}/assets`);
});
