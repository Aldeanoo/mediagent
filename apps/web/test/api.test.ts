import { beforeEach, describe, expect, it, vi } from "vitest";
import { API_ROUTES } from "@mos/schemas";
import { ApiClientError, buildRoutePath, createApiClient } from "../lib/api.ts";
import { DEMO_IDS } from "../lib/mock-data.ts";
import { resetMockState } from "../lib/mock-store.ts";

describe("API client (real mode)", () => {
  it("builds route paths from API_ROUTES with params and query", () => {
    expect(buildRoutePath("getBusiness", { businessId: DEMO_IDS.business })).toBe(
      `/v1/businesses/${DEMO_IDS.business}`
    );
    expect(buildRoutePath("listJobs", undefined, { businessId: DEMO_IDS.business })).toBe(
      `/v1/jobs?businessId=${DEMO_IDS.business}`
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
});

describe("API client (mock mode fixtures)", () => {
  beforeEach(() => {
    resetMockState();
  });

  it("returns valid Zod fixtures for Fuoco Lento and supports review mutations", async () => {
    const client = createApiClient({ mockMode: true });

    const businesses = await client.listBusinesses();
    expect(businesses).toHaveLength(1);
    expect(businesses[0]!.name).toBe("Pizzeria Fuoco Lento");
    expect(businesses[0]!.isExample).toBe(true);

    const assets = await client.listAssets(DEMO_IDS.business);
    expect(assets.some((a) => a.location === "local")).toBe(true);

    const localUrl = await client.deliverableUrl(DEMO_IDS.dlvOven1Preview);
    expect(localUrl.location).toBe("local");

    const remoteUrl = await client.deliverableUrl(DEMO_IDS.dlvOven2Preview);
    expect(remoteUrl.location).toBe("remote");

    const fb = await client.sendFeedback(DEMO_IDS.contentOvenReel, {
      revisionId: DEMO_IDS.revOven2,
      feedback: "Acorta el gancho inicial a 2 segundos",
      learnRule: true,
    });
    expect(fb.rule?.source.kind).toBe("correction");
    expect(fb.job?.status).toBe("queued");

    const approved = await client.approve(DEMO_IDS.contentOvenReel, DEMO_IDS.revOven2);
    expect(approved.approvedRevisionId).toBe(DEMO_IDS.revOven2);
    expect(approved.status).toBe("approved");

    const link = await client.linkStart(DEMO_IDS.business);
    expect(link.code).toHaveLength(8);
  });
});
