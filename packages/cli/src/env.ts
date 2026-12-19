/**
 * Environment variables are MORBLET_*; the PORTCULLIS_* names from before the rename still work,
 * so existing MCP client configs and scripts keep running.
 */
export function env(name: string): string | undefined {
  return process.env[`MORBLET_${name}`] || process.env[`PORTCULLIS_${name}`] || undefined;
}

export function setEnv(name: string, value: string): void {
  process.env[`MORBLET_${name}`] = value;
}
