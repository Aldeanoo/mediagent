import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditPlan, newId, type Job, type MediaAsset } from "@mos/schemas";
import StudioPage from "../app/app/studio/page.tsx";
import { ContentDetail, PIECE_TABS } from "../components/studio/content-detail.tsx";
import { usePageTabs } from "../components/workspace/page-subnav.tsx";
import { api, ApiClientError } from "../lib/api.ts";
import { createInitialMockState, DEMO_IDS } from "../lib/mock-data.ts";
import { loadUploadSession, uploadIntakeFile } from "../lib/intake-upload.ts";

const { useWorkspace, query } = vi.hoisted(() => ({ useWorkspace: vi.fn(), query: new URLSearchParams() }));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace }));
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
    approve: vi.fn(),
    renderFinal: vi.fn(),
    reviseContent: vi.fn(),
  },
}));

const fixtures = createInitialMockState();
const bundle = fixtures.businesses[0]!;
const future = () => new Date(Date.now() + 60_000).toISOString();
const expired = "2000-01-01T00:00:00.000Z";
const refreshAll = vi.fn();

function inReviewContent() {
  const base = fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!;
  return { ...base, status: "in_review" as const, approvedRevisionId: undefined };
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

it("follows the replacement master job returned by a retry", async () => {
  const content = inReviewContent();
  const revisions = fixtures.revisions.filter((revision) => revision.contentId === content.id);
  const approved = { ...content, status: "approved" as const, approvedRevisionId: DEMO_IDS.revOven2 };
  const job: Job = {
    ...fixtures.jobs[0]!,
    id: newId("job"),
    type: "render_final",
    status: "failed",
    input: { contentId: content.id, revisionId: DEMO_IDS.revOven2 },
  };
  const replacement: Job = { ...job, id: newId("job"), status: "processing", progressLabel: "Renderizando el nuevo trabajo" };
  vi.mocked(api.getContent).mockResolvedValueOnce({ content, revisions }).mockResolvedValue({ content: approved, revisions });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  vi.mocked(api.approve).mockResolvedValue(approved);
  vi.mocked(api.renderFinal)
    .mockResolvedValueOnce({ jobId: job.id, status: job.status })
    .mockResolvedValueOnce({ jobId: replacement.id, status: "queued" });

  const { rerender } = render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[job]} rules={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Aprobar esta versión" }));
  expect(await screen.findByText(/aprobada\. Ya puedes lanzar el render/i)).toBeVisible();
  const renderButton = screen.getByRole("button", { name: "Renderizar versión final" });
  fireEvent.click(renderButton);
  expect(await screen.findByRole("alert")).toHaveTextContent(`El render final no se reanudó. Estado del trabajo ${job.id}: Con error.`);
  expect(screen.queryByText(/en marcha/i)).not.toBeInTheDocument();
  await waitFor(() => expect(renderButton).toBeEnabled());
  fireEvent.click(renderButton);
  expect(await screen.findByRole("status")).toHaveTextContent(`trabajo ${replacement.id} con estado: En cola`);
  expect(screen.getByRole("button", { name: "Render final en curso" })).toBeDisabled();
  rerender(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[job, replacement]} rules={[]} />);
  expect(await screen.findByText(/Renderizando el nuevo trabajo/)).toBeVisible();
  rerender(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[job, { ...replacement, status: "failed" }]} rules={[]} />);
  expect(await screen.findByRole("button", { name: "Renderizar versión final" })).toBeEnabled();
  expect(api.renderFinal).toHaveBeenNthCalledWith(2, DEMO_IDS.revOven2);
});

it.each([
  ["preview_required", /Genera la vista previa/],
  ["qa_failed", /control de calidad aprobado que corresponda a sus bytes/],
  ["stale_revision", /ya no es la actual/],
] as const)("shows an approval conflict when the server returns %s", async (code, message) => {
  const content = inReviewContent();
  const revisions = fixtures.revisions.filter((revision) => revision.contentId === content.id);
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  vi.mocked(api.approve).mockRejectedValue(new ApiClientError(409, code, "Conflicto"));
  render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Aprobar esta versión" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(api.renderFinal).not.toHaveBeenCalled();
});

