import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getEnv } from "@/server/config/env";

export interface StoredObject {
  key: string;
  url: string;
  provider: "s3" | "local";
}

export interface StorageAdapter {
  putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredObject>;
  deleteObject(key: string): Promise<void>;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function sha256HexBuf(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function buildAwsSigV4Headers(params: {
  method: "PUT" | "DELETE";
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  body: Buffer;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256HexBuf(params.body);

  const canonicalHeadersList: Array<[string, string]> = [
    ["host", params.url.host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (params.contentType) {
    canonicalHeadersList.push(["content-type", params.contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList
    .map(([k, v]) => `${k}:${v}\n`)
    .join("");
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(";");

  const canonicalRequest = [
    params.method,
    params.url.pathname,
    params.url.searchParams.toString(),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const scope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256HexBuf(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto
    .createHmac("sha256", kSigning)
    .update(stringToSign)
    .digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
  };
  if (params.contentType) {
    headers["Content-Type"] = params.contentType;
  }
  return headers;
}

export class S3StorageAdapter implements StorageAdapter {
  private endpoint: string;
  private region: string;
  private bucket: string;
  private accessKeyId: string;
  private secretAccessKey: string;
  private publicBaseUrl: string;

  constructor(cfg: {
    endpoint: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    publicBaseUrl?: string;
  }) {
    this.endpoint = cfg.endpoint.replace(/\/$/, "");
    this.region = cfg.region || "auto";
    this.bucket = cfg.bucket;
    this.accessKeyId = cfg.accessKeyId;
    this.secretAccessKey = cfg.secretAccessKey;
    this.publicBaseUrl = (cfg.publicBaseUrl || `${this.endpoint}/${this.bucket}`).replace(
      /\/$/,
      ""
    );
  }

  private buildObjectUrl(key: string): URL {
    const cleanKey = key.replace(/^\/+/, "");
    return new URL(`${this.endpoint}/${this.bucket}/${cleanKey}`);
  }

  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredObject> {
    const url = this.buildObjectUrl(params.key);
    const headers = buildAwsSigV4Headers({
      method: "PUT",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      body: params.body,
      contentType: params.contentType,
    });

    const res = await fetch(url.toString(), {
      method: "PUT",
      headers,
      body: new Uint8Array(params.body),
    });
    if (!res.ok) {
      throw new Error(`S3 upload failed (${res.status})`);
    }

    const cleanKey = params.key.replace(/^\/+/, "");
    return {
      key: cleanKey,
      url: `${this.publicBaseUrl}/${cleanKey}`,
      provider: "s3",
    };
  }

  async deleteObject(key: string): Promise<void> {
    const url = this.buildObjectUrl(key);
    const headers = buildAwsSigV4Headers({
      method: "DELETE",
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      body: Buffer.alloc(0),
    });
    await fetch(url.toString(), { method: "DELETE", headers });
  }
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  private baseDir: string;

  constructor(baseDir = path.join(process.cwd(), "uploads")) {
    this.baseDir = baseDir;
  }

  async putObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
  }): Promise<StoredObject> {
    const cleanKey = path.basename(params.key);
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
    fs.writeFileSync(path.join(this.baseDir, cleanKey), params.body);
    return {
      key: cleanKey,
      url: `/api/uploads/${cleanKey}`,
      provider: "local",
    };
  }

  async deleteObject(key: string): Promise<void> {
    const cleanKey = path.basename(key);
    const full = path.join(this.baseDir, cleanKey);
    if (fs.existsSync(full)) {
      fs.unlinkSync(full);
    }
  }
}

export function getStorageAdapter(): StorageAdapter {
  const env = getEnv();
  if (
    env.s3Endpoint &&
    env.s3Bucket &&
    env.s3AccessKeyId &&
    env.s3SecretAccessKey
  ) {
    return new S3StorageAdapter({
      endpoint: env.s3Endpoint,
      region: env.s3Region,
      bucket: env.s3Bucket,
      accessKeyId: env.s3AccessKeyId,
      secretAccessKey: env.s3SecretAccessKey,
      publicBaseUrl: env.s3PublicBaseUrl || undefined,
    });
  }
  return new LocalDiskStorageAdapter();
}
