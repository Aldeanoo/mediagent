import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { MediaEngine, RenderKind } from "@mos/schemas";
import { hashFile } from "@mos/media-engine";
import { buildPanelSnapshot, kickRunner, proposeRevision, requestChanges, retryLocalJob, runOne, setEngine, useRevision } from "../src/index.ts";
import { fakeEngine, fixture } from "./support.ts";

// Each test drives a workspace on disk through several renders: about 1,300 file operations for the
// heaviest one, with no lock retries or sleeps. Alone it takes up to ~1.2 s; while the whole repo runs its
// suites in parallel (the CI command) the same I/O ran past 5 s.
vi.setConfig({ testTimeout: 20_000 });

type Render = MediaEngine["render"];

/** Every plan title renders different bytes with the same size. `before` runs in the middle of a render. */
function useEngine(options: { before?: (title: string, kind: RenderKind) => Promise<void> | void; failQa?: (title: string, kind: RenderKind) => boolean } = {}) {
  const engine = fakeEngine();
  const renders: string[] = [];
  const render: Render = async (plan, kind, ctx) => {
    renders.push(`${kind}:${plan.title}`);
    await options.before?.(plan.title, kind);
    const result = await engine.render(plan, kind, ctx);
    await writeFile(result.outputPath, `${kind}:${plan.title}`.padEnd(2048, "."));
    return { ...result, deliverable: { ...result.deliverable, sha256: await hashFile(result.outputPath) } };
  };
  setEngine({ ...engine, render, verify: async (path, plan, ctx, kind) => {
    const report = await engine.verify(path, plan, ctx, kind);
    return options.failQa?.(plan.title, kind!) ? { ...report, passed: false, checks: [{ name: "duration", passed: false, severity: "blocker" }] } : report;
  } });
  return renders;
}

async function setup() {
  const base = await fixture();
  const { ws, content } = base;
  const id = content.id;
  const plan = (title: string) => ({ ...base.plan, title });
  return {
    ...base, id, plan,
    state: () => ws.content(id),
    /** Creates a version and waits for its preview. */
    version: async (title: string) => {
      const { revision, job } = await proposeRevision(ws, id, plan(title));
      expect((await runOne(ws, job)).status).toBe("completed");
      return revision.id;
    },
    rework: (title: string) => proposeRevision(ws, id, plan(title), { mode: "replace" }),
    use: async (revisionId: string) => {
      const { job } = await useRevision(ws, id, revisionId);
      if (job) expect((await runOne(ws, job)).status).toBe("completed");
    },
    text: async (path: string) => (await readFile(ws.p(path), "utf8")).replace(/\.+$/, ""),
  };
}

describe("another version", () => {
  it("is created with one in use and one pending, without touching either", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const inUse = await t.ws.revision(t.id, v1);
    const v2 = await t.version("v2");
    await useRevision(t.ws, t.id, v2);

    const { revision, job } = await proposeRevision(t.ws, t.id, t.plan("v3"));
    expect(revision.number).toBe(3);
    expect(await t.state()).toMatchObject({ status: "rendering", currentRevisionId: revision.id, inUseRevisionId: v1, pendingUseRevisionId: v2 });
    await runOne(t.ws, job);
    expect(await t.state()).toMatchObject({ status: "ready", currentRevisionId: revision.id, inUseRevisionId: v1 });
    expect(await t.ws.revision(t.id, v1)).toEqual(inUse);
    expect(await t.text(inUse.final!.path!)).toBe("final:v1");
  });

  it("waits while the current version renders, and so do reworks and feedback", async () => {
    useEngine();
    const t = await setup();
    const { revision } = await proposeRevision(t.ws, t.id, t.plan("v1"));
    const blocked = { code: "content_rendering" };
    await expect(proposeRevision(t.ws, t.id, t.plan("v2"))).rejects.toMatchObject(blocked);
    await expect(t.rework("v2")).rejects.toMatchObject(blocked);
    await expect(useRevision(t.ws, t.id, revision.id)).rejects.toMatchObject(blocked);
    await expect(requestChanges(t.ws, { contentId: t.id, revisionId: revision.id, feedback: "Más corto" })).rejects.toMatchObject(blocked);
    expect(await t.ws.revisions(t.id)).toHaveLength(1);
  });
});

