export interface FloorRef {
  id: string;
  name: string;
}

/**
 * Returns true if the given key is a legacy auto-generated `floor_<timestamp>` identifier.
 */
export function isRawTimestampFloorId(value?: string | null): boolean {
  if (!value) return false;
  const cleaned = cleanFloorTitle(value);
  return /^floor[_-]\d{5,}(?:[_-]\d+)?$/i.test(cleaned);
}

/**
 * Strips helper directional suffixes like "(Down)" / "(Up)" while preserving custom floor names.
 */
export function cleanFloorTitle(rawName: string): string {
  return rawName.replace(/\s*\((?:down|up)\)\s*$/i, "").trim();
}

/**
 * Builds a clean, deterministic, human-readable floor ID from the entered floor name
 * instead of timestamp IDs like `floor_1797092681497`.
 */
export function generateFloorId(name: string, existingIds: Iterable<string> = []): string {
  const existing = new Set(Array.from(existingIds, (id) => id.toLowerCase()));
  const cleaned = cleanFloorTitle(name).toLowerCase();

  let base = cleaned
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (base === "ground-floor" && !existing.has("ground")) {
    base = "ground";
  }

  if (!base) {
    base = "floor";
  }

  if (!existing.has(base)) {
    return base;
  }

  let suffix = 2;
  while (existing.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

/**
 * Resolves the human-readable full floor name for a table's `section` or floor `id`.
 */
export function resolveFloorFullName(
  sectionOrId?: string | null,
  floors: FloorRef[] = [],
  fallbackFloorNumber?: number
): string {
  const raw = (sectionOrId ?? "").trim();
  if (!raw) {
    return "Main Dining";
  }

  const matched = floors.find(
    (f) => f.id.toLowerCase() === raw.toLowerCase() || f.name.toLowerCase() === raw.toLowerCase()
  );
  if (matched?.name && !isRawTimestampFloorId(matched.name)) {
    return cleanFloorTitle(matched.name) || "Main Dining";
  }

  const lower = raw.toLowerCase();
  if (lower === "ground" || lower === "floor_1" || lower === "floor-1" || lower === "ground_floor" || lower === "ground-floor") {
    return "Ground Floor";
  }
  if (lower === "first_floor" || lower === "first-floor" || lower === "floor_2" || lower === "floor-2") {
    return "First Floor";
  }
  if (lower === "second_floor" || lower === "second-floor" || lower === "floor_3" || lower === "floor-3") {
    return "Second Floor";
  }
  if (lower === "third_floor" || lower === "third-floor" || lower === "floor_4" || lower === "floor-4") {
    return "Third Floor";
  }

  if (isRawTimestampFloorId(raw)) {
    if (matched) {
      const idx = floors.findIndex((f) => f.id === matched.id);
      if (idx >= 0) return idx === 0 ? "Ground Floor" : idx === 1 ? "First Floor" : `Floor ${idx + 1}`;
    }
    return fallbackFloorNumber && fallbackFloorNumber > 0 ? `Floor ${fallbackFloorNumber}` : "Upper Floor";
  }

  // Convert slug-like names (e.g. "rooftop-patio") to clean Title Case
  const cleaned = cleanFloorTitle(raw);
  if (/[-_]/.test(cleaned) && !/\s/.test(cleaned)) {
    return cleaned
      .split(/[-_]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }

  return cleaned;
}

/**
 * Derives a crisp, recognizable short abbreviation from the entered floor name
 * (e.g., "Ground Floor" -> "GF", "First Floor" -> "FF", "Rooftop Patio" -> "RP").
 */
export function getFloorAbbreviation(
  sectionOrId?: string | null,
  floors: FloorRef[] = [],
  fallbackFloorNumber?: number
): string {
  const fullName = resolveFloorFullName(sectionOrId, floors, fallbackFloorNumber);
  const normalized = fullName.toLowerCase().trim();

  if (normalized === "ground floor" || normalized === "ground") return "GF";
  if (normalized === "first floor") return "FF";
  if (normalized === "second floor") return "SF";
  if (normalized === "third floor") return "TF";
  if (normalized === "fourth floor") return "4F";
  if (normalized === "fifth floor") return "5F";
  if (normalized === "sixth floor") return "6F";
  if (normalized === "seventh floor") return "7F";
  if (normalized === "eighth floor") return "8F";
  if (normalized === "ninth floor") return "9F";
  if (normalized === "tenth floor") return "10F";
  if (normalized === "basement" || normalized === "lower ground") return normalized === "basement" ? "B1" : "LG";

  const ordinalMatch = normalized.match(/^(\d+)(?:st|nd|rd|th)?\s+floor$/i) || normalized.match(/^floor\s+(\d+)$/i);
  if (ordinalMatch) {
    return `${ordinalMatch[1]}F`;
  }

  const words = fullName
    .split(/[\s\-_/]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
    .filter(Boolean);

  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => (/^\d+$/.test(w) ? w : w[0].toUpperCase()))
      .join("");
  }

  if (words.length === 1) {
    const word = words[0];
    if (word.length <= 5) return word.toUpperCase();
    return word.slice(0, 4).toUpperCase();
  }

  return "FL";
}

/**
 * Returns true if the phone string is an internal optional-walkin placeholder sentinel
 * rather than a real guest phone number.
 */
export function isPlaceholderPhone(phone?: string | null): boolean {
  if (!phone) return true;
  const digits = phone.replace(/\D/g, "");
  return digits.length === 0 || /^0+$/.test(digits) || digits === "910000000000";
}

/**
 * Formats guest phone cleanly for UI display, returning null for dummy/empty optional numbers.
 */
export function formatDisplayPhone(phone?: string | null): string | null {
  if (!phone || isPlaceholderPhone(phone)) return null;
  return phone;
}
