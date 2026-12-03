import { z } from "zod";

export const NICKNAME_MAX_LENGTH = 24;

// Any C0/C1 control character, DEL, or Unicode line/paragraph separator.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u;

export interface NicknameValidatorOptions {
  /** Optional blocklist. Matched case-insensitively against the whole trimmed nickname.
   *  Not a comprehensive safety mechanism. */
  readonly blocklist?: readonly string[];
}

/**
 * Nickname validator as a Zod schema: trims, then requires 1 to 24 characters
 * (counted as Unicode code points) with no control characters, and rejects
 * blocklist matches when a blocklist is supplied. Output is the trimmed nickname.
 * Nicknames are plain text; clients render them as text nodes.
 */
export function nicknameValidator(opts: NicknameValidatorOptions = {}) {
  const blocked = new Set((opts.blocklist ?? []).map((w) => w.trim().toLowerCase()));
  return z
    .string()
    .max(256) // cheap pre-bound before trim/code-point counting
    .transform((s) => s.trim())
    .refine((s) => s.length > 0, { message: "Nickname must not be empty" })
    .refine((s) => Array.from(s).length <= NICKNAME_MAX_LENGTH, {
      message: `Nickname must be at most ${NICKNAME_MAX_LENGTH} characters`,
    })
    .refine((s) => !CONTROL_CHARS.test(s), {
      message: "Nickname must not contain control characters",
    })
    .refine((s) => !blocked.has(s.toLowerCase()), { message: "Nickname is not allowed" });
}

/** Default validator (no blocklist), used by the `setNickname` command schema. */
export const NicknameSchema = nicknameValidator();

export type NicknameValidationResult =
  | { readonly ok: true; readonly nickname: string }
  | { readonly ok: false; readonly message: string };

/** Pure helper for the reducer / local fallback. */
export function validateNickname(
  raw: string,
  opts: NicknameValidatorOptions = {},
): NicknameValidationResult {
  const r = nicknameValidator(opts).safeParse(raw);
  return r.success
    ? { ok: true, nickname: r.data }
    : { ok: false, message: r.error.issues[0]?.message ?? "Invalid nickname" };
}
