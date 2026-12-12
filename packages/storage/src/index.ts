import { BusinessId, MAX_UPLOAD_BYTES, MAX_VERSION_UPLOAD_BYTES, UploadRequestBody, SignedUrl, UploadTicket, versionStorageLimitIssue } from "@mos/schemas";
import type { SupabaseClient } from "@supabase/supabase-js";

export { MAX_UPLOAD_BYTES, MAX_VERSION_UPLOAD_BYTES };
/** No ticket allows a larger object: only version uploads (and their published files) reach it. */
const MAX_OBJECT_BYTES = MAX_VERSION_UPLOAD_BYTES;
const BYTES_PER_MB = 1_000_000;
const downloadSeconds = 120;

interface SignedObject {
  url: string;
  expiresAt: string;
}

export interface StorageProvider {
  presignPut(key: string): Promise<SignedObject>;
  presignGet(key: string, seconds: number): Promise<SignedObject>;
  head(key: string): Promise<{ sizeBytes: number } | null>;
  delete(key: string): Promise<void>;
}

export class StorageInputError extends Error {}
export class StorageUnavailable extends Error {}

function safeSegment(value: string) {
  if (!value || value === "." || value === ".." || /[/\\\u0000-\u001f\u007f]/u.test(value) || Buffer.byteLength(value) > 255) {
    throw new StorageInputError("El nombre del objeto no es válido.");
  }
  return value;
}

/** Build a business-scoped object key from validated path components. */
export function objectKey(businessId: string, kind: string, id: string, file: string): string {
  return [BusinessId.parse(businessId), safeSegment(kind), safeSegment(id), safeSegment(file)].join("/");
}

const expiration = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const unavailable = () => new StorageUnavailable("El almacenamiento remoto no está disponible.");

export class SupabaseStorageProvider implements StorageProvider {
  private bucket: ReturnType<SupabaseClient["storage"]["from"]>;

  constructor(client: SupabaseClient, bucket = "marketing-os") {
    this.bucket = client.storage.from(bucket);
  }

  async presignPut(key: string) {
    const expiresAt = expiration(7200);
    const result = await this.bucket.createSignedUploadUrl(key, { upsert: false });
    if (result.error) throw unavailable();
    return { url: result.data.signedUrl, expiresAt };
  }

  async presignGet(key: string, seconds: number) {
    const expiresAt = expiration(seconds);
    const result = await this.bucket.createSignedUrl(key, seconds);
    if (result.error) throw unavailable();
    return { url: result.data.signedUrl, expiresAt };
  }

  async head(key: string) {
    const result = await this.bucket.info(key);
    if (result.error) {
      // Storage can return a REST 400 wrapper with a 404 in the storage payload.
      const error = result.error as { status?: number | string; statusCode?: number | string; message: string };
      if (Number(error.statusCode ?? error.status) === 404 || /^object not found$/i.test(error.message)) return null;
      throw unavailable();
    }
    const sizeBytes = result.data.size;
    if (typeof sizeBytes !== "number") throw unavailable();
    return { sizeBytes };
  }

  async delete(key: string) {
    const result = await this.bucket.remove([key]);
    if (result.error) throw unavailable();
  }
}

/** Apply Marketing OS object naming, upload limits, and signed URL policies to a provider. */
export class ObjectStorage {
  readonly versionUploadMaxBytes: number;

  constructor(private provider: StorageProvider, private request: typeof fetch = fetch,
    maxObjectMB = process.env.MOS_STORAGE_MAX_OBJECT_MB) {
    const bytes = Math.floor(Number(maxObjectMB?.trim() || 50) * BYTES_PER_MB);
    if (!Number.isSafeInteger(bytes) || bytes < 1) {
      throw new Error("MOS_STORAGE_MAX_OBJECT_MB debe ser un tamaño positivo en MB.");
    }
    this.versionUploadMaxBytes = Math.min(bytes, MAX_OBJECT_BYTES);
  }

  /** `maxBytes` raises the 50 MB limit for a version upload, up to `MAX_VERSION_UPLOAD_BYTES`. */
  async upload(businessId: string, kind: string, id: string, input: { fileName: string; sizeBytes: number; mime: string },
    options: { maxBytes?: number; versionUpload?: boolean } = {}) {
    const { fileName, sizeBytes, mime } = UploadRequestBody.parse(input);
    const maxBytes = Math.min(options.maxBytes ?? MAX_UPLOAD_BYTES, MAX_OBJECT_BYTES);
    if (options.versionUpload && sizeBytes > this.versionUploadMaxBytes) {
      throw new StorageInputError(versionStorageLimitIssue(this.versionUploadMaxBytes).message);
    }
    if (sizeBytes > maxBytes) {
      throw new StorageInputError(maxBytes > MAX_UPLOAD_BYTES ? "El vídeo supera 500 MB."
        : "El archivo supera el límite de 50 MB y debe quedarse en el espacio de trabajo local.");
    }
    if (!/^[\w.+-]+\/[\w.+-]+$/u.test(mime)) throw new StorageInputError("El tipo de archivo no es válido.");
    const key = objectKey(businessId, kind, id, fileName);
    const signed = await this.provider.presignPut(key);
    return UploadTicket.parse({ objectKey: key, uploadUrl: signed.url, expiresAt: signed.expiresAt });
  }

  async signedUrl(businessId: string, kind: string, id: string, file: string) {
    const key = objectKey(businessId, kind, id, file);
    const object = await this.provider.head(key);
    if (!object || object.sizeBytes > MAX_OBJECT_BYTES) return SignedUrl.parse({ location: "local" });
    return SignedUrl.parse({ location: "remote", ...await this.provider.presignGet(key, downloadSeconds) });
  }

  /** Deletes a business-scoped object; deleting one that does not exist is not an error. */
  async remove(businessId: string, kind: string, id: string, file: string) {
    await this.provider.delete(objectKey(businessId, kind, id, file));
  }

  async objectSize(businessId: string, kind: string, id: string, file: string) {
    return (await this.provider.head(objectKey(businessId, kind, id, file)))?.sizeBytes ?? null;
  }

  /** `timeoutMs` bounds the whole read, body included; a 500 MB version needs more than the default minute. */
  async readObject(businessId: string, kind: string, id: string, file: string, options: { timeoutMs?: number } = {}) {
    const key = objectKey(businessId, kind, id, file);
    const timeoutMs = options.timeoutMs ?? 60_000;
    const signed = await this.provider.presignGet(key, Math.max(downloadSeconds, Math.ceil(timeoutMs / 1000)));
    const response = await this.request(signed.url, { signal: AbortSignal.timeout(timeoutMs), redirect: "error" }).catch(() => {
      throw unavailable();
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw unavailable();
    }
    return response.body;
  }

  async deliverableUrl(businessId: string, id: string, key?: string) {
    if (!key) return SignedUrl.parse({ location: "local" });
    const kind = "deliverable";
    const file = key.split("/").at(-1) ?? "";
    if (key !== objectKey(businessId, kind, id, file)) {
      throw new StorageInputError("La clave del entregable no coincide con su negocio.");
    }
    return this.signedUrl(businessId, kind, id, file);
  }
}
