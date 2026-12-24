import { z } from 'zod';
import { getDatabase } from '.';
import { shift, span, series, unitFor } from './analytics';
import { getTodayDateString, getMonthRange, shiftMonth } from '../utils/dates';
import { getRecentTransactions, getAllTimeTotals } from './stats';
export const periods = ['Last 7 days', 'Last 30 days', 'This month', 'Last month', 'Last 3 months'];
export function validPeriod(p: string) {
  if (periods.includes(p)) return true;
  const [from, to, ...rest] = p.split('/');
  return (
    !rest.length &&
    z.iso.date().safeParse(from).success &&
    z.iso.date().safeParse(to).success &&
    from >= '1900-01-01' &&
    span(from, to) >= 1 &&
    span(from, to) <= 366
  );
}
export function periodRange(period: string, today = getTodayDateString()) {
  if (!validPeriod(period)) throw Error('Invalid period');
  if (period.includes('/')) {
    const [from, to] = period.split('/');
    return { from, to };
  }
  const ym = today.slice(0, 7);
  if (period === periods[3]) return getMonthRange(shiftMonth(ym, -1));
  const from =
    period === periods[0]
      ? shift(today, -6)
      : period === periods[1]
        ? shift(today, -29)
        : getMonthRange(period === periods[4] ? shiftMonth(ym, -2) : ym).from;
  return { from, to: today };
}
export async function dashboard(period: string, today = getTodayDateString()) {
  const { from, to } = periodRange(period, today);
  const db = await getDatabase();
  const days = span(from, to);
  const unit = unitFor(from, to);
  const [points, categories, recent, all, previous, stats] = await Promise.all([
    series(from, to, unit),
    db.getAllAsync<{ name: string; color: string; value: number }>(
      "SELECT c.name,c.color,sum(t.amount) value FROM transactions t JOIN categories c ON c.id=t.category_id WHERE t.date BETWEEN ? AND ? AND t.type='out' GROUP BY c.id ORDER BY value DESC",
      from,
      to,
    ),
    getRecentTransactions(5, from, to),
    getAllTimeTotals(),
    db.getFirstAsync<{ value: number }>(
      "SELECT coalesce(sum(amount),0) value FROM transactions WHERE type='out' AND date BETWEEN ? AND ?",
      shift(from, -days),
      shift(from, -1),
    ),
    db.getFirstAsync<{ n: number; largest: number }>(
      "SELECT count(*) n,coalesce(max(CASE WHEN type='out' THEN amount END),0) largest FROM transactions WHERE date BETWEEN ? AND ?",
      from,
      to,
    ),
  ]);
  let income = 0,
    expense = 0;
  const trend = points.map((p) => {
    income += p.income;
    expense += p.expense;
    return { ...p, cumulative: expense };
  });
  return {
    from,
    to,
    unit,
    trend,
    income,
    expense,
    net: income - expense,
    recent,
    all: all.netPaise,
    stats: stats!,
    average: Math.round(expense / days),
    change: previous?.value
      ? Math.round(((expense - previous.value) * 100) / previous.value)
      : null,
    categories: categories.map((c) => ({
      ...c,
      percent: expense ? Math.round((c.value * 1000) / expense) / 10 : 0,
    })),
  };
}
export type Dashboard = Awaited<ReturnType<typeof dashboard>>;
