import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditPlan, newId, type ContentItem, type Job, type MediaAsset } from "@mos/schemas";
import StudioPage from "../app/app/studio/page.tsx";
import { ContentDetail, PIECE_TABS } from "../components/studio/content-detail.tsx";
import { usePageTabs } from "../components/workspace/page-subnav.tsx";
import { api, ApiClientError } from "../lib/api.ts";
import { createInitialMockState, DEMO_IDS } from "../lib/mock-data.ts";
import { loadUploadSession, uploadIntakeFile } from "../lib/intake-upload.ts";

const { useWorkspace, query } = vi.hoisted(() => ({ useWorkspace: vi.fn(), query: new URLSearchParams() }));
vi.mock("@/components/providers/workspace-provider", () => ({
  useWorkspace,
  useActiveBundleOptional: () => useWorkspace().activeBundle ?? null,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => query }));
vi.mock("@/lib/api", async (load) => ({
  ...await load<typeof import("../lib/api.ts")>(),
  api: {
    isMock: false,
    listAssets: vi.fn(),
    listCampaigns: vi.fn(),
    getCampaign: vi.fn(),
    getContent: vi.fn(),
    deliverableUrl: vi.fn(),
    revisionImageUrl: vi.fn(),
    requestUpload: vi.fn(),
    completeAssetUpload: vi.fn(),
    sendFeedback: vi.fn(),
    useRevision: vi.fn(),
    reviseContent: vi.fn(),
  },
}));

const fixtures = createInitialMockState();
const bundle = fixtures.businesses[0]!;
const future = () => new Date(Date.now() + 60_000).toISOString();
const expired = "2000-01-01T00:00:00.000Z";
const refreshAll = vi.fn();

/** v2 is current and in use with its HQ file; v1 is an older version with a verified preview only. */
function demoContent(patch: Partial<ContentItem> = {}): ContentItem {
  const base = fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!;
  return { ...base, ...patch };
}
const demoRevisions = () => fixtures.revisions.filter((revision) => revision.contentId === DEMO_IDS.contentOvenReel);

function renderDetail(content: ContentItem, jobs: Job[] = [], revisions = demoRevisions()) {
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  return render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={jobs} rules={[]} />);
}

function finalJob(revisionId: string, patch: Partial<Job>): Job {
  return { ...fixtures.jobs[0]!, id: newId("job"), type: "render_final", input: { contentId: DEMO_IDS.contentOvenReel, revisionId }, ...patch };
}

