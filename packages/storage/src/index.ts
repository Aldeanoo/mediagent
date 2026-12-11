import { BusinessId, SignedUrl, UploadRequestBody, UploadTicket } from "@mos/schemas";

/** Supabase free plan caps a single object at 50 MB; finals above that stay local. */
export const MAX_UPLOAD_BYTES = 50 * 1024 ** 2;
const uploadSeconds = 2 * 60 * 60; // Supabase signed upload URLs are valid for 2 h.
const downloadSeconds = 120;

export interface SupabaseStorageConfig {
  url: string;
  serviceRoleKey: string;
  bucket: string;
  fetch?: typeof fetch;
}

export class StorageInputError extends Error {}
export class StorageUpstreamError extends Error {}

function safeSegment(value: string) {
  if (!value || value === "." || value === ".." || /[/\\\u0000-\u001f\u007f]/u.test(value) || Buffer.byteLength(value) > 255) {
    throw new StorageInputError("El nombre del objeto no es válido.");
  }
  return value;
}

export function objectKey(businessId: string, kind: string, id: string, file: string): string {
  return [BusinessId.parse(businessId), safeSegment(kind), safeSegment(id), safeSegment(file)].join("/");
}

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/** Private bucket in Supabase Storage. Only the API (service role) signs; clients use short-lived URLs. */
export class SupabaseStorage {
  private base: string;
  private doFetch: typeof fetch;

  constructor(private config: SupabaseStorageConfig) {
    this.base = `${config.url.replace(/\/+$/u, "")}/storage/v1`;
    this.doFetch = config.fetch ?? fetch;
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await this.doFetch(`${this.base}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.config.serviceRoleKey}`,
        apikey: this.config.serviceRoleKey,
        "content-type": "application/json",
      },
      body: JSON.stringify(body ?? {}),
    });
    if (!res.ok) throw new StorageUpstreamError(`Supabase Storage respondió ${res.status}.`);
    return (await res.json()) as T;
  }

  async upload(businessId: string, kind: string, id: string, input: { fileName: string; sizeBytes: number; mime: string }) {
    const { fileName, sizeBytes, mime } = UploadRequestBody.parse(input);
    if (sizeBytes > MAX_UPLOAD_BYTES || !/^[\w.+-]+\/[\w.+-]+$/u.test(mime)) {
      throw new StorageInputError("El tamaño o tipo de archivo no es válido (máximo 50 MB).");
    }
    const key = objectKey(businessId, kind, id, fileName);
    const started = Date.now();
    // No x-upsert header: an existing object is never overwritten (same guarantee as If-None-Match: *).
    const { url } = await this.post<{ url: string }>(`/object/upload/sign/${this.config.bucket}/${encodeKey(key)}`, {});
    return UploadTicket.parse({
      objectKey: key,
      uploadUrl: `${this.base}${url}`,
      expiresAt: new Date(started + uploadSeconds * 1000).toISOString(),
    });
  }

  async deliverableUrl(businessId: string, id: string, key?: string) {
    if (!key) return SignedUrl.parse({ location: "local" });
    const file = key.split("/").at(-1) ?? "";
    if (key !== objectKey(businessId, "deliverable", id, file)) {
      throw new StorageInputError("La clave del entregable no coincide con su negocio.");
    }
    return this.signedGet(key);
  }

  async signedGet(key: string, seconds = downloadSeconds) {
    const started = Date.now();
    const { signedURL } = await this.post<{ signedURL: string }>(
      `/object/sign/${this.config.bucket}/${encodeKey(key)}`,
      { expiresIn: seconds },
    );
    return SignedUrl.parse({
      location: "remote",
      url: `${this.base}${signedURL}`,
      expiresAt: new Date(started + seconds * 1000).toISOString(),
    });
  }
}

export function storageFromEnv(env: NodeJS.ProcessEnv) {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey } = env;
  const bucket = env.SUPABASE_STORAGE_BUCKET || "marketing-os";
  if (!url || !serviceRoleKey) return undefined;
  return new SupabaseStorage({ url, serviceRoleKey, bucket });
}
