// Never clone application objects, functions or refs into preview controls.
export function splitArgs(values, defaults, runtime) {
  const plain = (value, depth = 0) => {
    if (depth > 10) return false;
    if (value === null || ["string", "boolean"].includes(typeof value)) return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.every((child) => plain(child, depth + 1));
    return (
      typeof value === "object" &&
      !Object.hasOwn(value, "current") &&
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.entries(value).every(([key, child]) => !key.startsWith("$") && plain(child, depth + 1))
    );
  };
  for (const [key, value] of Object.entries(values ?? {})) {
    if (!["__proto__", "constructor", "prototype"].includes(key)) (plain(value) ? defaults : runtime)[key] = value;
  }
}