beforeEach(() => {
  vi.resetAllMocks();
  query.delete("tab");
  useWorkspace.mockReturnValue({ activeBusinessId: bundle.business.id, activeBundle: bundle, jobs: [], refreshAll });
  vi.mocked(api.listAssets).mockResolvedValue([]);
  vi.mocked(api.listCampaigns).mockResolvedValue([]);
  vi.mocked(api.revisionImageUrl).mockResolvedValue({ location: "local" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("discards a late list for the old business and adds the verified upload after retrying registration", async () => {
  query.set("tab", "inventory");
  const slow = Promise.withResolvers<MediaAsset[]>();
  const nextId = newId("business");
  const updated = {
    business: { ...bundle.business, id: nextId },
    brand: { ...bundle.brand, businessId: nextId },
    preferences: { ...bundle.preferences, businessId: nextId },
  };
  const sample = fixtures.assets[0]!;
  const asset = { ...sample, id: newId("asset"), businessId: nextId, fileName: "clip-nuevo.mp4", derived: {} };
  vi.mocked(api.listAssets).mockImplementation(async (id) => id === nextId ? [] : slow.promise);
  vi.mocked(api.requestUpload).mockResolvedValue({
    uploadUrl: "https://storage.example.test/upload",
    expiresAt: future(),
    objectKey: "fixture/clip",
  });
  vi.mocked(api.completeAssetUpload)
    .mockRejectedValueOnce(new Error("No se pudo registrar el material."))
    .mockResolvedValueOnce(asset);
  const put = vi.fn();
  vi.stubGlobal("XMLHttpRequest", class {
    upload = {};
    status = 200;
    open = put;
    setRequestHeader() {}
    onload?: () => void;
    onloadend?: () => void;
    send() { this.onload?.(); this.onloadend?.(); }
  });

  const { rerender } = render(<StudioPage />);
  expect(api.listAssets).toHaveBeenCalledWith(bundle.business.id);
  useWorkspace.mockReturnValue({ activeBusinessId: nextId, activeBundle: updated, jobs: [], refreshAll });
  rerender(<StudioPage />);
  await act(async () => { slow.resolve([sample]); });
  expect(screen.queryByText(sample.fileName)).not.toBeInTheDocument();

  const file = new File(["fixture"], "clip-nuevo.mp4", { type: "video/mp4" });
  const session = {};
  const signal = new AbortController().signal;
  await expect(uploadIntakeFile(nextId, file, session, vi.fn(), signal)).rejects.toThrow("No se pudo registrar el material.");
  const resumed = loadUploadSession(nextId, file);
  expect(resumed.uploaded).toBe(true);
  await expect(uploadIntakeFile(nextId, file, resumed, vi.fn(), signal)).resolves.toEqual(asset);
  expect(api.completeAssetUpload).toHaveBeenNthCalledWith(1, nextId, "fixture/clip");
  expect(api.completeAssetUpload).toHaveBeenNthCalledWith(2, nextId, "fixture/clip");
  expect(put).toHaveBeenCalledExactlyOnceWith("PUT", "https://storage.example.test/upload");
});

it("shows each version with its duration and a single mark for the version in use", async () => {
  renderDetail(demoContent());
  const v1 = await screen.findByRole("radio", { name: /^v1 · 0:32/ });
  const v2 = screen.getByRole("radio", { name: /^v2 · 0:34/ });
  expect(v2).toHaveTextContent("En uso");
  expect(v1).not.toHaveTextContent("En uso");
  expect(screen.getAllByText("En uso")).toHaveLength(1);
  for (const label of ["Aprobada", "Final", "Con cambios", "Cambios pedidos", "Aprobar esta versión", "Renderizar versión final"]) {
    expect(screen.queryByText(label)).not.toBeInTheDocument();
  }
  expect(screen.getByText("Lista")).toBeVisible();
  // The version in use with its HQ file needs no "Usar esta versión".
  expect(screen.queryByRole("button", { name: "Usar esta versión" })).not.toBeInTheDocument();
});

it("uses an older version and shows it preparing its high quality while the version in use stays", async () => {
  const content = demoContent();
  const job = { jobId: newId("job"), status: "queued" as const };
  const pending = { ...content, pendingUseRevisionId: DEMO_IDS.revOven1 };
  vi.mocked(api.useRevision).mockResolvedValue({ content: pending, job });
  renderDetail(content);
  fireEvent.click(await screen.findByRole("radio", { name: /^v1/ }));
  vi.mocked(api.getContent).mockResolvedValue({ content: pending, revisions: demoRevisions() });
  fireEvent.click(screen.getByRole("button", { name: "Usar esta versión" }));
  await waitFor(() => expect(api.useRevision).toHaveBeenCalledExactlyOnceWith(content.id, DEMO_IDS.revOven1));
  expect(await screen.findByText(/^Preparando alta calidad de v1\. La versión en uso no cambia/)).toBeVisible();
  await waitFor(() => expect(screen.getByRole("radio", { name: /^v1/ })).toHaveTextContent("Preparando alta calidad"));
  expect(screen.getByRole("radio", { name: /^v2/ })).toHaveTextContent("En uso");
});

it("offers to retry the high quality render after it failed and asks for it again", async () => {
  const content = demoContent({ pendingUseRevisionId: DEMO_IDS.revOven1 });
  const failed = finalJob(DEMO_IDS.revOven1, { status: "failed", error: { code: "render_failed", message: "Falló", retryable: false } });
  vi.mocked(api.useRevision).mockResolvedValue({ content, job: { jobId: newId("job"), status: "queued" } });
  renderDetail(content, [failed]);
  const retry = await screen.findByRole("button", { name: "Reintentar alta calidad" });
  expect(screen.getByRole("radio", { name: /^v1/ })).not.toHaveTextContent("Preparando alta calidad");
  fireEvent.click(retry);
  await waitFor(() => expect(api.useRevision).toHaveBeenCalledExactlyOnceWith(content.id, DEMO_IDS.revOven1));
});

it("refreshes the related jobs so a failed HQ render can be retried without realtime", async () => {
  const content = demoContent({ pendingUseRevisionId: DEMO_IDS.revOven1 });
  const queued = finalJob(DEMO_IDS.revOven1, { status: "queued" });
  const failed: Job = { ...queued, status: "failed", error: { code: "qa_failed", message: "Falló", retryable: false } };
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions: demoRevisions() });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  const props = { contentId: content.id, businessId: content.businessId, rules: [], initialRevisionId: DEMO_IDS.revOven1 };
  const refresh = vi.fn(() => view.rerender(<ContentDetail {...props} jobs={[failed]} onDataChanged={refresh} />));
  const view = render(<ContentDetail {...props} jobs={[queued]} onDataChanged={refresh} />);
  expect(await screen.findByRole("radio", { name: /^v1/ })).toHaveTextContent("Preparando alta calidad");
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(refresh).toHaveBeenCalledOnce();
  expect(await screen.findByRole("button", { name: "Reintentar alta calidad" })).toBeVisible();
  expect(screen.getByRole("radio", { name: /^v2/ })).toHaveTextContent("En uso");
});

it("offers to retry the high quality render of a pending version without any known render", async () => {
  const content = demoContent({ pendingUseRevisionId: DEMO_IDS.revOven1 });
  renderDetail(content, []);
  expect(await screen.findByRole("button", { name: "Reintentar alta calidad" })).toBeVisible();
  expect(screen.getByRole("radio", { name: /^v1/ })).not.toHaveTextContent("Preparando alta calidad");
});

it("keeps showing the preparation while a failed HQ render waits for its automatic retry", async () => {
  const content = demoContent({ pendingUseRevisionId: DEMO_IDS.revOven1 });
  const retrying = finalJob(DEMO_IDS.revOven1, {
    status: "failed", attempts: 1, maxAttempts: 3, error: { code: "lease", message: "Reintento", retryable: true },
  });
  renderDetail(content, [retrying]);
  expect(await screen.findByRole("radio", { name: /^v1/ })).toHaveTextContent("Preparando alta calidad");
  expect(screen.queryByRole("button", { name: "Reintentar alta calidad" })).not.toBeInTheDocument();
});

it("disables creating and reworking while the current version renders its preview, but lets an older one be used", async () => {
  const current = demoRevisions().find((revision) => revision.id === DEMO_IDS.revOven2)!;
  const rendering = demoContent({ status: "rendering", inUseRevisionId: DEMO_IDS.revOven1 });
  renderDetail(rendering, [], [demoRevisions()[0]!, { ...current, preview: undefined, final: undefined }]);
  expect(await screen.findByRole("button", { name: "Crear otra versión" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Usar esta versión" })).toBeDisabled();
  expect(screen.getAllByText("La versión actual se está generando. Espera a que termine.").length).toBeGreaterThan(0);
  expect(screen.getByText("Generando")).toBeVisible();

  const withV2InUse = demoContent({ status: "rendering" });
  vi.mocked(api.getContent).mockResolvedValue({ content: withV2InUse, revisions: demoRevisions() });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  fireEvent.click(await screen.findByRole("radio", { name: /^v1/ }));
  expect(screen.getByRole("button", { name: "Usar esta versión" })).toBeEnabled();
});

it.each([
  ["preview_required", "Esta versión no tiene una vista previa que haya superado los controles de calidad."],
  ["render_inputs_missing", "Esta versión es antigua y no conserva los datos con los que se generó."],
  ["content_rendering", "La versión actual se está generando. Espera a que termine."],
] as const)("shows the API message when using a version fails with %s", async (code, message) => {
  vi.mocked(api.useRevision).mockRejectedValue(new ApiClientError(409, code, message));
  renderDetail(demoContent());
  fireEvent.click(await screen.findByRole("radio", { name: /^v1/ }));
  fireEvent.click(screen.getByRole("button", { name: "Usar esta versión" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
});

it.each(["no preview", "no QA", "failed QA", "wrong bytes"] as const)("does not offer a version with %s", async (state) => {
  const current = demoRevisions().find((revision) => revision.id === DEMO_IDS.revOven2)!;
  const preview = current.preview!;
  const qa = preview.qa!;
  const invalidPreview = state === "no preview" ? undefined : {
    ...preview,
    qa: state === "no QA" ? undefined : { ...qa, passed: state !== "failed QA", fileSha256: state === "wrong bytes" ? "f".repeat(64) : qa.fileSha256 },
  };
  renderDetail(demoContent({ inUseRevisionId: undefined, status: state === "no preview" ? "draft" : "ready" }), [],
    [{ ...current, preview: invalidPreview, final: undefined }]);
  expect(await screen.findByRole("button", { name: "Usar esta versión" })).toBeDisabled();
  expect(api.useRevision).not.toHaveBeenCalled();
});

it("rejects a piece from a different business before requesting media or enabling mutations", async () => {
  const content = fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!;
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions: fixtures.revisions });

  render(<ContentDetail contentId={content.id} businessId={newId("business")} jobs={[]} rules={[]} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Esta pieza pertenece a otro negocio.");
  expect(api.deliverableUrl).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Usar esta versión" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Crear otra versión" })).not.toBeInTheDocument();
});

it("requests a fresh link for each master download and only hands a verified response to the browser", async () => {
  const content = fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!;
  const revisions = fixtures.revisions.filter((revision) => revision.contentId === content.id);
  const media = { location: "remote" as const, url: "https://storage.example.test/master.mp4", expiresAt: future() };
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions });
  vi.mocked(api.deliverableUrl)
    .mockResolvedValueOnce(media)
    .mockResolvedValueOnce({ ...media, expiresAt: expired })
    .mockResolvedValue(media);
  const fetchDownload = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response("fixture", { headers: { "Content-Type": "video/mp4" } }));
  vi.stubGlobal("fetch", fetchDownload);
  const createObjectURL = vi.fn(() => "blob:fixture");
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL: vi.fn() }));
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

  render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  const download = await screen.findByRole("button", { name: "Descargar máster" });
  fireEvent.click(download);
  expect(await screen.findByRole("alert")).toHaveTextContent("El enlace de descarga ha caducado");
  expect(fetchDownload).not.toHaveBeenCalled();
  fireEvent.click(download);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo descargar el máster");
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(download);

  await waitFor(() => expect(click).toHaveBeenCalledOnce());
  const link = click.mock.contexts[0] as HTMLAnchorElement;
  expect(link.download).toBe(`${DEMO_IDS.dlvOven2Final}.mp4`);
  expect(link.getAttribute("href")).toBe("blob:fixture");
  expect(api.deliverableUrl).toHaveBeenCalledTimes(4);
});

