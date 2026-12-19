import "server-only";
import { snapshotOf, WATCH_ID, watchStatus, type WatchEntry, type WatchSnapshot, type WatchStatus } from "@morblet/core";
import config from "../skill-watch.json";
import { scanGithub } from "./githubScan";
import { kvGet, kvSet } from "./kv";

/**
 * Skill Watch storage. With a Redis REST store, the daily cron keeps the latest and previous scan of
 * every entry. Without one, the committed first scan (skill-watch.json "baseline") is the reference and
 * a fresh scan is kept in memory on each server instance.
 */

export const WATCH_LIST: WatchEntry[] = (config.entries as WatchEntry[]).filter((e) => WATCH_ID.test(e.id));
const BASELINE = config.baseline as Record<string, WatchSnapshot | undefined>;

/** Rescan when the newest result is older than this. */
export const WATCH_MAX_AGE_MS = 24 * 3600_000;

export interface WatchRecord {
  current: WatchSnapshot | null;
  previous: WatchSnapshot | null;
  /** Last scan error, cleared by the next good scan. */
  error?: string;
  errorAt?: string;
}

const memory = new Map<string, WatchRecord>();

export function entryById(id: string): WatchEntry | undefined {
  return WATCH_ID.test(id) ? WATCH_LIST.find((e) => e.id === id) : undefined;
}

export async function readRecord(id: string): Promise<WatchRecord> {
  const stored = await kvGet<WatchRecord>(`watch:${id}`);
  if (stored) return stored;
  const mem = memory.get(id);
  if (mem) return mem;
  return { current: BASELINE[id] ?? null, previous: null };
}

export function statusOf(r: WatchRecord): WatchStatus {
  if (!r.current) return watchStatus(null, r.previous, r.error);
  return watchStatus(r.current, r.previous);
}

/** Scans one entry now and stores the result. A failed scan keeps the last good one and records the error. */
export async function scanEntry(entry: WatchEntry): Promise<WatchRecord> {
  const before = await readRecord(entry.id);
  let next: WatchRecord;
  try {
    const report = await scanGithub(entry.url);
    const snap = snapshotOf(report, new Date());
    next = { current: snap, previous: before.current ?? BASELINE[entry.id] ?? null };
    // Keep the reference that a worse result is compared with: only move it when the new scan is not worse.
    if (before.current && statusOf({ current: snap, previous: before.current }).state === "worse") next.previous = before.current;
  } catch (e) {
    next = { ...before, error: ((e as Error)?.message ?? "Scan failed").slice(0, 200), errorAt: new Date().toISOString() };
  }
  memory.set(entry.id, next);
  await kvSet(`watch:${entry.id}`, next);
  return next;
}

export function isStale(r: WatchRecord, now = Date.now()): boolean {
  return !r.current || now - Date.parse(r.current.at) > WATCH_MAX_AGE_MS;
}

export async function listStatuses() {
  return Promise.all(
    WATCH_LIST.map(async (e) => {
      const r = await readRecord(e.id);
      return { ...e, status: statusOf(r), error: r.error ?? null };
    }),
  );
}
