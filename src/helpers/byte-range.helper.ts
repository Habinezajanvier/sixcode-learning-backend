/** An inclusive span of bytes, as in a `Content-Range` header. */
export interface ByteRange {
  start: number;
  end: number;
}

export const UNSATISFIABLE_RANGE = 'unsatisfiable';

const RANGE_PATTERN = /^bytes=(\d*)-(\d*)$/;

/**
 * Reads a `Range` header against a file of `size` bytes (RFC 9110 §14).
 *
 * Returns the range to send, `null` to send the whole file (no header, a
 * multi-range or malformed request, or a range covering everything), or
 * `UNSATISFIABLE_RANGE` when the range starts past the end.
 */
export function parseByteRange(
  header: string | undefined,
  size: number,
): ByteRange | typeof UNSATISFIABLE_RANGE | null {
  const match = header?.trim().match(RANGE_PATTERN);
  if (!match) return null;
  const [, first, last] = match;
  if (!first && !last) return null;

  let start: number;
  let end: number;
  if (!first) {
    // `bytes=-N`: the last N bytes.
    const suffix = Number(last);
    if (suffix === 0) return UNSATISFIABLE_RANGE;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(first);
    end = last ? Math.min(Number(last), size - 1) : size - 1;
    if (last && Number(last) < start) return null;
  }

  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
  if (start >= size) return UNSATISFIABLE_RANGE;
  if (start === 0 && end === size - 1) return null;

  return { start, end };
}
