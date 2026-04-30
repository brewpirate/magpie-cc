// Centralizes local-time day extraction for all observability queries.
// SQLite DATE(col, 'localtime') bucketing — using UTC would break sessions
// that span midnight in the user's timezone.

export type Range = "today" | "7d" | "30d";

export function dateFilter(range: Range): { clause: string; value: string } {
  const now = new Date();
  switch (range) {
    case "today":
      return {
        clause: "DATE(timestamp, 'localtime') = DATE('now', 'localtime')",
        value: "",
      };
    case "7d":
      return {
        clause:
          "DATE(timestamp, 'localtime') >= DATE('now', '-6 days', 'localtime')",
        value: "",
      };
    case "30d":
      return {
        clause:
          "DATE(timestamp, 'localtime') >= DATE('now', '-29 days', 'localtime')",
        value: "",
      };
  }
}

/** For session-based queries using started_at */
export function sessionDateFilter(range: Range): string {
  switch (range) {
    case "today":
      return "DATE(started_at, 'localtime') = DATE('now', 'localtime')";
    case "7d":
      return "DATE(started_at, 'localtime') >= DATE('now', '-6 days', 'localtime')";
    case "30d":
      return "DATE(started_at, 'localtime') >= DATE('now', '-29 days', 'localtime')";
  }
}

/** Validate and coerce a query string range param */
export function parseRange(raw: unknown): Range {
  if (raw === "today" || raw === "7d" || raw === "30d") return raw;
  return "7d";
}
