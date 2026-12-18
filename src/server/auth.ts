import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import {
  Router,
  type RequestHandler,
  type Request,
  type Response,
} from "express";
import { parseCookie } from "cookie";
import { rateLimit } from "express-rate-limit";
import mongoose, { Schema } from "mongoose";
import { z } from "zod";
import { seedDemo } from "./seed.ts";

const Account = mongoose.model(
  "Account",
  new Schema({
    email: { type: String, required: true, unique: true },
    salt: { type: String, required: true },
    hash: { type: String, required: true },
    samplesPending: Boolean,
  }),
);
const Session = mongoose.model(
  "Session",
  new Schema({
    digest: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    email: { type: String, required: true },
    expires: { type: Date, required: true, expires: 0 },
  }),
);
export async function initAuth() {
  await Promise.all([Account.init(), Session.init()]);
}

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(10).max(128),
});
const lifetime = 7 * 86400 * 1000;
const secure = process.env.NODE_ENV === "production";
const cookieName = secure ? "__Host-incidentiq" : "incidentiq";
const options = { httpOnly: true, sameSite: "lax" as const, secure, path: "/" };
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function tokenOf(req: Request) {
  return parseCookie(req.headers.cookie ?? "")[cookieName];
}
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
async function revoke(req: Request) {
  const token = tokenOf(req);
  if (token) await Session.deleteOne({ digest: digest(token) });
}
async function signIn(
  req: Request,
  res: Response,
  account: {
    _id: mongoose.Types.ObjectId;
    email: string;
    samplesPending?: boolean | null;
  },
) {
  // A failed setup can resume on the next authenticated login, including
  // on standalone MongoDB, which cannot run multi-document transactions.
  if (account.samplesPending) {
    await seedDemo(String(account._id));
    await Account.updateOne(
      { _id: account._id },
      { $unset: { samplesPending: 1 } },
    );
  }
  const token = randomBytes(32).toString("hex");
  await revoke(req);
  await Session.create({
    accountId: account._id,
    email: account.email,
    digest: digest(token),
    expires: new Date(Date.now() + lifetime),
  });
  res.cookie(cookieName, token, { ...options, maxAge: lifetime });
  res.json({ email: account.email });
}

export const auth = Router();
const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many attempts. Try again in 15 minutes." },
});
auth.post("/register", limit, async (req, res) => {
  const { email, password, samples } = credentials
    .extend({ samples: z.boolean().optional() })
    .parse(req.body);
  const salt = randomBytes(16).toString("hex");
  const hash = (await derive(password, salt)).toString("hex");
  const account = await Account.create({
    email,
    salt,
    hash,
    samplesPending: samples,
  });
  try {
    await signIn(req, res, account);
  } catch {
    res
      .status(503)
      .json({
        code: "SETUP_PENDING",
        error: "Account created. Sign in again to finish setup.",
      });
  }
});
auth.post("/login", limit, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const account = await Account.findOne({ email });
  const key = await derive(password, account?.salt ?? "missing-account");
  if (!account || !timingSafeEqual(key, Buffer.from(account.hash, "hex")))
    return res.status(401).json({ error: "Incorrect email or password." });
  await signIn(req, res, account);
});
auth.post("/logout", async (req, res) => {
  await revoke(req);
  res.clearCookie(cookieName, options).json({ ok: true });
});

export const requireSession: RequestHandler = async (req, res, next) => {
  const token = tokenOf(req);
  const session =
    token &&
    (await Session.findOne({
      digest: digest(token),
      expires: { $gt: new Date() },
    }).lean());
  if (!session) return res.status(401).json({ error: "Sign in to continue." });
  res.locals.accountId = session.accountId.toString();
  res.locals.email = session.email;
  next();
};
