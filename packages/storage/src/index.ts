import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { BusinessId, UploadRequestBody, SignedUrl, UploadTicket } from "@mos/schemas";

export const MAX_UPLOAD_BYTES = 4 * 1024 ** 3;
const uploadSeconds = 600;
const downloadSeconds = 120;

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export class StorageInputError extends Error {}

function safeSegment(value: string) {
  if (!value || value === "." || value === ".." || /[/\\\u0000-\u001f\u007f]/u.test(value) || Buffer.byteLength(value) > 255) {
    throw new StorageInputError("El nombre del objeto no es válido.");
  }
  return value;
}

export function objectKey(businessId: string, kind: string, id: string, file: string): string {
  return [BusinessId.parse(businessId), safeSegment(kind), safeSegment(id), safeSegment(file)].join("/");
}

export class R2Storage {
  private client: S3Client;

  constructor(private config: R2Config) {
    this.client = new S3Client({
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      region: "auto",
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async upload(businessId: string, kind: string, id: string, input: { fileName: string; sizeBytes: number; mime: string }) {
    const { fileName, sizeBytes, mime } = UploadRequestBody.parse(input);
    if (sizeBytes > MAX_UPLOAD_BYTES || !/^[\w.+-]+\/[\w.+-]+$/u.test(mime)) {
      throw new StorageInputError("El tamaño o tipo de archivo no es válido.");
    }
    const r2Key = objectKey(businessId, kind, id, fileName);
    const started = Date.now();
    const uploadUrl = await getSignedUrl(this.client, new PutObjectCommand({
      Bucket: this.config.bucket, Key: r2Key, ContentType: mime, ContentLength: sizeBytes, IfNoneMatch: "*",
    }), {
      expiresIn: uploadSeconds,
      signableHeaders: new Set(["content-type", "content-length", "if-none-match"]),
    });
    return UploadTicket.parse({ r2Key, uploadUrl, expiresAt: new Date(started + uploadSeconds * 1000).toISOString() });
  }

  async deliverableUrl(businessId: string, id: string, r2Key?: string) {
    if (!r2Key) return SignedUrl.parse({ location: "local" });
    const kind = "deliverable";
    const file = r2Key.split("/").at(-1) ?? "";
    if (r2Key !== objectKey(businessId, kind, id, file)) {
      throw new StorageInputError("La clave del entregable no coincide con su negocio.");
    }
    const started = Date.now();
    const url = await getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.config.bucket, Key: r2Key }), {
      expiresIn: downloadSeconds,
    });
    return SignedUrl.parse({ location: "remote", url, expiresAt: new Date(started + downloadSeconds * 1000).toISOString() });
  }
}

export function storageFromEnv(env: NodeJS.ProcessEnv) {
  const { R2_ACCOUNT_ID: accountId, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey, R2_BUCKET: bucket } = env;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return undefined;
  return new R2Storage({ accountId, accessKeyId, secretAccessKey, bucket });
}