describe("rework of the current version", () => {
  it("replaces plan, preview and images at once when it succeeds, and clears the HQ file", async () => {
    let during: () => Promise<void> = async () => {};
    useEngine({ before: (title) => title === "v2 bis" ? during() : undefined });
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    await t.use(v2);
    await t.use(v1);
    const before = await t.ws.revision(t.id, v2);
    expect(before.final).toBeDefined();

    const { revision, job } = await t.rework("v2 bis");
    expect(revision).toEqual(before);
    expect((await t.state()).status).toBe("rendering");
    let checked = false;
    during = async () => {
      checked = true;
      expect(await t.ws.revision(t.id, v2)).toEqual(before);
    };
    expect((await runOne(t.ws, job)).status).toBe("completed");
    expect(checked).toBe(true);
    during = async () => {};

    const after = await t.ws.revision(t.id, v2);
    expect(after).toMatchObject({ id: v2, number: 2, createdAt: before.createdAt, editPlan: { title: "v2 bis" } });
    expect(after.final).toBeUndefined();
    expect(after.renderInputs).not.toEqual(before.renderInputs);
    expect(after.posterPath).not.toBe(before.posterPath);
    expect(after.storyboardPaths).not.toEqual(before.storyboardPaths);
    expect(await t.text(after.preview!.path!)).toBe("preview:v2 bis");
    expect(await t.text(before.preview!.path!)).toBe("preview:v2");
    expect(JSON.parse(await readFile(join(await t.ws.revisionDirOf(t.id, v2), "plan.json"), "utf8")).title).toBe("v2 bis");
    expect(await t.state()).toMatchObject({ status: "ready", currentRevisionId: v2, inUseRevisionId: v1 });
    expect(await t.ws.revisions(t.id)).toHaveLength(2);

    // The reworked version gets its own HQ file, not the one of the earlier plan.
    await t.use(v2);
    const { final } = await t.ws.revision(t.id, v2);
    expect(await t.text(final!.path!)).toBe("final:v2 bis");
    expect(await t.text(before.final!.path!)).toBe("final:v2");
    expect(await t.state()).toMatchObject({ inUseRevisionId: v2 });
  });

  it.each([
    ["the render fails", { before: (title: string) => { if (title === "bad") throw new Error("FFmpeg"); } }, "failed"],
    ["QA fails", { failQa: (title: string) => title === "bad" }, "qa_failed"],
  ])("keeps the previous plan and preview when %s", async (_case, engine, code) => {
    useEngine(engine);
    const t = await setup();
    const v1 = await t.version("v1");
    const before = await t.ws.revision(t.id, v1);
    const { job } = await t.rework("bad");
    expect((await runOne(t.ws, job)).error?.code).toBe(code);
    expect(await t.ws.revision(t.id, v1)).toEqual(before);
    expect(await t.text(before.preview!.path!)).toBe("preview:v1");
    expect((await t.state()).status).toBe("ready");
    // The version is free again.
    const again = await t.rework("good");
    expect((await runOne(t.ws, again.job)).status).toBe("completed");
    expect((await t.ws.revision(t.id, v1)).editPlan?.title).toBe("good");
  });

  it("is refused for a version in use or pending, and for a content without versions", async () => {
    useEngine();
    const t = await setup();
    await expect(t.rework("v1")).rejects.toMatchObject({ code: "invalid" });
    const v1 = await t.version("v1");
    const { job } = await useRevision(t.ws, t.id, v1);
    await expect(t.rework("bis")).rejects.toMatchObject({ code: "version_in_use", message: expect.stringContaining("Crea otra versión") });
    await runOne(t.ws, job!);
    expect((await t.state()).inUseRevisionId).toBe(v1);
    await expect(t.rework("bis")).rejects.toMatchObject({ code: "version_in_use" });
    expect((await t.ws.jobs()).filter(({ type }) => type === "render_preview")).toHaveLength(1);
  });

  it("returns the running job to a double submit and a new job to a later rework", async () => {
    const renders = useEngine();
    const t = await setup();
    await t.version("v1");
    const [first, second] = await Promise.all([t.rework("bis"), t.rework("bis")]);
    expect(second.job.id).toBe(first.job.id);
    await expect(t.rework("other")).rejects.toMatchObject({ code: "content_rendering" });
    await runOne(t.ws, first.job);
    const later = await t.rework("bis");
    expect(later.job.id).not.toBe(first.job.id);
    expect((await runOne(t.ws, later.job)).status).toBe("completed");
    expect(renders).toEqual(["preview:v1", "preview:bis", "preview:bis"]);
  });

  it("does not let the retry of an old rework undo a newer one", async () => {
    let broken = true;
    useEngine({ before: (title) => { if (title === "old" && broken) throw new Error("FFmpeg"); } });
    const t = await setup();
    const v1 = await t.version("v1");
    const old = await t.rework("old");
    await runOne(t.ws, old.job);
    await runOne(t.ws, (await t.rework("newer")).job);
    broken = false;
    await expect(retryLocalJob(t.ws, old.job.id)).rejects.toMatchObject({ code: "stale_revision" });
    expect((await t.ws.revision(t.id, v1)).editPlan?.title).toBe("newer");
    expect((await t.state()).status).toBe("ready");
  });

  it("sends the new video to the panel although its name and size are the same", async () => {
    useEngine();
    const t = await setup();
    const panel = await mkdtemp(join(tmpdir(), "mos-panel-"));
    await mkdir(join(panel, "media"));
    process.env.MOS_PANEL_DIR = panel;
    const v1 = await t.version("v1");
    const shown = async () => {
      const card = (await buildPanelSnapshot(t.ws, { focusContentId: t.id })).contents[0]!;
      return { card, video: (await readFile(join(panel, card.videoFile!), "utf8")).replace(/\.+$/, "") };
    };
    expect((await shown()).video).toBe("preview:v1");
    await runOne(t.ws, (await t.rework("bis")).job);
    const { card, video } = await shown();
    expect(video).toBe("preview:bis");
    expect(card).toMatchObject({ revision: 1, revisionId: v1 });
    expect(card.inUseRevisionId).toBeUndefined();
    await useRevision(t.ws, t.id, v1);
    expect((await shown()).card).toMatchObject({ status: "ready", pendingUseRevisionId: v1 });
  });
});

