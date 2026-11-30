import type { FeRunResult, FeStep } from "../browser/protocol";
import { formatArgs } from "../util/format";
import type { FioriElementsKind } from "./types";

/**
 * Makes OPA's error readable in a Playwright report: drops browser stack frames (both the trailing
 * `Callstack:` section and frames embedded in "Exception thrown by the testcode" - Playwright would
 * mistake them for the Node stack and lose the test's source snippet), drops the `Error: ...` line
 * OPA repeats right after the exception text, and collapses repeated log lines.
 */
export function tidyOpaError(message: string): string {
  const withoutStack = message.split(/\n\s*Callstack:/)[0];
  const out: string[] = [];
  let previous: string | undefined;
  let repeats = 0;
  const flushRepeats = () => {
    if (repeats > 0) out.push(`    (repeated ${repeats}x)`);
    repeats = 0;
  };
  let exceptionText: string | undefined;
  for (const line of withoutStack.split("\n")) {
    if (/^\s*at\s/.test(line)) continue;
    const thrown = /Exception thrown by the testcode:'(Error: .*)$/.exec(line);
    if (thrown) exceptionText = thrown[1].trim();
    else if (exceptionText && line.trim() === exceptionText) continue;
    if (line === previous) {
      repeats++;
      continue;
    }
    flushRepeats();
    out.push(line);
    previous = line;
  }
  flushRepeats();
  return out.join("\n").trimEnd();
}

/** The URL without its query string, which may carry tokens or site parameters. */
export function describeFrameUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname + parsed.hash;
  } catch {
    return url;
  }
}

/** The statement as written, for example, `onTheMainPage.onTable().iCheckRows({}, 2)`. */
export function describeSteps(steps: FeStep[]): string {
  let out = "";
  for (const step of steps) {
    if ("property" in step) out += (out ? "." : "") + step.property;
    else out += `(${formatArgs(step.args)})`;
  }
  return out;
}

/**
 * Whether `name` is a sap.fe.test accessor such as `onTable()` or `onFilterBar()`, which only returns
 * the API of a part of the page.
 */
export function isAccessor(name: string): boolean {
  return /^on[A-Z]/.test(name);
}

/** Name of the last method called in `steps`. */
export function lastCalledMethod(steps: FeStep[]): string | undefined {
  for (let i = steps.length - 1; i > 0; i--) {
    if ("args" in steps[i]) {
      const callee = steps[i - 1];
      return "property" in callee ? callee.property : undefined;
    }
  }
  return undefined;
}

/** Error message for a statement that ends without a method call (`last` is its last property). */
export function missingCallMessage(title: string, steps: FeStep[], last: string): string {
  if (last === "and" && steps.length > 1) {
    return `playwright-ui5: ${title} ends with '.and' - add the next method call after it, or remove it`;
  }
  if (isAccessor(last)) {
    return `playwright-ui5: ${title} must end with a method call - ${last}() only selects a part of the page, call one of its methods: ...${last}().<method>()`;
  }
  return `playwright-ui5: ${title} must end with a method call, for example ...${last}()`;
}

/** Error message for a statement that ends with a call but queued no OPA action or check. */
export function emptyStatementMessage(kind: FioriElementsKind, title: string, steps: FeStep[]): string {
  const what = kind === "then" ? "checks" : "does";
  const name = lastCalledMethod(steps);
  if (name && isAccessor(name)) {
    return `playwright-ui5: ${title} ${what} nothing - ${name}() only selects a part of the page, call one of its methods: ...${name}().<method>()`;
  }
  return `playwright-ui5: ${title} ${what} nothing - it queued no OPA ${kind === "then" ? "check" : "action"}`;
}

/** Error message for a failed statement: OPA's error, the last log entries, and where it ran. */
export function failureMessage(
  title: string,
  result: Pick<FeRunResult, "error" | "log">,
  frame: { topLevel: boolean; url: string }
): string {
  const recent = result.log
    .slice(-5)
    .map((entry) => `  ${entry.ok ? "✔" : "✘"} ${entry.message}`)
    .join("\n");
  return (
    `${title} failed:\n${tidyOpaError(result.error ?? "unknown error")}` +
    (recent ? `\nOPA log (last entries):\n${recent}` : "") +
    `\nRan in ${frame.topLevel ? "the top-level frame" : "an iframe"}: ${describeFrameUrl(frame.url)}`
  );
}
