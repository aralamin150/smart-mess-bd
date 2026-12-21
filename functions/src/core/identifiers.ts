function initials(value: string, fallback: string): string {
  const words = value.normalize("NFKD").replace(/[\\u0300-\\u036f]/g, "")
    .toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  if (words.length === 0) return fallback;
  if (words.length === 1) return words[0].slice(0, 3);
  return words.slice(0, 3).map((word) => word[0]).join("");
}

/** Builds the permanent, human-readable Mess identifier from server-assigned serial data. */
export function buildMessId(year: number, messName: string, managerName: string, serial: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new Error("year is invalid.");
  if (!Number.isInteger(serial) || serial < 1 || serial > 999999) throw new Error("serial is invalid.");
  const messCode = initials(messName, "MS");
  const managerCode = initials(managerName, "M").slice(0, 1);
  return `${String(year).slice(-2)}${messCode}${managerCode}${String(serial).padStart(2, "0")}`;
}

/** Member serials are scoped to one Mess and are never reused. */
export function buildMemberId(messId: string, serial: number): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,40}$/.test(messId)) throw new Error("messId is invalid.");
  if (!Number.isInteger(serial) || serial < 1 || serial > 999999) throw new Error("serial is invalid.");
  return `${messId}-U${String(serial).padStart(3, "0")}`;
}