describe("version in use", () => {
  it("changes only when the HQ file is ready, without touching the content status", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    const chosen = await useRevision(t.ws, t.id, v2);
    expect(chosen.content).toMatchObject({ status: "ready", inUseRevisionId: v1, pendingUseRevisionId: v2 });
    expect((await useRevision(t.ws, t.id, v2)).job?.id).toBe(chosen.job!.id);
    await runOne(t.ws, chosen.job!);
    const done = await t.state();
    expect(done).toMatchObject({ status: "ready", inUseRevisionId: v2 });
    expect(done.pendingUseRevisionId).toBeUndefined();

    // v1 already has its HQ file: no job, and it does not matter that it is not the current one.
    const back = await useRevision(t.ws, t.id, v1);
    expect(back.job).toBeUndefined();
    expect(back.content).toMatchObject({ currentRevisionId: v2, inUseRevisionId: v1 });
    expect(await useRevision(t.ws, t.id, v1)).toEqual(back);
  });

  it("can be an older version while a newer one renders its preview", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    const { revision, job } = await proposeRevision(t.ws, t.id, t.plan("v2"));
    const chosen = await useRevision(t.ws, t.id, v1);
    expect(chosen.content).toMatchObject({ status: "rendering", currentRevisionId: revision.id, pendingUseRevisionId: v1 });
    await runOne(t.ws, chosen.job!);
    expect(await t.state()).toMatchObject({ status: "rendering", inUseRevisionId: v1 });
    await runOne(t.ws, job);
    expect(await t.state()).toMatchObject({ status: "ready", currentRevisionId: revision.id, inUseRevisionId: v1 });
  });

  it("follows the last choice when the person changes it during the HQ render", async () => {
    let during: () => Promise<unknown> = async () => {};
    useEngine({ before: async (title, kind) => { if (kind === "final" && title === "v2") await during(); } });
    const t = await setup();
    const v1 = await t.version("v1");
    const v2 = await t.version("v2");
    const v3 = await t.version("v3");
    await t.use(v1);
    const second = await useRevision(t.ws, t.id, v2);
    during = () => useRevision(t.ws, t.id, v3);
    expect((await runOne(t.ws, second.job!)).status).toBe("completed");
    expect(await t.state()).toMatchObject({ inUseRevisionId: v1, pendingUseRevisionId: v3 });
    expect((await t.ws.revision(t.id, v2)).final?.qa?.passed).toBe(true);
    await kickRunner(t.ws);
    expect((await t.state()).inUseRevisionId).toBe(v3);
  });

  it("stays when the person goes back to it during the HQ render of another", async () => {
    let during: () => Promise<unknown> = async () => {};
    useEngine({ before: async (title, kind) => { if (kind === "final" && title === "v2") await during(); } });
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    const { job } = await useRevision(t.ws, t.id, v2);
    during = async () => expect((await useRevision(t.ws, t.id, v1)).job).toBeUndefined();
    expect((await runOne(t.ws, job!)).status).toBe("completed");
    const state = await t.state();
    expect(state.inUseRevisionId).toBe(v1);
    expect(state.pendingUseRevisionId).toBeUndefined();
  });

  it("stays when the HQ render fails, and choosing again retries it", async () => {
    let failure: "render" | "qa" | undefined = "render";
    useEngine({
      before: (title, kind) => { if (kind === "final" && title === "v2" && failure === "render") throw new Error("FFmpeg"); },
      failQa: (title, kind) => kind === "final" && title === "v2" && failure === "qa",
    });
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    const waiting = { status: "ready", inUseRevisionId: v1, pendingUseRevisionId: v2 };

    const first = await useRevision(t.ws, t.id, v2);
    expect((await runOne(t.ws, first.job!)).error).toMatchObject({ code: "failed", retryable: true });
    expect(await t.state()).toMatchObject(waiting);

    failure = "qa";
    const retried = await useRevision(t.ws, t.id, v2);
    expect(retried.job).toMatchObject({ id: first.job!.id, status: "queued" });
    expect((await runOne(t.ws, retried.job!)).error).toMatchObject({ code: "qa_failed", retryable: false });
    expect(await t.state()).toMatchObject(waiting);
    expect((await t.ws.revision(t.id, v2)).final).toBeUndefined();

    failure = undefined;
    const successor = await useRevision(t.ws, t.id, v2);
    expect(successor.job!.id).not.toBe(first.job!.id);
    expect((await useRevision(t.ws, t.id, v2)).job!.id).toBe(successor.job!.id);
    expect((await runOne(t.ws, successor.job!)).status).toBe("completed");
    expect((await t.state()).inUseRevisionId).toBe(v2);
  });

  it("tells the panel when the HQ render of the pending version stopped, and a retry changes the card", async () => {
    useEngine({ failQa: (title, kind) => kind === "final" && title === "v2" });
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    const card = async () => (await buildPanelSnapshot(t.ws, { publishMedia: false })).contents[0]!;
    const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

    const first = await useRevision(t.ws, t.id, v2);
    expect(await card()).toMatchObject({ pendingUseRevisionId: v2, highQuality: "preparing" });
    // Asking again while that render waits returns it and leaves the content as it was.
    const waiting = await t.state();
    await tick();
    const again = await useRevision(t.ws, t.id, v2);
    expect(again.job!.id).toBe(first.job!.id);
    expect(again.content).toEqual(waiting);
    expect(await t.state()).toEqual(waiting);
    expect((await runOne(t.ws, first.job!)).error).toMatchObject({ code: "qa_failed", retryable: false });
    const failed = await card();
    expect(failed).toMatchObject({ inUseRevisionId: v1, pendingUseRevisionId: v2, highQuality: "failed" });

    // The choice stays the same, but the retry shows as a newer card: the panel drops the answered decision
    // and offers the retry again if this render stops too.
    await tick();
    const retry = await useRevision(t.ws, t.id, v2);
    expect(retry.job!.id).not.toBe(first.job!.id);
    const retried = await card();
    expect(retried).toMatchObject({ pendingUseRevisionId: v2, highQuality: "preparing" });
    expect(Date.parse(retried.updatedAt)).toBeGreaterThan(Date.parse(failed.updatedAt));
    await runOne(t.ws, retry.job!);
    expect(await card()).toMatchObject({ highQuality: "failed" });
  });

  it("renders the HQ file again when the stored one is missing or changed", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const path = (await t.ws.revision(t.id, v1)).final!.path!;
    await writeFile(t.ws.p(path), "damaged");
    const repair = await useRevision(t.ws, t.id, v1);
    expect(repair.content.inUseRevisionId).toBe(v1);
    expect((await runOne(t.ws, repair.job!)).status).toBe("completed");
    expect(await t.text((await t.ws.revision(t.id, v1)).final!.path!)).toBe("final:v1");
    expect(await useRevision(t.ws, t.id, v1)).toMatchObject({ job: undefined, content: { inUseRevisionId: v1 } });
  });

  it("refuses a version whose reviewed preview changed on disk", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await writeFile(t.ws.p((await t.ws.revision(t.id, v1)).preview!.path!), "other video");
    await expect(useRevision(t.ws, t.id, v1)).rejects.toMatchObject({ code: "render_input_changed" });
    expect((await t.state()).pendingUseRevisionId).toBeUndefined();
    expect((await t.ws.jobs()).filter(({ type }) => type === "render_final")).toEqual([]);
  });

  it.each(["chosen now", "queued before jobs carried their inputs"])("never receives an HQ file of the plan it had before a rework (job %s)", async (origin) => {
    let during: () => Promise<unknown> = async () => {};
    useEngine({ before: async (title, kind) => { if (kind === "final" && title === "v2") await during(); } });
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const v2 = await t.version("v2");
    const chosen = await useRevision(t.ws, t.id, v2);
    const job = origin === "chosen now" ? chosen.job
      : (await t.ws.createJob({ type: "render_final", input: { contentId: t.id, revisionId: v2 }, idempotencyKey: `render_final:${v2}` })).job;
    during = async () => {
      // The person goes back to v1 and v2 gets other inputs, as a rework finished elsewhere would leave it.
      await useRevision(t.ws, t.id, v1);
      const inputs = (await t.ws.revision(t.id, v2)).renderInputs!;
      await t.ws.updateRevision(t.id, v2, (r) => ({ ...r, renderInputs: { ...inputs, preferencesVersion: inputs.preferencesVersion + 1 } }));
    };
    expect((await runOne(t.ws, job!)).error).toMatchObject({ code: "stale_revision", retryable: false });
    expect((await t.ws.revision(t.id, v2)).final).toBeUndefined();
    expect((await t.state()).inUseRevisionId).toBe(v1);
  });

  it("keeps an approval without HQ file in use while the file renders", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await t.ws.updateContent(t.id, (item) => ({ ...item, inUseRevisionId: v1 }));
    const v2 = await t.version("v2");
    const chosen = await useRevision(t.ws, t.id, v1);
    expect(chosen.content.inUseRevisionId).toBe(v1);
    await runOne(t.ws, chosen.job!);
    const state = await t.state();
    expect(state).toMatchObject({ currentRevisionId: v2, inUseRevisionId: v1 });
    expect(state.pendingUseRevisionId).toBeUndefined();
    expect((await t.ws.revision(t.id, v1)).final?.qa?.passed).toBe(true);
  });

  it("asks for another version when an old one has neither pinned inputs nor HQ file", async () => {
    useEngine();
    const t = await setup();
    const { revision } = await t.ws.createRevision(t.id, {});
    await t.ws.updateContent(t.id, (item) => ({ ...item, inUseRevisionId: revision.id }));
    await expect(useRevision(t.ws, t.id, revision.id)).rejects.toMatchObject({
      code: "render_inputs_missing", message: expect.stringContaining("Crea otra versión"),
    });
    const v2 = await t.version("v2");
    expect(await t.state()).toMatchObject({ currentRevisionId: v2, inUseRevisionId: revision.id });
    expect(await t.ws.revision(t.id, revision.id)).toEqual(revision);
  });
});