it("shows only the last selected campaign when two campaign requests finish out of order", async () => {
  const first = fixtures.campaigns[0]!;
  const second = { ...first, id: newId("campaign"), title: "Campaña de temporada", contentIds: [] };
  const item = fixtures.contents[0]!;
  const late = Promise.withResolvers<Awaited<ReturnType<typeof api.getCampaign>>>();
  vi.mocked(api.listCampaigns).mockResolvedValue([first, second]);
  vi.mocked(api.getCampaign).mockImplementation(async (id) => id === first.id
    ? late.promise : { campaign: second, contents: [] });

  render(<StudioPage />);
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(second.title, "i") }));
  expect(await screen.findByText(/no tiene piezas/i)).toBeVisible();
  await act(async () => { late.resolve({ campaign: first, contents: [item] }); });
  expect(screen.queryByText(item.title)).not.toBeInTheDocument();
});

it("counts the selected campaign's pieces beside the Campañas tab", async () => {
  const campaign = fixtures.campaigns[0]!;
  const pieces = fixtures.contents.filter((item) => item.campaignId === campaign.id);
  vi.mocked(api.listCampaigns).mockResolvedValue([campaign]);
  vi.mocked(api.getCampaign).mockResolvedValue({ campaign, contents: pieces });

  render(<StudioPage />);
  const bar = screen.getByRole("navigation", { name: "Secciones del estudio" });
  expect(await within(bar).findByRole("link", { name: `Campañas ${pieces.length}` })).toBeInTheDocument();
});

