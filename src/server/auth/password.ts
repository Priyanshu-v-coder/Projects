import crypto from "crypto";
import { hash, verify } from "@node-rs/argon2";
import { getEnv } from "@/server/config/env";

function applyPepper(raw: string): string {
  const { passwordPepper } = getEnv();
  return crypto.createHmac("sha256", passwordPepper).update(raw).digest("hex");
}

export async function hashPassword(raw: string): Promise<string> {
  return hash(applyPepper(raw), {
    algorithm: 2, // Argon2id
    memoryCost: 19456, // 19 MiB (OWASP recommended minimum for Argon2id)
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(storedHash: string, raw: string): Promise<boolean> {
  if (!storedHash || !raw) return false;
  try {
    return await verify(storedHash, applyPepper(raw));
  } catch {
    return false;
  }
}
