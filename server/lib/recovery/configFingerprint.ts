import { createHash } from 'node:crypto';

/** Stable JSON representation so object key order cannot change a config fingerprint. */
function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const record = value as Record<string, unknown>;
  return Object.keys(record).sort().reduce<Record<string, unknown>>((result, key) => {
    result[key] = canonicalize(record[key]);
    return result;
  }, {});
}

export function configFingerprint(config: Record<string, unknown>): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(config)), 'utf8')
    .digest('hex');
}
