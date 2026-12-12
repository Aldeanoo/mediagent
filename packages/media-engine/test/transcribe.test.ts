import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runPython: vi.fn(),
  getDefaultWhisperClient: vi.fn(),
}));

vi.mock("../src/python-worker.ts", () => ({ runPython: mocks.runPython }));
vi.mock("../src/whisper-client.ts", () => ({ getDefaultWhisperClient: mocks.getDefaultWhisperClient }));

import { transcribe } from "../src/transcribe.ts";

const clip = resolve("clip.mov");

describe("transcription escape hatch", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("uses one-shot Python when MOS_WHISPER_PERSISTENT=0", async () => {
    vi.stubEnv("MOS_WHISPER_PERSISTENT", "0");
    mocks.runPython.mockResolvedValue(JSON.stringify({
      assetId: "ast_00000000000000000000000000",
      language: "it",
      model: "small",
      words: [],
      segments: [],
      createdAt: "2026-01-01T00:00:00.000Z",
    }));
    try {
      const result = await transcribe({ id: "ast_00000000000000000000000000", originalPath: clip } as never,
        { language: "it", model: "small" } as never);
      expect(result).toMatchObject({ assetId: "ast_00000000000000000000000000", language: "it", model: "small" });
      expect(mocks.runPython).toHaveBeenCalledWith(
        ["transcribe", "--input", clip, "--asset-id", "ast_00000000000000000000000000", "--out", "-", "--language", "it", "--model", "small"],
        expect.any(Object),
      );
      expect(mocks.getDefaultWhisperClient).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
