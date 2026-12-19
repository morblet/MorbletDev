import { randomBytes, scryptSync, createCipheriv, createDecipheriv, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync, renameSync, chmodSync, openSync, closeSync, statSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { env } from "./env";
import { join } from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { DEFAULT_POLICY, validatePolicy, utcDay, type SpendState, type WardenPolicy } from "@morblet/core";

export function home(): string {
  const set = env("HOME");
  if (set) return set;
  const dir = join(homedir(), ".morblet");
  // A vault made before the rename lives in ~/.portcullis: keep using it.
  const old = join(homedir(), ".portcullis");
  return !existsSync(dir) && existsSync(old) ? old : dir;
}

function p(...parts: string[]): string {
  return join(home(), ...parts);
}

function ensureDir(dir: string) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** Writes atomically (temp file + rename) with owner-only permissions. */
function writeSecure(file: string, data: string) {
  ensureDir(join(file, ".."));
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, data, { mode: 0o600 });
  renameSync(tmp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    /* Windows ignores POSIX modes */
  }
}

// ---------- Vault ----------

interface VaultFile {
  version: 1;
  address: string;
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string };
  cipher: { name: "aes-256-gcm"; iv: string; tag: string };
  ciphertext: string;
}

const KDF = { N: 1 << 15, r: 8, p: 1 };

export function vaultExists(): boolean {
  return existsSync(p("vault.json"));
}

export function writeVault(privateKey: Hex, password: string): string {
  if (password.length < 8) throw new Error("Use a vault password of at least 8 characters.");
  if (vaultExists()) throw new Error(`A vault already exists at ${p("vault.json")}. Move it away first.`);
  const account = privateKeyToAccount(privateKey);
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { ...KDF, maxmem: 128 * KDF.N * KDF.r * 2 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(account.address.toLowerCase()));
  const ct = Buffer.concat([cipher.update(privateKey.slice(2), "hex"), cipher.final()]);
  const file: VaultFile = {
    version: 1,
    address: account.address,
    kdf: { name: "scrypt", ...KDF, salt: salt.toString("hex") },
    cipher: { name: "aes-256-gcm", iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex") },
    ciphertext: ct.toString("hex"),
  };
  writeSecure(p("vault.json"), JSON.stringify(file, null, 2));
  return account.address;
}

export function vaultAddress(): string {
  const v = JSON.parse(readFileSync(p("vault.json"), "utf8")) as VaultFile;
  return v.address;
}

export function unlockVault(password: string): Hex {
  const v = JSON.parse(readFileSync(p("vault.json"), "utf8")) as VaultFile;
  const key = scryptSync(password, Buffer.from(v.kdf.salt, "hex"), 32, { N: v.kdf.N, r: v.kdf.r, p: v.kdf.p, maxmem: 128 * v.kdf.N * v.kdf.r * 2 });
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(v.cipher.iv, "hex"));
  decipher.setAAD(Buffer.from(v.address.toLowerCase()));
  decipher.setAuthTag(Buffer.from(v.cipher.tag, "hex"));
  let pk: Buffer;
  try {
    pk = Buffer.concat([decipher.update(Buffer.from(v.ciphertext, "hex")), decipher.final()]);
  } catch {
    throw new Error("Wrong vault password.");
  }
  const hex = `0x${pk.toString("hex")}` as Hex;
  if (privateKeyToAccount(hex).address !== v.address) throw new Error("Vault is corrupted.");
  return hex;
}

// ---------- Policy ----------

export function policyPath(): string {
  return p("policy.json");
}

export function writeDefaultPolicy(): void {
  if (!existsSync(policyPath())) writeSecure(policyPath(), JSON.stringify(DEFAULT_POLICY, null, 2));
}

export function readPolicy(): WardenPolicy {
  if (!existsSync(policyPath())) throw new Error(`No policy at ${policyPath()}. Run "morblet warden init" first.`);
  return validatePolicy(JSON.parse(readFileSync(policyPath(), "utf8")));
}

// ---------- Lock ----------

const LOCK_STALE_MS = 10_000;

