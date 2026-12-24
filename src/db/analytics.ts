import { getDatabase } from '.';
export const shift = (date: string, n: number) =>
  new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
export const span = (from: string, to: string) =>
  1 + (Date.parse(to) - Date.parse(from)) / 86400000;
export type Unit = 'day' | 'week' | 'month';
export function unitFor(from: string, to: string, requested: Unit = 'day'): Unit {
  const days = span(from, to);
  if (days > 210 || requested === 'month') return 'month';
  return days > 31 || requested === 'week' ? 'week' : 'day';
}
export function bucket(date: string, unit: Unit) {
  if (unit === 'month') return date.slice(0, 7);
  if (unit === 'week') return shift(date, -((new Date(date).getUTCDay() + 6) % 7));
  return date;
}
export async function series(from: string, to: string, unit: Unit, category?: string | null) {
  const db = await getDatabase();
  const daily = await db.getAllAsync<{ date: string; income: number; expense: number }>(
    `SELECT date,
    SUM(CASE WHEN t.type='in' THEN amount ELSE 0 END) income,
    SUM(CASE WHEN t.type='out' THEN amount ELSE 0 END) expense
    FROM transactions t JOIN categories c ON c.id=t.category_id
    WHERE date BETWEEN ? AND ? AND (? IS NULL OR c.name=? COLLATE NOCASE) GROUP BY date ORDER BY date`,
    from,
    to,
    category ?? null,
    category ?? null,
  );
  const groups = new Map<string, { label: string; income: number; expense: number }>();
  for (let d = from; d <= to; d = shift(d, 1)) {
    const label = bucket(d, unit);
    if (!groups.has(label)) groups.set(label, { label, income: 0, expense: 0 });
    if (d === to) break;
  }
  for (const row of daily) {
    const point = groups.get(bucket(row.date, unit))!;
    point.income += row.income;
    point.expense += row.expense;
  }
  return [...groups.values()];
}
