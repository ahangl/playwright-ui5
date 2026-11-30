import type { Location } from "@playwright/test";

/** Parses a V8 stack frame line: `at fn (file:1:2)`, `at file:1:2`, `at async fn (file:1:2)`. */
export function parseStackFrame(line: string): Location | undefined {
  let text = line.trim();
  if (!text.startsWith("at ")) return undefined;
  text = text.slice(3);
  const inParens = /\(([^()]*)\)\s*$/.exec(text);
  text = inParens ? inParens[1] : text.replace(/^async /, "");
  const match = /^(.*):(\d+):(\d+)$/.exec(text);
  if (!match) return undefined;
  return { file: match[1].replace(/^file:\/\//, ""), line: Number(match[2]), column: Number(match[3]) };
}

/**
 * Root directory of this package. Stack frames may point to the bundle (dist/) or - when source
 * maps are applied, as Playwright does - to the original sources (src/).
 */
const OWN_ROOT = (() => {
  const file = parseStackFrame(new Error().stack?.split("\n")[1] ?? "")?.file;
  const match = file && /^(.*[\\/])(?:dist|src)[\\/]/.exec(file);
  return match ? match[1] : undefined;
})();

/** Whether a stack frame belongs to this library, node internals, or node_modules. */
export function isLibraryStackFrame(file: string): boolean {
  if (file.startsWith("node:") || file.includes("/node_modules/") || file.includes("\\node_modules\\")) return true;
  if (!OWN_ROOT || !file.startsWith(OWN_ROOT)) return false;
  return /^(?:dist|src)[\\/]/.test(file.slice(OWN_ROOT.length));
}

/** First stack frame that belongs to user code (not this library, node internals, or node_modules). */
export function callerLocation(error: Error = new Error()): Location | undefined {
  for (const line of (error.stack ?? "").split("\n").slice(1)) {
    const location = parseStackFrame(line);
    if (location && !isLibraryStackFrame(location.file)) return location;
  }
  return undefined;
}

/**
 * Removes this library's frames from an error's stack so that Playwright shows the user's
 * source line in the report. Returns the same error.
 */
export function cleanStack<E>(error: E): E {
  if (!(error instanceof Error) || !error.stack) return error;
  const lines = error.stack.split("\n");
  const firstFrame = lines.findIndex((l) => /^\s+at /.test(l));
  if (firstFrame < 0) return error;
  const frames = lines.slice(firstFrame).filter((l) => {
    const location = parseStackFrame(l);
    return !location || !isLibraryStackFrame(location.file);
  });
  error.stack = [...lines.slice(0, firstFrame), ...frames].join("\n");
  return error;
}

/**
 * Creates an error whose stack consists only of the user's source line found in `site` (an Error
 * created synchronously where the user called the library). Used for operations that are recorded
 * first and executed later (Fiori elements statements, control chains): their async stacks would
 * otherwise only show library frames.
 */
export function errorAt(message: string, site: Error): Error {
  const error = new Error(message);
  const location = callerLocation(site);
  error.stack =
    `${error.name}: ${error.message}` +
    (location ? `\n    at ${location.file}:${location.line}:${location.column}` : "");
  return error;
}

/** Like {@link errorAt}, for a caught value: keeps its message (or its string form). */
export function errorAtSite(error: unknown, site: Error): Error {
  return errorAt(error instanceof Error ? error.message : String(error), site);
}
