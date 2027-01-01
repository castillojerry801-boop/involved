/**
 * Commit a draft string value for a numeric count input.
 * Returns `current` unchanged when the draft is empty or invalid.
 * Enforces [min, max] bounds on the parsed value.
 */
export function commitDraftCount(
  draft: string | null | undefined,
  current: number,
  min: number,
  max: number,
): number {
  const parsed = parseInt(draft ?? '', 10)
  if (!isNaN(parsed) && parsed >= min && parsed <= max) return parsed
  return current
}
