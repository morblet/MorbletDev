import "server-only";
import { featureOn, type LaunchFeature } from "../config";
import { json } from "./http";

/** A launch feature's API answers 404 while its flag is off, as if it didn't exist. */
export function offResponse(key: LaunchFeature): Response | null {
  return featureOn(key) ? null : json({ error: "Not found" }, { status: 404 });
}