async function openChangeForm(text: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Crear otra versión" }));
  fireEvent.change(await screen.findByLabelText(/qué quieres cambiar de v2/i), { target: { value: text } });
}

it("never uses an expired URL and recovers playback", async () => {
  const content = demoContent();
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions: demoRevisions() });
  vi.mocked(api.deliverableUrl)
    .mockResolvedValueOnce({ location: "remote", url: "https://storage.example.test/old.mp4", expiresAt: expired })
    .mockResolvedValueOnce({ location: "remote", url: "https://storage.example.test/new.mp4", expiresAt: future() });

  const { container } = render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  expect(await screen.findByText(/el enlace ha caducado/i)).toBeVisible();
  expect(container.querySelector("video")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  await waitFor(() => expect(container.querySelector("video")).toHaveAttribute("src", "https://storage.example.test/new.mp4"));
  fireEvent.error(container.querySelector("video")!);
  expect(await screen.findByText(/no se pudo abrir el archivo/i)).toBeVisible();
});

it.each(PIECE_TABS.filter((tab) => tab.id !== "review"))(
  "says the piece has no revision yet in its $label view",
  async ({ id, label }) => {
    const content = demoContent({ status: "draft", currentRevisionId: undefined, inUseRevisionId: undefined });
    vi.mocked(api.getContent).mockResolvedValue({ content, revisions: [] });
    query.set("tab", id);
    function PiecePage() {
      const nav = usePageTabs(PIECE_TABS);
      return <ContentDetail nav={nav} standalone contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />;
    }

    render(<PiecePage />);
    const view = await screen.findByRole("region", { name: label });
    expect(view).toHaveTextContent("Esta pieza todavía no tiene revisiones.");
  },
);