/** Runs a short synchronous step while holding a lock shared by every Warden process on this vault. */
export function withLock<T>(fn: () => T): T {
  ensureDir(home());
  const file = p("warden.lock");
  const deadline = Date.now() + LOCK_STALE_MS * 2;
  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = openSync(file, "wx", 0o600);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      // Windows reports EPERM / EACCES while another process is deleting the file.
      if (code !== "EEXIST" && code !== "EPERM" && code !== "EACCES") throw e;
      if (Date.now() > deadline) throw new Error(`Warden is busy (${file}). Try again.`);
      try {
        if (Date.now() - statSync(file).mtimeMs > LOCK_STALE_MS) unlinkSync(file);
      } catch {
        /* released meanwhile */
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
  try {
    return fn();
  } finally {
    closeSync(fd);
    try {
      unlinkSync(file);
    } catch {
      /* a stale lock is cleared by the next caller */
    }
  }
}

// ---------- Spend ----------

export function readSpend(now = new Date()): SpendState {
  const file = p("spend.json");
  if (!existsSync(file)) return { day: utcDay(now), nativeSpent: 0n };
  const raw = JSON.parse(readFileSync(file, "utf8")) as { day: string; nativeSpent: string };
  return raw.day === utcDay(now) ? { day: raw.day, nativeSpent: BigInt(raw.nativeSpent) } : { day: utcDay(now), nativeSpent: 0n };
}

/** Call inside withLock. */
export function addSpend(amount: bigint, now = new Date()): void {
  const s = readSpend(now);
  writeSecure(p("spend.json"), JSON.stringify({ day: s.day, nativeSpent: (s.nativeSpent + amount).toString() }));
}

/** Gives back a reservation that was never sent. One from another UTC day is already gone. */
export function releaseSpend(amount: bigint, day: string): void {
  withLock(() => {
    const s = readSpend();
    if (s.day !== day) return;
    const left = s.nativeSpent > amount ? s.nativeSpent - amount : 0n;
    writeSecure(p("spend.json"), JSON.stringify({ day, nativeSpent: left.toString() }));
  });
}

// ---------- Pending approvals ----------

export type PendingKind = "transaction" | "message" | "typed-data";

export interface PendingRequest {
  id: string;
  kind: PendingKind;
  createdAt: string;
  expiresAt: string;
  status: "pending" | "signing" | "approved" | "rejected" | "failed" | "expired";
  reasons: string[];
  summary: string;
  /** transaction: {chainId,to,value,data}; message: {message}; typed-data: {typedData} */
  request: Record<string, string | number>;
  result?: { hash?: string; signature?: string; error?: string };
}

const PENDING_TTL_MS = 60 * 60 * 1000;

export function createPending(kind: PendingKind, request: PendingRequest["request"], reasons: string[], summary: string): PendingRequest {
  const now = Date.now();
  const id = randomUUID().slice(0, 8);
  const item: PendingRequest = {
    id,
    kind,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PENDING_TTL_MS).toISOString(),
    status: "pending",
    reasons,
    summary,
    request,
  };
  writeSecure(p("pending", `${id}.json`), JSON.stringify(item, null, 2));
  return item;
}

export function readPending(id: string): PendingRequest {
  if (!/^[0-9a-f]{8}$/.test(id)) throw new Error("Unknown request id.");
  const file = p("pending", `${id}.json`);
  if (!existsSync(file)) throw new Error(`No pending request ${id}.`);
  const item = JSON.parse(readFileSync(file, "utf8")) as PendingRequest;
  if (item.status === "pending" && Date.parse(item.expiresAt) < Date.now()) {
    item.status = "expired";
    savePending(item);
  }
  return item;
}

export function savePending(item: PendingRequest): void {
  writeSecure(p("pending", `${item.id}.json`), JSON.stringify(item, null, 2));
}

export function listPending(): PendingRequest[] {
  const dir = p("pending");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^[0-9a-f]{8}\.json$/.test(f))
    .map((f) => readPending(f.slice(0, 8)))
    .filter((x) => x.status === "pending")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

// ---------- Audit log ----------

export function audit(event: Record<string, unknown>): void {
  ensureDir(home());
  appendFileSync(p("log.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`, { mode: 0o600 });
}
