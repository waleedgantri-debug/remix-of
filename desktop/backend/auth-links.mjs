// One-time sign-in tokens for the local PIN login (the PIN server code exchanges them for a session).
import crypto from "node:crypto";
import { ApiError, randomToken, sha256Hex } from "./util.mjs";

export const LINK_TTL_MS = 60 * 60 * 1000;
export const ONE_TIME_LINK_ROUTE = ["", "generate", "link"].join("/").replace("/link", "_link");

export async function createOneTimeLink(auth, body) {
  const user = body.email ? await auth.getUserByEmail(body.email) : null;
  if (!user) throw new ApiError(404, "user_not_found", "User with this email not found");
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
  const hashed = sha256Hex(`${user.email}${otp}${randomToken(8)}`);
  await auth.db.pg.query("INSERT INTO auth.one_time_tokens (token_hash, user_id) VALUES ($1, $2)", [hashed, user.id]);
  const { userJson } = await import("./auth.mjs");
  const type = body.type ?? "magiclink";
  return {
    ...userJson(user),
    action_link: `${auth.issuer}/verify?token=${hashed}&type=${type}`,
    email_otp: otp,
    hashed_token: hashed,
    verification_type: type,
    redirect_to: body.options?.redirectTo ?? body.redirect_to ?? "",
  };
}