it("creates another version from the feedback saved on the current version, keeping the version in use", async () => {
  const content = demoContent();
  const revision = demoRevisions().find((item) => item.id === content.currentRevisionId)!;
  const editPlan = EditPlan.parse({ title: "Reel de prueba", clips: [{ assetId: fixtures.assets[0]!.id, start: 0, end: 5 }] });
  const initial = { ...revision, editPlan };
  const next = { ...initial, id: newId("revision"), number: revision.number + 1, preview: undefined, final: undefined };
  vi.mocked(api.getContent)
    .mockResolvedValueOnce({ content, revisions: [initial] })
    .mockResolvedValue({ content: { ...content, currentRevisionId: next.id, status: "rendering" }, revisions: [initial, next] });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockResolvedValue({ revision: next, job: { jobId: newId("job"), status: "queued" } });

  render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  await openChangeForm("Acorta el inicio");
  // v2 is in use: it cannot be reworked in place.
  const mode = screen.getByRole("combobox", { name: "Dónde aplicar los cambios" });
  expect(mode).toHaveValue("new");
  expect(screen.getByRole("option", { name: "Trabajar en la actual" })).toBeDisabled();
  expect(screen.getByText("Esta versión está en uso")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Enviar cambios" }));
  expect(await screen.findByText(`Versión v${next.number} creada. Se está generando su vista previa.`)).toBeVisible();
  expect(api.reviseContent).toHaveBeenCalledWith(content.id, { revisionId: revision.id, editPlan: undefined, mode: "new" });
  expect(api.sendFeedback).toHaveBeenCalledBefore(vi.mocked(api.reviseContent));
  expect(api.sendFeedback).toHaveBeenCalledWith(content.id,
    { revisionId: revision.id, feedback: "Acorta el inicio", learnRule: true, ruleText: undefined });
  expect(await screen.findByRole("radio", { name: /^v2/ })).toHaveTextContent("En uso");
});

it("drops the notice of a new version once its preview is ready", async () => {
  const content = demoContent();
  const revision = demoRevisions().find((item) => item.id === content.currentRevisionId)!;
  const next = { ...revision, id: newId("revision"), number: revision.number + 1, preview: undefined, final: undefined };
  const rendering = { ...content, currentRevisionId: next.id, status: "rendering" as const };
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockImplementation(async () => {
    vi.mocked(api.getContent).mockResolvedValue({ content: rendering, revisions: [...demoRevisions(), next] });
    return { revision: next, job: { jobId: newId("job"), status: "queued" } };
  });
  renderDetail(content);
  await openChangeForm("Acorta el inicio");
  fireEvent.click(screen.getByRole("button", { name: "Enviar cambios" }));
  const notice = `Versión v${next.number} creada. Se está generando su vista previa.`;
  expect(await screen.findByText(notice)).toBeVisible();

  const ready = { ...next, preview: revision.preview && { ...revision.preview, revisionId: next.id } };
  vi.mocked(api.getContent).mockResolvedValue({ content: { ...rendering, status: "ready" }, revisions: [...demoRevisions(), ready] });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByText("Lista")).toBeVisible();
  expect(screen.queryByText(notice)).not.toBeInTheDocument();

  // A later render of the same version does not bring the old notice back.
  vi.mocked(api.getContent).mockResolvedValue({ content: rendering, revisions: [...demoRevisions(), ready] });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByText("Generando")).toBeVisible();
  expect(screen.queryByText(notice)).not.toBeInTheDocument();
});

