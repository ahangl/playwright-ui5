import type { Ref } from "../browser/protocol";

/** Holds the {@link Ref} of a remote control or object (a non-enumerable property). */
export const REF = Symbol.for("playwright-ui5.ref");

/** The reference of a remote control or object, or `undefined` for any other value. */
export function refOf(value: unknown): Ref | undefined {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) return undefined;
  // Only remote controls and objects carry REF, and it always holds their Ref.
  return REF in value ? (value[REF] as Ref) : undefined;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * Encodes a value for the bridge, which decodes it with `deserialize`. Arguments travel as JSON,
 * which would turn regular expressions into `{}`, dates into strings, and `undefined` array
 * entries, `NaN`, and `Infinity` into `null`, so those get markers. Remote controls and objects
 * become references.
 */
export function encodeForBrowser(value: unknown): unknown {
  if (value instanceof RegExp) return { __pwui5RegExp: { source: value.source, flags: value.flags } };
  if (value instanceof Date) return { __pwui5Date: Number.isNaN(value.getTime()) ? null : value.toISOString() };
  if (typeof value === "number" && !Number.isFinite(value)) return { __pwui5Number: String(value) };
  const ref = refOf(value);
  if (ref) return { __pwui5Ref: ref };
  if (Array.isArray(value)) return encodeArgs(value);
  if (isPlainObject(value)) {
    const encoded: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) encoded[key] = encodeForBrowser(item);
    return encoded;
  }
  return value;
}

/** Encodes a list of call arguments (see {@link encodeForBrowser}). */
export function encodeArgs(args: unknown[]): unknown[] {
  return args.map((arg) => (arg === undefined ? { __pwui5Undefined: 1 } : encodeForBrowser(arg)));
}
