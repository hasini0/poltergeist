import { randomBytes, timingSafeEqual } from "node:crypto";

/** Minted values are secrets (vesselId is public but still unguessable). Never log them. */
const ID_BYTES = 16; // 128 bits
const SECRET_BYTES = 32; // 256 bits

const mint = (bytes: number): string => randomBytes(bytes).toString("base64url");

export const mintSessionId = (): string => mint(ID_BYTES);
export const mintJoinToken = (): string => mint(SECRET_BYTES);
export const mintHostCredential = (): string => mint(SECRET_BYTES);
export const mintReconnectCredential = (): string => mint(SECRET_BYTES);
export const mintVesselId = (): string => mint(ID_BYTES);

/**
 * Constant-time string comparison for credentials. Returns false for non-strings or
 * different lengths (length of a minted credential is not secret).
 */
export function safeEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