it.each(["no preview", "no QA", "failed QA", "wrong bytes"] as const)("blocks approval with %s", async (state) => {
  const content = inReviewContent();
  const current = fixtures.revisions.find((revision) => revision.id === content.currentRevisionId)!;
  const preview = current.preview!;
  const qa = preview.qa!;
  const invalidPreview = state === "no preview" ? undefined : {
    ...preview,
    qa: state === "no QA" ? undefined : { ...qa, passed: state !== "failed QA", fileSha256: state === "wrong bytes" ? "f".repeat(64) : qa.fileSha256 },
  };
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions: [{ ...current, preview: invalidPreview }] });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  expect(await screen.findByRole("button", { name: "Aprobar esta versión" })).toBeDisabled();
  expect(api.approve).not.toHaveBeenCalled();
});

it("rejects a piece from a different business before requesting media or enabling mutations", async () => {
  const content = fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!;
  vi.mocked(api.getContent).mockResolvedValue({ content, revisions: fixtures.revisions });

  render(<ContentDetail contentId={content.id} businessId={newId("business")} jobs={[]} rules={[]} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Esta pieza pertenece a otro negocio.");
  expect(api.deliverableUrl).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Aprobar esta versión" })).not.toBeInTheDocument();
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

it("never uses an expired URL, recovers playback and shows pending execution after recording feedback", async () => {
  const content = inReviewContent();
  const revisions = fixtures.revisions.filter((revision) => revision.contentId === content.id);
  const updated = { ...content, status: "changes_requested" as const };
  vi.mocked(api.getContent)
    .mockResolvedValueOnce({ content, revisions })
    .mockResolvedValue({ content: updated, revisions: revisions.map((revision) =>
      revision.id === content.currentRevisionId ? { ...revision, feedback: "Acorta el inicio" } : revision) });
  vi.mocked(api.deliverableUrl)
    .mockResolvedValueOnce({ location: "remote", url: "https://storage.example.test/old.mp4", expiresAt: expired })
    .mockResolvedValueOnce({ location: "remote", url: "https://storage.example.test/new.mp4", expiresAt: future() });
  vi.mocked(api.sendFeedback).mockResolvedValue({});

  const { container } = render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  expect(await screen.findByText(/el enlace ha caducado/i)).toBeVisible();
  expect(container.querySelector("video")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
  await waitFor(() => expect(container.querySelector("video")).toHaveAttribute("src", "https://storage.example.test/new.mp4"));
  fireEvent.error(container.querySelector("video")!);
  expect(await screen.findByText(/no se pudo abrir el archivo/i)).toBeVisible();

  fireEvent.change(screen.getByLabelText(/pedir cambios sobre la revisión/i), { target: { value: "Acorta el inicio" } });
  fireEvent.click(screen.getByRole("button", { name: "Pedir cambios" }));
  expect(await screen.findByText(/ejecución pendiente/i)).toBeVisible();
  expect(screen.getByText("Continuar revisión con el agente local")).toBeVisible();
  expect(api.sendFeedback).toHaveBeenCalledWith(content.id,
    expect.objectContaining({ revisionId: content.currentRevisionId, feedback: "Acorta el inicio" }));
});

it.each(PIECE_TABS.filter((tab) => tab.id !== "review"))(
  "says the piece has no revision yet in its $label view",
  async ({ id, label }) => {
    const content = { ...inReviewContent(), currentRevisionId: undefined };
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

it("prepares a new preview from the feedback saved on the current revision", async () => {
  const content = inReviewContent();
  const revision = fixtures.revisions.find((item) => item.id === content.currentRevisionId)!;
  const editPlan = EditPlan.parse({ title: "Reel de prueba", clips: [{ assetId: fixtures.assets[0]!.id, start: 0, end: 5 }] });
  const initial = { ...revision, editPlan };
  const next = { ...initial, id: newId("revision"), number: revision.number + 1, preview: undefined };
  vi.mocked(api.getContent)
    .mockResolvedValueOnce({ content, revisions: [initial] })
    .mockResolvedValue({ content: { ...content, currentRevisionId: next.id, status: "rendering" }, revisions: [initial, next] });
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockResolvedValue({ revision: next, job: { jobId: newId("job"), status: "queued" } });

  render(<ContentDetail contentId={content.id} businessId={content.businessId} jobs={[]} rules={[]} />);
  fireEvent.change(await screen.findByLabelText(/pedir cambios sobre la revisión/i), { target: { value: "Acorta el inicio" } });
  fireEvent.click(screen.getByRole("button", { name: "Pedir cambios" }));
  expect(await screen.findByText(`Revisión v${next.number} creada. Consulta el estado del trabajo de vista previa.`)).toBeVisible();
  expect(api.reviseContent).toHaveBeenCalledWith(content.id, { revisionId: revision.id, editPlan: undefined });
  expect(api.sendFeedback).toHaveBeenCalledBefore(vi.mocked(api.reviseContent));
});
