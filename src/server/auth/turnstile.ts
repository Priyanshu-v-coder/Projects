import { getEnv } from "@/server/config/env";

export async function verifyTurnstileToken(
  token: string | undefined,
  remoteIp?: string
): Promise<boolean> {
  const env = getEnv();
  if (!env.turnstileSecretKey) {
    // Not configured (dev/test mode)
    return true;
  }
  if (!token || token.trim().length < 5) {
    return false;
  }

  try {
    const form = new URLSearchParams();
    form.set("secret", env.turnstileSecretKey);
    form.set("response", token);
    if (remoteIp) form.set("remoteip", remoteIp);

    const res = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: form,
      }
    );
    if (!res.ok) return false;
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}
