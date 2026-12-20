import crypto from "crypto";
import { NextResponse } from "next/server";
import { authErrorResponse, requireRoleAuth } from "@/server/auth/guards";
import { getStorageAdapter } from "@/server/services/storage";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

function detectImageExtension(
  buf: Buffer
): { ext: "png" | "jpg" | "webp"; mime: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: "png", mime: "image/png" };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { ext: "webp", mime: "image/webp" };
  }
  return null;
}

export async function POST(req: Request) {
  try {
    await requireRoleAuth(req, "admin");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Image file required" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: "Max file size is 2MB" }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const detected = detectImageExtension(buf);
    if (!detected) {
      return NextResponse.json(
        { error: "Only valid PNG, JPEG, or WebP images are allowed" },
        { status: 400 }
      );
    }

    const storage = getStorageAdapter();
    const key = `${crypto.randomUUID()}.${detected.ext}`;
    const stored = await storage.putObject({
      key,
      body: buf,
      contentType: detected.mime,
    });

    return NextResponse.json(
      { url: stored.url, key: stored.key, provider: stored.provider },
      { status: 201 }
    );
  } catch (err) {
    return authErrorResponse(err);
  }
}
