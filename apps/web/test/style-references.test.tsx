import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "@mos/schemas";
import { NewReferenceDialog } from "../components/studio/new-reference-dialog.tsx";
import { PieceStylePanel } from "../components/studio/piece-style-panel.tsx";
import { ReferenceDetailView } from "../components/studio/reference-detail.tsx";
import { ReferenceTimeline } from "../components/studio/reference-timeline.tsx";
import { StyleProfileForm } from "../components/studio/style-profile-form.tsx";
import { createInitialMockState, DEMO_IDS } from "../lib/mock-data.ts";
import {
  agentVisualInstruction,
  validateStyleVideoFile,
} from "../lib/style-reference-helpers.ts";

const { mockApi, mockPush } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockApi: {
    isMock: true,
    createStyleReferenceLink: vi.fn(),
    requestStyleReferenceUpload: vi.fn(),
    completeStyleReferenceUpload: vi.fn(),
    getStyleReference: vi.fn(),
    styleReferenceMedia: vi.fn(),
    listBusinessStyles: vi.fn(),
    listStyleReferences: vi.fn(),
    attachStyleToContent: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

vi.mock("@/lib/api", () => ({
  api: mockApi,
  ApiClientError: class extends Error {},
}));

const fixtures = createInitialMockState();
const businessId = DEMO_IDS.business;
const readyRef = fixtures.styleReferences.find((r) => r.id === DEMO_IDS.refReadyAsmr)!;
const savedStyle = fixtures.businesses[0]!.preferences.styles![0]!;
const ovenContent = fixtures.contents.find((c) => c.id === DEMO_IDS.contentOvenReel)!;
const ovenRev2 = fixtures.revisions.find((r) => r.id === DEMO_IDS.revOven2)!;

beforeEach(() => {
  vi.resetAllMocks();
  mockApi.isMock = true;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("style-reference helpers", () => {
  it("flags files larger than 50 MB and recommends add_style_reference", () => {
    const huge = new File([new Uint8Array(10)], "clip-largo.mp4", { type: "video/mp4" });
    Object.defineProperty(huge, "size", { value: MAX_UPLOAD_BYTES + 1024 });
    const result = validateStyleVideoFile(huge);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.oversized).toBe(true);
      expect(result.error).toMatch(/50\s*MB/i);
      expect(result.error).toMatch(/add_style_reference/);
    }
  });

  it("builds a copyable MCP visual analysis instruction with reference id and version", () => {
    const prompt = agentVisualInstruction({ id: readyRef.id, version: 3 });
    expect(prompt).toContain(readyRef.id);
    expect(prompt).toContain("get_style_reference");
    expect(prompt).toContain("record_style_analysis");
    expect(prompt).toContain("expectedVersion 3");
  });
});

describe("NewReferenceDialog", () => {
  it("validates URL and brief, detects platform, and submits a link reference", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const onOpenChange = vi.fn();
    mockApi.createStyleReferenceLink.mockResolvedValue({
      reference: readyRef,
      job: { jobId: DEMO_IDS.jobAnalyzeRef, status: "processing" },
    });

    render(
      <NewReferenceDialog
        businessId={businessId}
        open
        onOpenChange={onOpenChange}
        onCreated={onCreated}
      />
    );

    // Empty submit shows brief validation error
    await user.click(screen.getByRole("button", { name: "Analizar referencia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/describe brevemente/i);

    // Invalid URL with valid brief shows link validation error
    await user.type(screen.getByLabelText("Indicaciones del estilo"), "Quiero cortes rápidos al ritmo.");
    await user.type(screen.getByLabelText("Enlace del vídeo público"), "https://example.com/not-supported");
    expect(screen.getByText(/Enlace no reconocido/i)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Analizar referencia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/TikTok, Instagram, YouTube/i);

    // Valid TikTok link detects platform badge and submits cleanly
    const urlInput = screen.getByLabelText("Enlace del vídeo público");
    await user.clear(urlInput);
    await user.type(urlInput, "https://www.tiktok.com/@pizzeriademo/video/741908234120009");
    expect(screen.getByText("TikTok")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Analizar referencia" }));
    await waitFor(() =>
      expect(mockApi.createStyleReferenceLink).toHaveBeenCalledWith(businessId, {
        url: "https://www.tiktok.com/@pizzeriademo/video/741908234120009",
        userBrief: "Quiero cortes rápidos al ritmo.",
      })
    );
    expect(onCreated).toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  }, 15_000);

  it("rejects files over 50 MB and completes upload flow for valid MP4 files", async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    mockApi.requestStyleReferenceUpload.mockResolvedValue({
      uploadId: DEMO_IDS.refAnalysing,
      objectKey: "biz/style-reference/ref/test.mp4",
      uploadUrl: "https://demo-storage.marketing-os.invalid/upload",
      expiresAt: "2026-12-31T00:00:00.000Z",
    });
    mockApi.completeStyleReferenceUpload.mockResolvedValue({
      reference: readyRef,
      job: { jobId: DEMO_IDS.jobAnalyzeRef, status: "processing" },
    });

    render(
      <NewReferenceDialog
        businessId={businessId}
        open
        onOpenChange={vi.fn()}
        onCreated={onCreated}
      />
    );

    await user.click(screen.getByRole("tab", { name: /Subir archivo/i }));
    const fileInput = screen.getByLabelText("Seleccionar archivo de vídeo de referencia") as HTMLInputElement;

    // Oversized file > 50 MB
    const oversized = new File([new Uint8Array(16)], "gigante.mov", { type: "video/quicktime" });
    Object.defineProperty(oversized, "size", { value: MAX_UPLOAD_BYTES + 2048 });
    fireEvent.change(fileInput, { target: { files: [oversized] } });
    expect(await screen.findByText(/supera el límite de 50/i)).toBeVisible();
    expect(screen.getByText(/MCP local: add_style_reference/i)).toBeVisible();

    // Unsupported extension
    const badFile = new File([new Uint8Array(16)], "notas.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(await screen.findByText(/no es un formato compatible/i)).toBeVisible();

    // Valid MP4
    const goodFile = new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], "muestra.mp4", {
      type: "video/mp4",
    });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    expect(await screen.findByText("muestra.mp4")).toBeVisible();

    await user.type(screen.getByLabelText("Indicaciones del estilo"), "Planos cortos de horno.");
    await user.click(screen.getByRole("button", { name: "Analizar referencia" }));

    await waitFor(() => expect(mockApi.requestStyleReferenceUpload).toHaveBeenCalled());
    await waitFor(() => expect(mockApi.completeStyleReferenceUpload).toHaveBeenCalled());
    expect(onCreated).toHaveBeenCalled();
  });
});

describe("StyleProfileForm", () => {
  it("validates shot rhythm bounds and emits a valid StyleProfile on save", async () => {
    const onSave = vi.fn();

    render(<StyleProfileForm profile={readyRef.profile!} onSave={onSave} />);

    // Invalid min > max shot duration
    const minInput = screen.getByLabelText("Duración mínima por plano (s)");
    const maxInput = screen.getByLabelText("Duración máxima por plano (s)");
    fireEvent.change(minInput, { target: { value: "4" } });
    fireEvent.change(maxInput, { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar perfil de estilo/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/rango de duración de plano/i);
    expect(onSave).not.toHaveBeenCalled();

    // Fix range and update name
    fireEvent.change(minInput, { target: { value: "0.8" } });
    fireEvent.change(maxInput, { target: { value: "1.6" } });
    const nameInput = screen.getByLabelText("Nombre del perfil");
    fireEvent.change(nameInput, { target: { value: "ASMR horno vivo" } });

    fireEvent.click(screen.getByRole("button", { name: /Guardar perfil de estilo/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const saved = onSave.mock.calls[0]![0];
    expect(saved.name).toBe("ASMR horno vivo");
    expect(saved.cutRhythm.targetShotSec).toEqual([0.8, 1.6]);
  });
});

describe("ReferenceTimeline", () => {
  it("renders shots, hook window, beat ticks, text bands, and seeks on click", async () => {
    const user = userEvent.setup();
    const onSeek = vi.fn();

    const { container } = render(
      <ReferenceTimeline metrics={readyRef.metrics!} currentTimeSec={0.5} onSeek={onSeek} />
    );

    expect(screen.getByText(/Ventana de gancho/i)).toBeVisible();
    expect(screen.getByText("Plano 1/9 · 1,2 s")).toBeVisible();
    expect(container.querySelectorAll('[data-beat-tick="true"]').length).toBe(
      readyRef.metrics!.audio!.beatTimesSec.length
    );

    const shot4 = screen.getByRole("button", { name: /Ir al plano 4/i });
    await user.click(shot4);
    expect(onSeek).toHaveBeenCalledWith(readyRef.metrics!.shots[3]!.startSec);
  });
});

describe("PieceStylePanel", () => {
  it("shows applied style fields, numeric QA conformance warnings, and supports removing style", async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    mockApi.attachStyleToContent.mockResolvedValue({ ...ovenContent, styleId: undefined });
    mockApi.listBusinessStyles.mockResolvedValue([savedStyle]);
    mockApi.listStyleReferences.mockResolvedValue([readyRef]);

    render(
      <PieceStylePanel
        businessId={businessId}
        content={ovenContent}
        resolvedStyle={{ styleId: savedStyle.id, profile: savedStyle.profile, applied: [] }}
        revision={ovenRev2}
        onUpdated={onUpdated}
      />
    );

    expect(screen.getByText("Estilo ASMR cocina")).toBeVisible();
    expect(screen.getByText("Estilo de subtítulos")).toBeVisible();
    expect(screen.getByText("Posición de subtítulos")).toBeVisible();
    expect(screen.getByText("Perfil y ajuste de color")).toBeVisible();

    // Numeric QA deviation warnings
    expect(screen.getByText(/La referencia corta cada 1,6 s/i)).toBeVisible();
    expect(screen.getByText(/50 % de cortes a ±80 ms/i)).toBeVisible();

    // Remove style button
    await user.click(screen.getByRole("button", { name: /Quitar estilo/i }));
    await waitFor(() =>
      expect(mockApi.attachStyleToContent).toHaveBeenCalledWith(businessId, ovenContent.id, {})
    );
    expect(onUpdated).toHaveBeenCalled();
  });
});

describe("ReferenceDetailView media", () => {
  const futureExpiry = new Date(Date.now() + 120_000).toISOString();

  it("wires the player and keyframes to signed URLs from styleReferenceMedia", async () => {
    const localKeyframesRef = {
      ...readyRef,
      keyframes: [
        { path: "references/" + readyRef.id + "/aaaa/frame-001.jpg", atSec: 0.5, shotIndex: 0, reason: "hook" as const },
        { path: "references/" + readyRef.id + "/aaaa/frame-002.jpg", atSec: 2.1, shotIndex: 1, reason: "shot" as const },
      ],
      contactSheetPath: "references/" + readyRef.id + "/aaaa/contact.jpg",
    };
    mockApi.getStyleReference.mockResolvedValue(localKeyframesRef);
    mockApi.styleReferenceMedia.mockResolvedValue({
      video: { location: "remote", url: "https://storage.example/signed/video.mp4", expiresAt: futureExpiry },
      contactSheet: { location: "remote", url: "https://storage.example/signed/contact.jpg", expiresAt: futureExpiry },
      keyframes: [
        {
          path: localKeyframesRef.keyframes[0]!.path,
          media: { location: "remote", url: "https://storage.example/signed/frame-001.jpg", expiresAt: futureExpiry },
        },
        {
          path: localKeyframesRef.keyframes[1]!.path,
          media: { location: "local" },
        },
      ],
    });

    const { container } = render(
      <ReferenceDetailView businessId={businessId} referenceId={readyRef.id} jobs={[]} />
    );

    await waitFor(() => {
      const video = container.querySelector("video");
      expect(video).not.toBeNull();
      expect(video?.getAttribute("src")).toBe("https://storage.example/signed/video.mp4");
      expect(video?.getAttribute("poster")).toBe("https://storage.example/signed/frame-001.jpg");
    });

    const signedImg = screen.getByAltText(/Fotograma 1 en/i);
    expect(signedImg).toHaveAttribute("src", "https://storage.example/signed/frame-001.jpg");
    expect(screen.getByText("Solo local")).toBeVisible();
  });

  it("keeps the honest local fallback when nothing is uploaded remotely", async () => {
    const localRef = {
      ...readyRef,
      keyframes: [
        { path: "references/" + readyRef.id + "/aaaa/frame-001.jpg", atSec: 0.5, shotIndex: 0, reason: "hook" as const },
      ],
    };
    mockApi.getStyleReference.mockResolvedValue(localRef);
    mockApi.styleReferenceMedia.mockResolvedValue({
      video: { location: "local" },
      keyframes: [{ path: localRef.keyframes[0]!.path, media: { location: "local" } }],
    });

    render(<ReferenceDetailView businessId={businessId} referenceId={readyRef.id} jobs={[]} />);

    expect(await screen.findByText("Solo en el equipo local")).toBeVisible();
    expect(screen.getByText("Solo local")).toBeVisible();
  });
});
