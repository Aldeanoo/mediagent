import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONVERTED_NOTICE, REMUXED_NOTICE, UPLOAD_BLOCKERS, newId, Job, type ContentItem, type Revision } from "@mos/schemas";
import { ContentDetail } from "../components/studio/content-detail.tsx";
import { api, ApiClientError } from "../lib/api.ts";
import { createInitialMockState, DEMO_IDS } from "../lib/mock-data.ts";

vi.mock("@/lib/api", async (load) => ({
  ...await load<typeof import("../lib/api.ts")>(),
  api: {
    isMock: false,
    getContent: vi.fn(),
    deliverableUrl: vi.fn(),
    revisionImageUrl: vi.fn(),
    sendFeedback: vi.fn(),
    useRevision: vi.fn(),
    reviseContent: vi.fn(),
    requestVersionUpload: vi.fn(),
    completeVersionUpload: vi.fn(),
  },
}));

const fixtures = createInitialMockState();
const future = () => new Date(Date.now() + 60_000).toISOString();
const content = (patch: Partial<ContentItem> = {}): ContentItem =>
  ({ ...fixtures.contents.find((item) => item.id === DEMO_IDS.contentOvenReel)!, ...patch });
const generated = () => fixtures.revisions.filter((revision) => revision.contentId === DEMO_IDS.contentOvenReel);

/** v3 made from an uploaded video, with its verified files, as the API publishes it. */
function uploadedV3(upload: Partial<NonNullable<Revision["upload"]>> = {}): Revision {
  const v2 = generated().find((revision) => revision.id === DEMO_IDS.revOven2)!;
  const id = newId("revision");
  return {
    ...v2, id, number: 3, origin: "upload", editPlan: undefined, renderInputs: undefined, feedback: undefined,
    previousFeedback: [], learnedRuleIds: [],
    final: { ...v2.final!, id: newId("deliverable"), revisionId: id },
    preview: { ...v2.preview!, id: newId("deliverable"), revisionId: id },
    upload: { fileName: "reel-final.mp4", sizeBytes: 48_000_000, sha256: v2.final!.sha256, converted: false, warnings: [], ...upload },
  };
}

function renderDetail(item: ContentItem, revisions: Revision[] = generated(), jobs: Job[] = []) {
  vi.mocked(api.getContent).mockResolvedValue({ content: item, revisions });
  return render(<ContentDetail contentId={item.id} businessId={item.businessId} jobs={jobs} rules={[]} />);
}

/** A storage PUT the test finishes by hand, to see the upload in flight. */
function stubPut() {
  const sent: { progress(loaded: number, total: number): void; finish(): void }[] = [];
  const open = vi.fn();
  vi.stubGlobal("XMLHttpRequest", class {
    upload: { onprogress?: (event: { loaded: number; total: number }) => void } = {};
    status = 200;
    open = open;
    setRequestHeader() {}
    abort() {}
    onload?: () => void;
    onloadend?: () => void;
    send() {
      sent.push({
        progress: (loaded, total) => this.upload.onprogress?.({ loaded, total }),
        finish: () => { this.onload?.(); this.onloadend?.(); },
      });
    }
  });
  return { sent, open };
}

