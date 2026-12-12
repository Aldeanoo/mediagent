import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WhisperWorkerClient } from "../src/whisper-client.ts";

const workerDir = fileURLToPath(new URL("../../../workers/local/python/", import.meta.url));
const assetId = "ast_" + "0".repeat(26);

const fakeServerScript = `
import os, sys
from pathlib import Path
from mos_worker.whisper_server import ModelCache, Server, protocol_stream

class Word:
    def __init__(self, text):
        self.start = 0.1
        self.end = 0.5
        self.word = text
        self.probability = 0.99

class Segment:
    def __init__(self, text):
        self.start = 0.1
        self.end = 0.5
        self.text = text
        self.words = [Word(text)]

class Info:
    language = "it"
    duration = 1.0

class FakePipeline:
    def __init__(self, key):
        self.key = key

    def transcribe(self, source, language=None, **kwargs):
        crash_flag = os.environ.get("FAKE_CRASH_ONCE_FILE")
        if crash_flag and not Path(crash_flag).exists():
            Path(crash_flag).write_text("crashed")
            os._exit(42)
        if os.environ.get("FAKE_CUDA_FAIL") == "1" and self.key[1] == "cuda":
            raise RuntimeError("simulated cuda failure")
        print("stdout noise that must not corrupt JSON protocol")
        return [Segment(f"{self.key[0]}:{self.key[1]}:{Path(source).name}")], Info()

sys.stdin.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")
writer = protocol_stream()
vram_delta = int(os.environ.get("FAKE_VRAM_DELTA_MB", "0"))
gpu_calls = [0]
def fake_gpu():
    gpu_calls[0] += 1
    if gpu_calls[0] == 1:
        return (1000, 8192)
    return (1000 + vram_delta, 8192)

cache = ModelCache(factory=lambda m, d, c: FakePipeline((m, d, c)),
                   max_models=int(os.environ.get("MOS_WHISPER_MAX_MODELS", "1")),
                   gpu=fake_gpu)
Server(sys.stdin, writer, cache=cache, cuda_count=lambda: 1, gpu=fake_gpu).serve()
writer.flush()
`;

// These tests spawn and stop real Python processes, sometimes more than once per case.
describe("WhisperWorkerClient persistent process lifecycle", { timeout: 30_000 }, () => {
  let tmp: string;
  let clipPath: string;
  let scriptPath: string;

  beforeAll(async () => {
    tmp = await mkdtemp(join(tmpdir(), "mos-whisper-client-"));
    clipPath = join(tmp, "sample.mov");
    scriptPath = join(tmp, "fake_server.py");
    await writeFile(clipPath, "fake-audio-data");
    await writeFile(scriptPath, fakeServerScript, "utf8");
  });

  afterAll(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  function makeClient(extra: ConstructorParameters<typeof WhisperWorkerClient>[0] = {}) {
    return new WhisperWorkerClient({
      args: ["-B", scriptPath],
      cwd: workerDir,
      maxJobs: 25,
      maxRssMb: 0,
      maxVramMb: 0,
      ...extra,
      env: { PYTHONPATH: workerDir, ...extra.env },
    });
  }

  it("lazy-loads once, reuses across sequential clips, reports progress, and shuts down cleanly", async () => {
    const client = makeClient();
    try {
      expect(client.getStats().spawns).toBe(0);
      const progress: number[] = [];
      for (let i = 0; i < 3; i++) {
        const res = await client.transcribe(
          { input: clipPath, assetId, language: "it", model: "large-v3" },
          { onProgress: (p) => progress.push(p) },
        ) as { words: Array<{ text: string }> };
        expect(res.words[0]?.text).toBe("large-v3:cuda:sample.mov");
      }
      const stats = client.getStats();
      expect(stats.spawns).toBe(1);
      expect(stats.totalJobs).toBe(3);
      expect(stats.totalLoads).toBe(1);
      expect(stats.activePid).toBeTypeOf("number");
      expect(progress[0]).toBe(0);
      expect(progress.at(-1)).toBe(1);
    } finally {
      await client.shutdown();
    }
    expect(client.getStats().activePid).toBeNull();
  });

  it("recycles worker after maxJobs and spawns a fresh PID on the next job", async () => {
    const client = makeClient({ maxJobs: 2 });
    try {
      await client.transcribe({ input: clipPath, assetId, model: "small" });
      const firstPid = client.getStats().activePid;
      expect(firstPid).toBeTypeOf("number");
      await client.transcribe({ input: clipPath, assetId, model: "small" });
      expect(client.getStats().recycles).toBe(1);
      expect(client.getStats().activePid).toBeNull();
      await client.transcribe({ input: clipPath, assetId, model: "small" });
      expect(client.getStats().spawns).toBe(2);
      expect(client.getStats().activePid).not.toBe(firstPid);
    } finally {
      await client.shutdown();
    }
  });

  it("recycles worker when RSS or VRAM threshold is exceeded", async () => {
    const rssClient = makeClient({ maxRssMb: 1 });
    try {
      await rssClient.transcribe({ input: clipPath, assetId, model: "small" });
      expect(rssClient.getStats().recycles).toBe(1);
      expect(rssClient.getStats().activePid).toBeNull();
    } finally {
      await rssClient.shutdown();
    }

    const vramClient = makeClient({ maxVramMb: 500, env: { FAKE_VRAM_DELTA_MB: "700" } });
    try {
      await vramClient.transcribe({ input: clipPath, assetId, model: "small" });
      expect(vramClient.getStats().recycles).toBe(1);
      expect(vramClient.getStats().activePid).toBeNull();
    } finally {
      await vramClient.shutdown();
    }
  });

  it("automatically restarts and retries once after an unexpected crash", async () => {
    const crashFlag = join(tmp, "crash-once.flag");
    const client = makeClient({ env: { FAKE_CRASH_ONCE_FILE: crashFlag } });
    try {
      const res = await client.transcribe({ input: clipPath, assetId, model: "small" }) as { words: Array<{ text: string }> };
      expect(res.words[0]?.text).toBe("small:cuda:sample.mov");
      const stats = client.getStats();
      expect(stats.restarts).toBe(1);
      expect(stats.spawns).toBe(2);
      expect(stats.totalJobs).toBe(1);
    } finally {
      await client.shutdown();
    }
  });

  it("falls back from CUDA to CPU int8 seamlessly", async () => {
    const client = makeClient({ env: { FAKE_CUDA_FAIL: "1" } });
    try {
      const res = await client.transcribe({ input: clipPath, assetId, model: "small" }) as { words: Array<{ text: string }> };
      expect(res.words[0]?.text).toBe("small:cpu:sample.mov");
      expect(client.getStats().lastServerStats?.lastDevice).toBe("cpu");
    } finally {
      await client.shutdown();
    }
  });
});
