import { AsyncLocalStorage } from "node:async_hooks";
import { test } from "@playwright/test";
import { callerLocation } from "./stack";

const stepSuppression = new AsyncLocalStorage<boolean>();

function stepsSuppressed(): boolean {
  return stepSuppression.getStore() === true;
}

/**
 * Runs `body` as a Playwright test step attributed to the caller's source line, so that it appears
 * in reports and traces, and errors point at the test code. Outside of a running test (for example,
 * in a global setup), runs `body` without a step.
 */
export async function step<T>(title: string, body: () => Promise<T>, site?: Error): Promise<T> {
  let insideTest = true;
  try {
    test.info();
  } catch {
    insideTest = false;
  }
  if (!insideTest || stepsSuppressed()) return body();
  // Not `box: true`: Playwright would replace error stacks with the stack at this call, which is
  // inside this library. Instead the step gets the caller's location and our errors carry cleaned
  // stacks (see cleanStack) that point at the user's code.
  const location = callerLocation(site ?? new Error());
  return test.step(shortTitle(title), body, location ? { location } : {});
}

const MAX_TITLE_LENGTH = 150;

/** Shortens a step title to {@link MAX_TITLE_LENGTH} code points. */
export function shortTitle(title: string): string {
  const chars = Array.from(title); // code points, so that, for example, emojis aren't cut in half
  return chars.length > MAX_TITLE_LENGTH ? chars.slice(0, MAX_TITLE_LENGTH - 1).join("") + "…" : title;
}

/**
 * Runs `fn` without creating steps for the library calls inside it, for example, for the attempts of a
 * retrying matcher or for the lookup that belongs to an action that already has its own step.
 */
export function withoutSteps<T>(fn: () => T): T {
  return stepSuppression.run(true, fn);
}
