export interface KolkataWeekWindow {
  weekStart: string; // YYYY-MM-DD (Monday in Asia/Kolkata)
  weekEnd: string;   // YYYY-MM-DD (Sunday in Asia/Kolkata)
  startMs: number;   // Inclusive UTC ms for Monday 00:00:00+05:30
  endMs: number;     // Exclusive UTC ms for next Monday 00:00:00+05:30
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the Monday..Sunday week window in Asia/Kolkata (+05:30).
 */
export function getKolkataWeekWindow(weekStartParam?: string | null, now = new Date()): KolkataWeekWindow {
  let mondayUtcDate: Date;

  if (weekStartParam && /^\d{4}-\d{2}-\d{2}$/.test(weekStartParam.trim())) {
    const [y, m, d] = weekStartParam.trim().split('-').map(Number);
    mondayUtcDate = new Date(Date.UTC(y, m - 1, d));
  } else {
    const istWall = new Date(now.getTime() + IST_OFFSET_MS);
    const dayOfWeek = istWall.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    mondayUtcDate = new Date(
      Date.UTC(istWall.getUTCFullYear(), istWall.getUTCMonth(), istWall.getUTCDate() + diffToMonday),
    );
  }

  const weekStart = mondayUtcDate.toISOString().slice(0, 10);
  const sundayUtcDate = new Date(mondayUtcDate.getTime() + 6 * 86_400_000);
  const weekEnd = sundayUtcDate.toISOString().slice(0, 10);

  const startMs = Date.parse(`${weekStart}T00:00:00+05:30`);
  const endMs = startMs + 7 * 86_400_000;

  return { weekStart, weekEnd, startMs, endMs };
}

/**
 * Checks whether an ISO timestamp or YYYY-MM-DD string falls inside the given Kolkata week window.
 */
export function isInKolkataWeek(isoOrDate: string | null | undefined, window: KolkataWeekWindow): boolean {
  if (!isoOrDate || !isoOrDate.trim()) return false;
  const trimmed = isoOrDate.trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T09:00:00+05:30` : trimmed;
  const ms = Date.parse(normalized);
  if (Number.isNaN(ms)) return false;
  return ms >= window.startMs && ms < window.endMs;
}
