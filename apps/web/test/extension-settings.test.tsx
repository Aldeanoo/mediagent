import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ANALYTICS_EXTENSION_ID, newId } from "@mos/schemas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExtensionSettings } from "../components/analytics/extension-settings.tsx";
import { getExtensionId } from "../lib/env.ts";

const { listDevices, extensionLinkStart, revokeDevice, extensionStatus } = vi.hoisted(() => ({
  listDevices: vi.fn(),
  extensionLinkStart: vi.fn(),
  revokeDevice: vi.fn(),
  extensionStatus: vi.fn(),
}));

vi.mock("@/lib/api", () => ({
  api: {
    listDevices,
    extensionLinkStart,
    revokeDevice,
    extensionStatus,
  },
}));

const businessId = newId("business");
const originalChrome = (window as { chrome?: unknown }).chrome;
const originalEnvExtensionId = process.env.NEXT_PUBLIC_EXTENSION_ID;

beforeEach(() => {
  vi.resetAllMocks();
  listDevices.mockResolvedValue([]);
  extensionStatus.mockResolvedValue({
    paired: false,
    connected: false,
    activeCount: 0,
    recentReadingsCount: 0,
    devices: [],
  });
  delete (window as { chrome?: unknown }).chrome;
  delete process.env.NEXT_PUBLIC_EXTENSION_ID;
});

afterEach(() => {
  if (originalChrome === undefined) {
    delete (window as { chrome?: unknown }).chrome;
  } else {
    (window as { chrome?: unknown }).chrome = originalChrome;
  }
  if (originalEnvExtensionId === undefined) {
    delete process.env.NEXT_PUBLIC_EXTENSION_ID;
  } else {
    process.env.NEXT_PUBLIC_EXTENSION_ID = originalEnvExtensionId;
  }
});

describe("ExtensionSettings web bridge", () => {
  it("uses ANALYTICS_EXTENSION_ID by default and allows NEXT_PUBLIC_EXTENSION_ID override", () => {
    expect(getExtensionId()).toBe(ANALYTICS_EXTENSION_ID);
    process.env.NEXT_PUBLIC_EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(getExtensionId()).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  });

  it("handles missing chrome.runtime safely and reports extension as not detected", async () => {
    render(<ExtensionSettings businessId={businessId} isMock={false} settings />);

    expect(await screen.findByText("Extensión no detectada en este navegador")).toBeVisible();
    expect(screen.getByText(ANALYTICS_EXTENSION_ID)).toBeVisible();
  });

  it("detects installed extension via mos.status and triggers mos.sync_now from Analytics", async () => {
    const user = userEvent.setup();
    const sendMessage = vi.fn((id: string, message: { type: string }, cb?: (res: unknown) => void) => {
      if (message.type === "mos.status") {
        cb?.({
          paired: true,
          lastRunAt: "2026-12-10T10:30:00.000Z",
          lastResults: [{ platform: "youtube", status: "ok", profiles: 1 }],
        });
        return;
      }
      if (message.type === "mos.sync_now") {
        cb?.({ started: true });
      }
    });
    (window as { chrome?: unknown }).chrome = { runtime: { sendMessage } };

    const onSyncStarted = vi.fn();
    render(
      <ExtensionSettings
        businessId={businessId}
        isMock={false}
        onSyncStarted={onSyncStarted}
      />,
    );

    expect(await screen.findByText(/Extensión detectada · Emparejada en este navegador/)).toBeVisible();
    expect(screen.getByText(/YouTube: Lectura completada/)).toBeVisible();
    expect(sendMessage).toHaveBeenCalledWith(
      ANALYTICS_EXTENSION_ID,
      { type: "mos.status" },
      expect.any(Function),
    );

    await user.click(screen.getByRole("button", { name: "Sincronizar ahora" }));

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(
        ANALYTICS_EXTENSION_ID,
        { type: "mos.sync_now", businessId },
        expect.any(Function),
      );
    });
    expect(await screen.findByText(/Lectura iniciada en la extensión/)).toBeVisible();
    expect(onSyncStarted).toHaveBeenCalledTimes(1);
  });

  it("surfaces actionable Spanish error when Sincronizar ahora is clicked without extension installed", async () => {
    const user = userEvent.setup();
    render(<ExtensionSettings businessId={businessId} isMock={false} />);

    expect(await screen.findByText("Extensión no detectada en este navegador")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Sincronizar ahora" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /No se detectó la extensión instalada en este navegador/,
    );
  });

  it("shows Conectada from server status even when chrome.runtime bridge does not respond", async () => {
    const now = new Date().toISOString();
    extensionStatus.mockResolvedValue({
      paired: true,
      connected: true,
      activeCount: 1,
      browser: "Chrome",
      browserVersion: "131",
      os: "Windows",
      extensionVersion: "1.0.0",
      pairedAt: now,
      lastSeenAt: now,
      lastReadAt: now,
      lastIngestAt: now,
      recentReadingsCount: 3,
      devices: [
        {
          deviceId: newId("device"),
          name: "Extensión de Marketing OS",
          businessId,
          online: true,
          browser: "Chrome",
          browserVersion: "131",
          os: "Windows",
          extensionVersion: "1.0.0",
          pairedAt: now,
          lastSeenAt: now,
          lastReadAt: now,
          lastIngestAt: now,
          lastIngestAccepted: 3,
        },
      ],
    });
    render(<ExtensionSettings businessId={businessId} isMock={false} settings />);

    expect(await screen.findByText("Conectada (servidor)")).toBeVisible();
    expect(screen.getByText("Chrome 131 · Windows")).toBeVisible();
    expect(screen.getByText("v1.0.0")).toBeVisible();
    expect(screen.getByText("Extensión no detectada en este navegador")).toBeVisible();
  });
});