const pick = (file: File) => fireEvent.change(screen.getByLabelText("Vídeo para la nueva versión"), { target: { files: [file] } });
const mp4 = (name = "reel-final.mp4") => new File(["0123456789"], name, { type: "video/mp4" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.deliverableUrl).mockResolvedValue({ location: "local" });
  vi.mocked(api.revisionImageUrl).mockResolvedValue({ location: "local" });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("uploads a valid video with its progress, shows it processing and then the uploaded version with its notices", async () => {
  const { sent, open } = stubPut();
  const jobId = newId("job");
  vi.mocked(api.requestVersionUpload).mockResolvedValue({ objectKey: "biz/deliverable/dlv/reel-final.mp4", uploadUrl: "https://storage.example.test/put", expiresAt: future() });
  vi.mocked(api.completeVersionUpload).mockResolvedValue({
    job: { jobId, status: "queued" }, warnings: [{ code: "no_audio", message: "El vídeo no tiene audio." }],
  });
  const item = content();
  renderDetail(item);
  expect(await screen.findByRole("button", { name: "Subir vídeo" })).toBeEnabled();
  pick(mp4());

  await waitFor(() => expect(sent).toHaveLength(1));
  expect(api.requestVersionUpload).toHaveBeenCalledExactlyOnceWith(item.id, { fileName: "reel-final.mp4", sizeBytes: 10, mime: "video/mp4" });
  expect(open).toHaveBeenCalledWith("PUT", "https://storage.example.test/put");
  act(() => sent[0]!.progress(5, 10));
  expect(screen.getByRole("button", { name: "Subiendo… 50 %" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Crear otra versión" })).toBeDisabled();

  const rendering = content({ status: "rendering" });
  vi.mocked(api.getContent).mockResolvedValue({ content: rendering, revisions: generated() });
  await act(async () => sent[0]!.finish());
  expect(api.completeVersionUpload).toHaveBeenCalledExactlyOnceWith(item.id, "biz/deliverable/dlv/reel-final.mp4");
  expect(await screen.findByRole("button", { name: "Procesando vídeo" })).toBeDisabled();
  expect(screen.getByText(/^Procesando vídeo\. La versión nueva aparecerá cuando termine/)).toBeVisible();
  expect(screen.getByText("El vídeo no tiene audio.")).toBeVisible();
  expect(screen.queryByText("La versión actual se está generando. Espera a que termine.")).not.toBeInTheDocument();

  const v3 = uploadedV3({ converted: true, sourceCodec: "hevc", warnings: [{ code: "unusual_fps", message: "Tiene 29.97 fps; lo habitual es 24, 25, 30, 50 o 60 fps." }] });
  vi.mocked(api.getContent).mockResolvedValue({ content: content({ currentRevisionId: v3.id }), revisions: [...generated(), v3] });
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  const radio = await screen.findByRole("radio", { name: /^v3/ });
  await waitFor(() => expect(radio).toHaveTextContent("Subida"));
  expect(radio).toHaveAttribute("data-state", "on");
  expect(screen.getByRole("radio", { name: /^v2/ })).not.toHaveTextContent("Subida");
  expect(screen.getByRole("radio", { name: /^v2/ })).toHaveTextContent("En uso");
  expect(screen.getByText(CONVERTED_NOTICE)).toBeVisible();
  expect(screen.getByText("Tiene 29.97 fps; lo habitual es 24, 25, 30, 50 o 60 fps.")).toBeVisible();
  expect(screen.getByText("reel-final.mp4")).toBeVisible();
  expect(screen.getByRole("button", { name: "Subir vídeo" })).toBeEnabled();
  // An uploaded version has no plan: no plan or rules tab is made up for it.
  expect(screen.queryByRole("tab", { name: /Plan de edición/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: /Reglas aplicadas/ })).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Control QA/ })).toBeVisible();
});

it.each([
  ["larger than 500 MB", () => {
    const file = mp4("largo.mp4");
    Object.defineProperty(file, "size", { value: 500 * 1024 ** 2 + 1 });
    return file;
  }, "El vídeo supera 500 MB."],
  ["not MP4 or MOV", () => new File(["0"], "reel.avi", { type: "video/x-msvideo" }), "Sube un vídeo MP4 o MOV."],
])("refuses a file %s before sending it", async (_case, file, message) => {
  stubPut();
  renderDetail(content());
  await screen.findByRole("button", { name: "Subir vídeo" });
  pick(file());
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(api.requestVersionUpload).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Subir vídeo" })).toBeEnabled();
});

it("explains the configured size limit when the API rejects the ticket before the upload", async () => {
  const { sent } = stubPut();
  const message = "El vídeo supera el límite de almacenamiento de 50 MB. Exporta un archivo más pequeño.";
  vi.mocked(api.requestVersionUpload).mockRejectedValue(new ApiClientError(422, "upload_rejected", message));
  renderDetail(content());
  await screen.findByRole("button", { name: "Subir vídeo" });
  pick(mp4());
  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(sent).toHaveLength(0);
  expect(api.completeVersionUpload).not.toHaveBeenCalled();
});

it.each(Object.values(UPLOAD_BLOCKERS).filter(({ code }) => code !== "too_large"))("shows the message of the API when it refuses the video ($code)", async (blocker) => {
  const { sent } = stubPut();
  vi.mocked(api.requestVersionUpload).mockResolvedValue({ objectKey: "biz/deliverable/dlv/reel.mp4", uploadUrl: "https://storage.example.test/put", expiresAt: future() });
  vi.mocked(api.completeVersionUpload).mockRejectedValue(new ApiClientError(422, "upload_rejected", blocker.message, { blockers: [blocker] }));
  renderDetail(content());
  await screen.findByRole("button", { name: "Subir vídeo" });
  pick(mp4());
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => sent[0]!.finish());
  expect(await screen.findByRole("alert")).toHaveTextContent(blocker.message);
  expect(screen.getByRole("button", { name: "Subir vídeo" })).toBeEnabled();
});