describe("feedback", () => {
  it("is recorded on the version in use without changing the content, and keeps the earlier text", async () => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    await t.use(v1);
    const before = await t.state();
    const send = (feedback: string) => requestChanges(t.ws, { contentId: t.id, revisionId: v1, feedback, learnRule: false });
    await send("Más corto");
    await send("Más corto");
    expect((await t.ws.revision(t.id, v1)).previousFeedback).toEqual([]);
    expect((await send("Empieza por el horno")).content).toEqual(before);
    expect(await t.ws.revision(t.id, v1)).toMatchObject({ feedback: "Empieza por el horno", previousFeedback: ["Más corto"] });
    expect(await t.state()).toEqual(before);
  });
});

describe("release of a content in rendering", () => {
  it("leaves a failed first preview as draft, and its retry renders again", async () => {
    let broken = true;
    useEngine({ before: () => { if (broken) throw new Error("FFmpeg"); } });
    const t = await setup();
    const { revision, job } = await proposeRevision(t.ws, t.id, t.plan("v1"));
    await runOne(t.ws, job);
    expect(await t.state()).toMatchObject({ status: "draft", currentRevisionId: revision.id });
    broken = false;
    const retried = await retryLocalJob(t.ws, job.id);
    expect((await t.state()).status).toBe("rendering");
    await runOne(t.ws, retried);
    expect((await t.state()).status).toBe("ready");
  });

  it.each(["cancelled", "failed"] as const)("recovers a rework that ended as %s while nothing was running", async (status) => {
    useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    const before = await t.ws.revision(t.id, v1);
    const { job } = await t.rework("bis");
    await t.ws.updateJob(job.id, { status });
    await kickRunner(t.ws);
    expect((await t.state()).status).toBe("ready");
    expect(await t.ws.revision(t.id, v1)).toEqual(before);
  });

  it("resumes an interrupted rework after a restart, and releases it when no attempts are left", async () => {
    const renders = useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    const dead = { status: "processing", claimedBy: "local-v2:123:dead" } as const;
    const resumed = await t.rework("bis");
    await t.ws.updateJob(resumed.job.id, { ...dead, attempts: 1 });
    await kickRunner(t.ws);
    expect((await t.ws.job(resumed.job.id)).status).toBe("completed");
    expect((await t.ws.revision(t.id, v1)).editPlan?.title).toBe("bis");

    const exhausted = await t.rework("ter");
    await t.ws.updateJob(exhausted.job.id, { ...dead, attempts: exhausted.job.maxAttempts });
    await kickRunner(t.ws);
    expect((await t.ws.job(exhausted.job.id)).error?.code).toBe("job_abandoned");
    expect((await t.ws.revision(t.id, v1)).editPlan?.title).toBe("bis");
    expect((await t.state()).status).toBe("ready");
    expect(renders).toEqual(["preview:v1", "preview:bis"]);
  });

  it("finishes a rework interrupted after it was recorded, without rendering again", async () => {
    const renders = useEngine();
    const t = await setup();
    const v1 = await t.version("v1");
    const { job } = await t.rework("bis");
    await runOne(t.ws, job);
    const recorded = await t.ws.revision(t.id, v1);
    // Same files as a crash between recording the version and closing the job.
    await t.ws.setContentStatus(t.id, "rendering");
    const { finishedAt: _finished, result: _result, ...open } = await t.ws.job(job.id);
    await writeFile(t.ws.p("jobs", `${job.id}.json`), JSON.stringify({ ...open, status: "processing", attempts: job.maxAttempts, claimedBy: "local-v2:123:dead" }));
    await kickRunner(t.ws);
    expect((await t.ws.job(job.id)).status).toBe("completed");
    expect((await t.state()).status).toBe("ready");
    expect(await t.ws.revision(t.id, v1)).toEqual(recorded);
    expect(renders).toHaveLength(2);
  });
});
