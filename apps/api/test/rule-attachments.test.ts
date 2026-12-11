import {
  API_ROUTES,
  BusinessBundle,
  RuleAttachment,
  SignedUrl,
  StyleRule,
  UploadTicket,
} from "@mos/schemas";
import { ObjectStorage } from "@mos/storage";
import { expect, test } from "vitest";
import { createApp } from "../src/app.ts";
import { MemoryRepo } from "../src/memory-repo.ts";

const user = "rules-user";
const otherUser = "other-user";
const startAt = Date.parse("2026-12-11T10:00:00.000Z");

// Valid minimal 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex"
);

function setup() {
  let now = startAt;
  const objects = new Map<string, Buffer>();
  const storage = new ObjectStorage(
    {
      presignPut: async (key) => ({
        url: `https://storage.example/put/${encodeURIComponent(key)}`,
        expiresAt: new Date(now + 120_000).toISOString(),
      }),
      presignGet: async (key, seconds) => ({
        url: `https://storage.example/get/${encodeURIComponent(key)}`,
        expiresAt: new Date(now + seconds * 1000).toISOString(),
      }),
      head: async (key) => (objects.has(key) ? { sizeBytes: objects.get(key)!.length } : null),
      delete: async (key) => {
        objects.delete(key);
      },
    },
    async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const key = decodeURIComponent(url.split("/get/")[1] ?? "");
      const buf = objects.get(key);
      if (!buf) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(buf), { status: 200 });
    }
  );
  const repo = new MemoryRepo(() => now);
  const app = createApp({
    repo,
    storage,
    verifyUser: async (token) => ([user, otherUser].includes(token) ? token : null),
  });
  const request = (method: string, url: string, body?: unknown, token = user) =>
    app.request(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  return { repo, objects, request, jump: (ms: number) => { now += ms; } };
}

test("rule image attachment lifecycle: upload ticket, confirm after PUT, signed URL, edit caption/kind, delete", async () => {
  const { objects, request } = setup();
  const createdRes = await request("POST", API_ROUTES.createBusiness.path, {
    business: { name: "Fuoco Lento", slug: "fuoco-lento" },
  });
  expect(createdRes.status).toBe(201);
  const { business } = BusinessBundle.parse(await createdRes.json());

  const ruleRes = await request("POST", `/v1/businesses/${business.id}/rules`, {
    text: "Abrir siempre con la pala entrando al horno.",
    scope: "video",
  });
  expect(ruleRes.status).toBe(201);
  const rule = StyleRule.parse(await ruleRes.json());
  expect(rule.attachments).toEqual([]);

  // Reject oversized (>10 MB)
  const tooBig = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/upload`, {
    fileName: "huge.png",
    sizeBytes: 11 * 1024 * 1024,
    mime: "image/png",
  });
  expect(tooBig.status).toBe(400);

  // Reject unsupported extension/mime mismatch
  const badExt = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/upload`, {
    fileName: "script.svg",
    sizeBytes: 100,
    mime: "image/png",
  });
  expect(badExt.status).toBe(415);

  // Request valid signed upload ticket
  const ticketRes = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/upload`, {
    fileName: "horno-ok.png",
    sizeBytes: TINY_PNG.length,
    mime: "image/png",
    kind: "do",
    caption: "Encuadre ideal de la pala",
  });
  expect(ticketRes.status).toBe(200);
  const ticket = UploadTicket.parse(await ticketRes.json());

  // Complete before PUT -> 409 upload_incomplete
  const incomplete = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/complete`, {
    objectKey: ticket.objectKey,
  });
  expect(incomplete.status).toBe(409);

  // Simulate corrupt bytes uploaded -> 422 invalid_image
  objects.set(ticket.objectKey, Buffer.alloc(TINY_PNG.length, 0x41));
  const invalidImg = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/complete`, {
    objectKey: ticket.objectKey,
  });
  expect(invalidImg.status).toBe(422);

  // Upload real PNG bytes and confirm
  objects.set(ticket.objectKey, TINY_PNG);
  const completeRes = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/complete`, {
    objectKey: ticket.objectKey,
  });
  expect(completeRes.status).toBe(200);
  const attachment = RuleAttachment.parse(await completeRes.json());
  expect(attachment.kind).toBe("do");
  expect(attachment.caption).toBe("Encuadre ideal de la pala");
  expect(attachment.width).toBe(1);
  expect(attachment.height).toBe(1);
  expect(attachment.objectKey).toBe(ticket.objectKey);

  // Idempotent second complete returns same attachment
  const retryRes = await request("POST", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/complete`, {
    objectKey: ticket.objectKey,
  });
  expect(retryRes.status).toBe(200);
  expect(RuleAttachment.parse(await retryRes.json()).id).toBe(attachment.id);

  // Signed GET URL works for owner, 404 for another user
  const urlRes = await request("GET", `/v1/businesses/${business.id}/rules/${rule.id}/attachments/${attachment.id}/url`);
  expect(urlRes.status).toBe(200);
  const signed = SignedUrl.parse(await urlRes.json());
  expect(signed.location).toBe("remote");

  const forbiddenUrl = await request(
    "GET",
    `/v1/businesses/${business.id}/rules/${rule.id}/attachments/${attachment.id}/url`,
    undefined,
    otherUser
  );
  expect(forbiddenUrl.status).toBe(404);

  // Edit caption and kind
  const patchRes = await request(
    "PATCH",
    `/v1/businesses/${business.id}/rules/${rule.id}/attachments/${attachment.id}`,
    { kind: "reference", caption: "Referencia de iluminación cálida" }
  );
  expect(patchRes.status).toBe(200);
  const patched = RuleAttachment.parse(await patchRes.json());
  expect(patched.kind).toBe("reference");
  expect(patched.caption).toBe("Referencia de iluminación cálida");

  // Delete attachment
  const delRes = await request(
    "DELETE",
    `/v1/businesses/${business.id}/rules/${rule.id}/attachments/${attachment.id}`
  );
  expect(delRes.status).toBe(200);
  const updatedRule = StyleRule.parse(await delRes.json());
  expect(updatedRule.attachments).toEqual([]);
});
