import type { RecordedJsonValue } from "./model.ts";

const maximumDepth = 512;

function stringBytes(value: string, remaining: number): number {
  // Every UTF-16 code unit contributes at least one encoded byte.
  if (value.length + 2 > remaining) return remaining + 1;
  let size = 2;
  for (let index = 0; index < value.length && size <= remaining; index++) {
    const code = value.charCodeAt(index);
    if (code === 34 || code === 92 || code === 8 || code === 9 || code === 10 || code === 12 || code === 13) size += 2;
    else if (code < 32) size += 6;
    else if (code < 128) size += 1;
    else if (code < 2048) size += 2;
    else if (code < 0xd800 || code > 0xdfff) size += 3;
    else if (code < 0xdc00 && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff) {
      index++;
      size += 4;
    } else size += 6; // Well-formed JSON escapes an unpaired surrogate.
  }
  return size;
}

/** Exact compact JSON UTF-8 size for validated JSON values, stopping at the budget or supported depth. */
export function capturedJsonSize(value: RecordedJsonValue, limit: number): number | null {
  let remaining = limit;

  function count(current: RecordedJsonValue, depth: number): boolean {
    if (remaining < 0 || depth > maximumDepth) return false;
    if (current === null) remaining -= 4;
    else if (typeof current === "boolean") remaining -= current ? 4 : 5;
    else if (typeof current === "number") remaining -= String(current).length;
    else if (typeof current === "string") remaining -= stringBytes(current, remaining);
    else {
      remaining -= 2;
      let first = true;
      if (Array.isArray(current)) {
        // Even the shortest item requires a byte, plus separators between items.
        if (current.length * 2 - 1 > remaining) return false;
        for (const item of current as readonly RecordedJsonValue[]) {
          if (!first) remaining--;
          first = false;
          if (!count(item, depth + 1)) return false;
        }
      } else {
        const object = current as Readonly<Record<string, RecordedJsonValue>>;
        for (const key in object) {
          if (!Object.hasOwn(object, key)) continue;
          if (!first) remaining--;
          first = false;
          remaining = remaining - 1 - stringBytes(key, remaining);
          if (!count(object[key]!, depth + 1)) return false;
        }
      }
    }
    return remaining >= 0;
  }

  return count(value, 0) ? limit - remaining : null;
}
