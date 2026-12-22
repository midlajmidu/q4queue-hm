/**
 * Formats a duration in seconds into a human-readable natural language string.
 *
 * @param {number | null | undefined} seconds - The duration in seconds to format.
 * @returns {string} The formatted duration string (e.g., "2h 15m", "45s").
 * 
 * @example
 * formatDuration(45)          // "45s"
 * formatDuration(930)         // "15m 30s"
 * formatDuration(8100)        // "2h 15m"
 * formatDuration(190800)      // "2 days 5h"
 * formatDuration(0)           // "0s"
 * formatDuration(null)        // "—"
 */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || isNaN(seconds)) {
    return "—";
  }

  // Handle negative values by taking the absolute value, or return a placeholder
  const absSeconds = Math.max(0, Math.floor(seconds));

  if (absSeconds === 0) {
    return "0s";
  }

  const days = Math.floor(absSeconds / 86400);
  const hours = Math.floor((absSeconds % 86400) / 3600);
  const minutes = Math.floor((absSeconds % 3600) / 60);
  const secs = absSeconds % 60;

  // Logic for different time ranges
  
  // 1. More than 24 hours
  if (days >= 1) {
    return `${days} day${days > 1 ? "s" : ""} ${hours}h`;
  }

  // 2. 1 to 24 hours
  if (hours >= 1) {
    return `${hours}h ${minutes}m`;
  }

  // 3. 1 minute to 1 hour
  if (minutes >= 1) {
    return `${minutes}m ${secs}s`;
  }

  // 4. Less than 1 minute
  return `${secs}s`;
}

/**
 * Formats a duration in minutes into a human-readable string.
 * Replaces raw minutes with hours (and days when >= 24h) once duration is >= 60m.
 *
 * @example
 * formatMinutes(0)      // "< 1m" (or custom zeroLabel)
 * formatMinutes(45)     // "45m"
 * formatMinutes(60)     // "1h"
 * formatMinutes(95)     // "1h 35m"
 * formatMinutes(1440)   // "1d"
 * formatMinutes(25187)  // "17d 11h"
 */
export function formatMinutes(
  minutes: number | null | undefined,
  options?: { zeroLabel?: string }
): string {
  const zeroLabel = options?.zeroLabel ?? "< 1m";
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return "—";
  }
  const mins = Math.max(0, Math.floor(minutes));
  if (mins === 0) return zeroLabel;
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}
