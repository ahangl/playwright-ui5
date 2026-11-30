/** Formats call arguments for step titles and error messages, for example, `"Poe", /x/i, fn`. */
export function formatArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (arg instanceof RegExp) return String(arg);
      if (typeof arg === "function") return "fn";
      try {
        const json = JSON.stringify(arg);
        return json === undefined ? String(arg) : json.length > 80 ? json.slice(0, 77) + "..." : json;
      } catch {
        return String(arg);
      }
    })
    .join(", ");
}

/** The text of `enterText` as shown in step titles and error messages: `***` with `{ mask: true }`. */
export function shownText(text: unknown, options: unknown): string {
  const mask = typeof options === "object" && options !== null && "mask" in options && !!options.mask;
  return mask ? "***" : String(text);
}

/** Step title of `enterText`, for example, `ui5: enter "Poe" into sap.m.Input#id`. */
export function enterTextTitle(text: unknown, target: string, options?: unknown): string {
  return `ui5: enter ${JSON.stringify(shownText(text, options))} into ${target}`;
}

/** A control as shown in step titles and error messages, for example, `sap.m.Button#__button0`. */
export function controlLabel(control: { className: string; id: string }): string {
  return `${control.className}#${control.id}`;
}