it("offers to retry a failed preview only when the render will not retry by itself", async () => {
  const content = demoContent({ status: "rendering", inUseRevisionId: DEMO_IDS.revOven1 });
  const preview = (patch: Partial<Job>): Job => ({
    ...fixtures.jobs[0]!, id: newId("job"), type: "render_preview", status: "failed",
    input: { contentId: content.id, revisionId: content.currentRevisionId }, ...patch,
  });
  const waiting = preview({ attempts: 1, maxAttempts: 3, error: { code: "lease", message: "Reintento automático", retryable: true } });
  const { rerender } = renderDetail(content, [waiting]);
  expect(await screen.findByText("Generando")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Reintentar vista previa" })).not.toBeInTheDocument();

  const stopped = preview({ attempts: 3, maxAttempts: 3, error: { code: "render_failed", message: "Falló", retryable: false } });
  rerender(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[stopped]} rules={[]} />);
  expect(await screen.findByRole("button", { name: "Reintentar vista previa" })).toBeEnabled();
});

it("works on the current version in place when it is not in use", async () => {
  const content = demoContent({ inUseRevisionId: DEMO_IDS.revOven1 });
  const current = demoRevisions().find((item) => item.id === content.currentRevisionId)!;
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockResolvedValue({ revision: current, job: { jobId: newId("job"), status: "queued" } });
  renderDetail(content);
  await openChangeForm("Sube la voz");
  const option = screen.getByRole("option", { name: "Trabajar en la actual" });
  expect(option).toBeEnabled();
  expect(screen.queryByText("Esta versión está en uso")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("combobox", { name: "Dónde aplicar los cambios" }), { target: { value: "replace" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar cambios" }));
  await waitFor(() => expect(api.reviseContent).toHaveBeenCalledWith(content.id, { revisionId: current.id, editPlan: undefined, mode: "replace" }));
});

it("does not let a pending version be reworked in place", async () => {
  renderDetail(demoContent({ inUseRevisionId: DEMO_IDS.revOven1, pendingUseRevisionId: DEMO_IDS.revOven2 }));
  await openChangeForm("Sube la voz");
  expect(screen.getByRole("option", { name: "Trabajar en la actual" })).toBeDisabled();
  expect(screen.getByText("Esta versión está en uso")).toBeVisible();
});

it("keeps the feedback and offers to try again when the new version cannot be prepared", async () => {
  const content = demoContent();
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockRejectedValue(new ApiClientError(503, "planner_unavailable", "El asistente de edición no está configurado."));
  renderDetail(content);
  await openChangeForm("Acorta el inicio");
  fireEvent.click(screen.getByRole("button", { name: "Enviar cambios" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("El asistente de edición no está configurado.");
  expect(screen.getByRole("button", { name: "Volver a intentarlo" })).toBeEnabled();
});

it("warns in the new version dialog which profile data the review reads is missing, and stays quiet when it is complete", async () => {
  const incomplete = structuredClone(bundle);
  incomplete.business.pending = ["preferences.subtitles", "preferences.closingCard", "brand.protagonists"];
  incomplete.brand.protagonists = [];
  useWorkspace.mockReturnValue({ activeBusinessId: bundle.business.id, activeBundle: incomplete, jobs: [], refreshAll });

  const { unmount } = renderDetail(demoContent());
  fireEvent.click(await screen.findByRole("button", { name: "Crear otra versión" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Te faltan datos del perfil");
  expect(dialog).toHaveTextContent("Para pedir la revisión usamos: Subtítulos, Tarjeta de cierre, Protagonistas");
  expect(within(dialog).getByRole("link", { name: "Completa tu perfil" })).toHaveAttribute("href", "/app/settings?tab=complete-profile");
  unmount();

  const complete = structuredClone(bundle);
  complete.business.pending = [];
  useWorkspace.mockReturnValue({ activeBusinessId: bundle.business.id, activeBundle: complete, jobs: [], refreshAll });
  renderDetail(demoContent());
  fireEvent.click(await screen.findByRole("button", { name: "Crear otra versión" }));
  expect(await screen.findByRole("dialog")).not.toHaveTextContent("Te faltan datos del perfil");
});