it("refuses to work on an uploaded version and creates the next one from the latest generated version", async () => {
  const v3 = uploadedV3();
  const item = content({ currentRevisionId: v3.id });
  vi.mocked(api.sendFeedback).mockResolvedValue({});
  vi.mocked(api.reviseContent).mockResolvedValue({ revision: { ...generated()[1]!, id: newId("revision"), number: 4 }, job: { jobId: newId("job"), status: "queued" } });
  renderDetail(item, [...generated(), v3]);
  expect(await screen.findByText("Crear otra versión parte de v2, la última versión generada.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Crear otra versión" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("heading", { name: "Crear otra versión a partir de v2" })).toBeVisible();
  expect(within(dialog).getByText(/^v3 es un vídeo subido: la nueva versión parte de v2, la última generada\./)).toBeVisible();
  expect(within(dialog).getByRole("option", { name: "Trabajar en la actual" })).toBeDisabled();
  expect(within(dialog).getByText("Esta versión es un vídeo subido y no se puede editar. Crea otra versión o sube otro vídeo.")).toBeVisible();
  fireEvent.change(within(dialog).getByLabelText(/Qué quieres cambiar de v2/), { target: { value: "Más corto" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Enviar cambios" }));
  await waitFor(() => expect(api.reviseContent).toHaveBeenCalledWith(item.id, { revisionId: v3.id, editPlan: undefined, mode: "new" }));
  expect(api.sendFeedback).toHaveBeenCalledWith(item.id, { revisionId: v3.id, feedback: "Más corto", learnRule: true, ruleText: undefined });
});

it("only offers another upload when the content has no generated version", async () => {
  const v1 = { ...uploadedV3(), number: 1 };
  renderDetail(content({ currentRevisionId: v1.id, inUseRevisionId: undefined }), [v1]);
  expect(await screen.findByText("Este contenido solo tiene vídeos subidos. Sube otro vídeo para crear otra versión.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Crear otra versión" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Subir vídeo" })).toBeEnabled();
});

it("puts an uploaded version in use at once, without preparing high quality", async () => {
  const v3 = uploadedV3();
  const item = content({ currentRevisionId: v3.id });
  const used = { ...item, inUseRevisionId: v3.id };
  vi.mocked(api.useRevision).mockImplementation(async () => {
    vi.mocked(api.getContent).mockResolvedValue({ content: used, revisions: [...generated(), v3] });
    return { content: used };
  });
  renderDetail(item, [...generated(), v3]);
  fireEvent.click(await screen.findByRole("button", { name: "Usar esta versión" }));
  await waitFor(() => expect(api.useRevision).toHaveBeenCalledExactlyOnceWith(item.id, v3.id));
  expect(await screen.findByText("v3 está en uso.")).toBeVisible();
  expect(screen.getByRole("radio", { name: /^v3/ })).toHaveTextContent("En uso");
  expect(screen.queryByText(/Preparando alta calidad/)).not.toBeInTheDocument();
});

it("shows how the file was published as information and the problems of the video as warnings", async () => {
  const v3 = uploadedV3({ remuxed: true, warnings: [
    { code: "audio_converted", message: "El audio está en pcm_s16le; se publica convertido a AAC." },
    { code: "unusual_fps", message: "Tiene 29.97 fps; lo habitual es 24, 25, 30, 50 o 60 fps." },
  ] });
  renderDetail(content({ currentRevisionId: v3.id }), [...generated(), v3]);
  const notice = async (text: string) => (await screen.findByText(text)).closest("li");
  expect(await notice(REMUXED_NOTICE)).toHaveAttribute("data-notice", "info");
  expect(await notice("El audio está en pcm_s16le; se publica convertido a AAC.")).toHaveAttribute("data-notice", "info");
  expect(await notice("Tiene 29.97 fps; lo habitual es 24, 25, 30, 50 o 60 fps.")).toHaveAttribute("data-notice", "warning");
});

it("keeps the finished upload after a probe that ran out of time and confirms it again without sending it twice", async () => {
  const { sent } = stubPut();
  vi.mocked(api.requestVersionUpload).mockResolvedValue({ objectKey: "biz/deliverable/dlv/reel.mp4", uploadUrl: "https://storage.example.test/put", expiresAt: future() });
  vi.mocked(api.completeVersionUpload)
    .mockRejectedValueOnce(new ApiClientError(503, "probe_timeout", "No se pudo analizar el vídeo a tiempo. Inténtalo de nuevo."))
    .mockResolvedValueOnce({ job: { jobId: newId("job"), status: "queued" }, warnings: [] });
  renderDetail(content());
  await screen.findByRole("button", { name: "Subir vídeo" });
  const file = mp4();
  pick(file);
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => sent[0]!.finish());
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo analizar el vídeo a tiempo. Inténtalo de nuevo.");
  pick(file);
  await waitFor(() => expect(api.completeVersionUpload).toHaveBeenCalledTimes(2));
  expect(api.requestVersionUpload).toHaveBeenCalledOnce();
  expect(sent).toHaveLength(1);
});

it("starts a new upload after the API says the reservation expired", async () => {
  const { sent } = stubPut();
  vi.mocked(api.requestVersionUpload).mockResolvedValue({ objectKey: "biz/deliverable/dlv/reel.mp4", uploadUrl: "https://storage.example.test/put", expiresAt: future() });
  vi.mocked(api.completeVersionUpload).mockRejectedValueOnce(
    new ApiClientError(410, "upload_expired", "La reserva de subida caducó antes de terminar. Vuelve a subir el vídeo."),
  );
  renderDetail(content());
  await screen.findByRole("button", { name: "Subir vídeo" });
  const file = mp4();
  pick(file);
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => sent[0]!.finish());
  expect(await screen.findByRole("alert")).toHaveTextContent("La reserva de subida caducó antes de terminar. Vuelve a subir el vídeo.");
  pick(file);
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(api.requestVersionUpload).toHaveBeenCalledTimes(2);
});

it("shows why the processing of an upload failed when the linked computer ran out of time", async () => {
  const now = new Date().toISOString();
  const item = content();
  const message = "El equipo enlazado no terminó de analizar el vídeo en 1200 s. Amplía MOS_DECODE_TIMEOUT_MS en ese equipo y vuelve a intentarlo.";
  const failed = Job.parse({
    id: newId("job"), businessId: item.businessId, type: "import_version", status: "failed", attempts: 1, progress: 0.2,
    idempotencyKey: "import", createdAt: now, updatedAt: now,
    input: { contentId: item.id }, error: { code: "media_timeout", message, retryable: false },
  });
  renderDetail(item, generated(), [failed]);
  expect(await screen.findByText(message, { exact: false })).toBeVisible();
});
