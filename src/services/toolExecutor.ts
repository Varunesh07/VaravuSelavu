import { getTodayDateString } from '../utils/dates';
import { series, unitFor } from '../db/analytics';
import { toPaise } from '../utils/money';
import { getDatabase } from '../db';
import { paiseToRupees } from '../utils/money';
import {
  SpendingSummaryArgsSchema,
  CategoryBreakdownArgsSchema,
  TrendArgsSchema,
  TransactionsArgsSchema,
  ComparePeriodsArgsSchema,
  ShowChartArgsSchema,
  normalizeDateRange,
} from './tools';

export interface ChartSnapshot {
  type: 'pie' | 'bar' | 'line';
  title: string;
  metric: 'expense' | 'income';
  from: string;
  to: string;
  created_date: string;
  data: {
    label: string;
    value: number;
    color?: string;
    percent?: number;
  }[];
}

/**
 * Main dispatcher to execute a tool call by name.
 */
export async function executeToolCall(
  name: string,
  rawArgs: Record<string, any>,
): Promise<{ result: any; chartSnapshot?: ChartSnapshot }> {
  try {
    switch (name) {
      case 'get_spending_summary':
        return { result: await executeSpendingSummary(rawArgs) };

      case 'get_category_breakdown':
        return { result: await executeCategoryBreakdown(rawArgs) };

      case 'get_trend':
        return { result: await executeTrend(rawArgs) };

      case 'search_transactions':
        return { result: await executeTransactions(rawArgs, true) };
      case 'get_transactions':
        return { result: await executeTransactions(rawArgs) };

      case 'compare_periods':
        return { result: await executeComparePeriods(rawArgs) };

      case 'show_chart':
        return await executeShowChart(rawArgs);

      default:
        return { result: { error: `Unknown tool: ${name}` } };
    }
  } catch {
    return {
      result: { error: 'Invalid arguments or unavailable data. Check dates, amount and filters.' },
    };
  }
}

/**
 * Tool 1: get_spending_summary
 */
export async function executeSpendingSummary(rawArgs: any) {
  const args = SpendingSummaryArgsSchema.parse(rawArgs);
  const { from, to, adjustedNote } = range(args.from, args.to);
  const db = await getDatabase();

  const totals = await db.getAllAsync<{ type: 'in' | 'out'; total: number; count: number }>(
    `SELECT type, SUM(amount) as total, COUNT(*) as count
     FROM transactions
     WHERE date >= ? AND date <= ?
     GROUP BY type;`,
    from,
    to,
  );

  let totalInPaise = 0;
  let totalOutPaise = 0;
  let txCount = 0;

  for (const r of totals) {
    txCount += r.count;
    if (r.type === 'in') totalInPaise = r.total;
    if (r.type === 'out') totalOutPaise = r.total;
  }

  // Top 3 expense categories
  const topCats = await db.getAllAsync<{ name: string; total: number }>(
    `SELECT c.name, SUM(t.amount) as total
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'out' AND t.date >= ? AND t.date <= ?
     GROUP BY c.id
     ORDER BY total DESC
     LIMIT 3;`,
    from,
    to,
  );

  const top3 = topCats.map((c) => ({
    category: c.name,
    total_rupees: paiseToRupees(c.total),
    percent_of_spending: totalOutPaise > 0 ? Math.round((c.total / totalOutPaise) * 100) : 0,
  }));

  const netSavingsPaise = totalInPaise - totalOutPaise;

  return {
    from,
    to,
    adjusted_note: adjustedNote || null,
    total_income_rupees: paiseToRupees(totalInPaise),
    total_spent_rupees: paiseToRupees(totalOutPaise),
    net_savings_rupees: paiseToRupees(netSavingsPaise),
    balance_change:
      netSavingsPaise >= 0
        ? `+₹${paiseToRupees(netSavingsPaise)}`
        : `−₹${paiseToRupees(Math.abs(netSavingsPaise))}`,
    transaction_count: txCount,
    top_3_expense_categories: top3,
    has_data: txCount > 0,
  };
}

/**
 * Tool 2: get_category_breakdown
 */
export async function executeCategoryBreakdown(rawArgs: any) {
  const args = CategoryBreakdownArgsSchema.parse(rawArgs);
  const { from, to, adjustedNote } = range(args.from || undefined, args.to || undefined);
  const dbType = args.type === 'income' ? 'in' : 'out';

  const db = await getDatabase();

  const totalRow = await db.getFirstAsync<{ total: number }>(
    `SELECT SUM(amount) as total
     FROM transactions
     WHERE type = ? AND date >= ? AND date <= ?;`,
    dbType,
    from,
    to,
  );
  const overallTotal = totalRow?.total || 0;

  const rows = await db.getAllAsync<{ name: string; total: number; count: number }>(
    `SELECT c.name, SUM(t.amount) as total, COUNT(t.id) as count
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     WHERE t.type = ? AND t.date >= ? AND t.date <= ?
     GROUP BY c.id
     ORDER BY total DESC;`,
    dbType,
    from,
    to,
  );

  const categories = rows.map((r) => ({
    category: r.name,
    total_rupees: paiseToRupees(r.total),
    percent: overallTotal > 0 ? Math.round((r.total / overallTotal) * 100) : 0,
    count: r.count,
  }));

  return {
    from,
    to,
    type: args.type,
    adjusted_note: adjustedNote || null,
    overall_total_rupees: paiseToRupees(overallTotal),
    categories,
    has_data: categories.length > 0,
  };
}

/**
 * Tool 3: get_trend
 */
export async function executeTrend(rawArgs: any) {
  const args = TrendArgsSchema.parse(rawArgs);
  const { from, to, adjustedNote } = range(args.from || undefined, args.to || undefined);

  const group_by = unitFor(from, to, args.group_by ?? 'day');
  const data = await series(from, to, group_by, args.category);
  return {
    from,
    to,
    group_by,
    category: args.category,
    has_data: data.some((p) => p.expense),
    points: data.map((p) => ({ label: p.label, total_rupees: paiseToRupees(p.expense) })),
  };
}

/**
 * Tool 4: get_transactions
 */
export async function executeTransactions(rawArgs: any, search = false) {
  const args = TransactionsArgsSchema.parse(rawArgs);
  const { from, to } =
    search && !args.from && !args.to
      ? { from: '0001-01-01', to: '9999-12-31' }
      : range(args.from, args.to);
  const limit = args.limit ?? 10;
  const db = await getDatabase();
  const conditions = ['t.date BETWEEN ? AND ?'];
  const params: (string | number)[] = [from, to];
  if (args.id) {
    conditions.push('t.id=?');
    params.push(args.id);
  }
  if (args.min_amount && args.max_amount && toPaise(args.min_amount) > toPaise(args.max_amount))
    throw Error('Invalid amount range');
  if (args.category) {
    conditions.push('c.name=? COLLATE NOCASE');
    params.push(args.category);
  }
  if (args.type) {
    conditions.push('t.type=?');
    params.push(args.type === 'income' ? 'in' : 'out');
  }
  if (args.search) {
    // Match every keyword independently. Keep short merchant initials word-bounded
    // so "SS" does not match the middle of "Express".
    const words = [...new Set(args.search.toLowerCase().split(/[\s.,&()/_-]+/).filter(Boolean))];
    if (!words.length || words.length > 20) throw Error('Invalid search terms');
    const text = "replace(replace(lower(t.note || ' ' || c.name),'biriyani','biryani'),'biriani','biryani')";
    for (const word of words) {
      const keyword = word.replace(/biriyani|biriani/g, 'biryani');
      if (/^[a-z0-9]{1,2}$/.test(keyword)) {
        const spaced = ['.', ',', '-', '/', '&', '(', ')'].reduce(
          (expr, char) => "replace(" + expr + ",'" + char + "',' ')", text,
        );
        conditions.push("instr(' ' || " + spaced + " || ' ', ?) > 0");
        params.push(' ' + keyword + ' ');
      } else {
        conditions.push('instr(' + text + ', ?) > 0');
        params.push(keyword);
      }
    }
  }
  for (const [key, op] of [
    ['amount', '='],
    ['min_amount', '>='],
    ['max_amount', '<='],
  ] as const) {
    if (args[key] === undefined) continue;
    const amount = toPaise(args[key]);
    if (!amount) throw Error('Invalid amount');
    conditions.push('t.amount ' + op + ' ?');
    params.push(amount);
  }
  const where =
    ' FROM transactions t JOIN categories c ON c.id=t.category_id WHERE ' +
    conditions.join(' AND ');
  const totals = await db.getFirstAsync<{ n: number; total: number }>(
    'SELECT count(*) n,coalesce(sum(t.amount),0) total' + where,
    ...params,
  );
  const order = args.sort === 'amount_desc' ? 't.amount DESC,' : '';
  const rows = await db.getAllAsync<{
    id: number;
    date: string;
    type: string;
    category: string;
    amount: number;
    note: string;
  }>(
    'SELECT t.id,t.date,t.type,c.name category,t.amount,t.note' +
      where +
      ' ORDER BY ' +
      order +
      ' t.date DESC,t.id DESC LIMIT ? OFFSET ?',
    ...params,
    limit,
    args.offset,
  );
  return {
    from,
    to,
    total_count: totals!.n,
    gross_rupees: paiseToRupees(totals!.total),
    offset: args.offset,
    has_more: args.offset + rows.length < totals!.n,
    transactions: rows.map(({ type, amount, ...r }) => ({
      ...r,
      type: type === 'in' ? 'income' : 'expense',
      amount_rupees: paiseToRupees(amount),
    })),
  };
}

/**
 * Tool 5: compare_periods
 */
export async function executeComparePeriods(rawArgs: any) {
  const args = ComparePeriodsArgsSchema.parse(rawArgs);

  const periodA = range(args.from_a || undefined, args.to_a || undefined);
  const periodB = range(args.from_b || undefined, args.to_b || undefined);

  const db = await getDatabase();

  // Helper for period totals
  const getTotals = async (from: string, to: string) => {
    const rows = await db.getAllAsync<{ type: 'in' | 'out'; total: number }>(
      `SELECT type, SUM(amount) as total
       FROM transactions
       WHERE date >= ? AND date <= ?
       GROUP BY type;`,
      from,
      to,
    );
    let inPaise = 0;
    let outPaise = 0;
    for (const r of rows) {
      if (r.type === 'in') inPaise = r.total;
      if (r.type === 'out') outPaise = r.total;
    }
    return {
      spent: outPaise,
      income_rupees: paiseToRupees(inPaise),
      spent_rupees: paiseToRupees(outPaise),
      net_rupees: paiseToRupees(inPaise - outPaise),
    };
  };

  const { spent: a, ...aTotals } = await getTotals(periodA.from, periodA.to);
  const { spent: b, ...bTotals } = await getTotals(periodB.from, periodB.to);

  const spentDiffRupees = paiseToRupees(b - a);
  let percentChangeSpent: number | null = null;
  if (aTotals.spent_rupees > 0) {
    percentChangeSpent = Math.round(((b - a) / a) * 100);
  }

  // Per category comparison for expenses
  const catRowsA = await db.getAllAsync<{ name: string; total: number }>(
    `SELECT c.name, SUM(t.amount) as total
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'out' AND t.date >= ? AND t.date <= ?
     GROUP BY c.id;`,
    periodA.from,
    periodA.to,
  );

  const catRowsB = await db.getAllAsync<{ name: string; total: number }>(
    `SELECT c.name, SUM(t.amount) as total
     FROM transactions t
     JOIN categories c ON t.category_id = c.id
     WHERE t.type = 'out' AND t.date >= ? AND t.date <= ?
     GROUP BY c.id;`,
    periodB.from,
    periodB.to,
  );

  const catMap = new Map<string, { aPaise: number; bPaise: number }>();
  for (const r of catRowsA) {
    catMap.set(r.name, { aPaise: r.total, bPaise: 0 });
  }
  for (const r of catRowsB) {
    const existing = catMap.get(r.name) || { aPaise: 0, bPaise: 0 };
    existing.bPaise = r.total;
    catMap.set(r.name, existing);
  }

  const categoryComparisons = Array.from(catMap.entries()).map(([name, data]) => {
    const diff = data.bPaise - data.aPaise;
    const pct = data.aPaise > 0 ? Math.round((diff / data.aPaise) * 100) : null;
    return {
      category: name,
      period_a_rupees: paiseToRupees(data.aPaise),
      period_b_rupees: paiseToRupees(data.bPaise),
      difference_rupees: paiseToRupees(diff),
      percent_change: pct,
    };
  });

  return {
    period_a: { from: periodA.from, to: periodA.to, ...aTotals },
    period_b: { from: periodB.from, to: periodB.to, ...bTotals },
    spending_difference_rupees: spentDiffRupees,
    spending_percent_change: percentChangeSpent,
    category_comparisons: categoryComparisons.slice(0, 8),
  };
}

/**
 * Tool 6: show_chart (Local tool)
 * Validates spec, enforces safety rules, and generates a local data snapshot.
 */
export async function executeShowChart(rawArgs: any): Promise<{
  result: { ok: boolean };
  chartSnapshot: ChartSnapshot;
}> {
  const args = ShowChartArgsSchema.parse(rawArgs);

  const { from, to } = range(args.from || undefined, args.to || undefined);
  let chartType = args.type;

  // Safety fix: Line chart grouped by category is invalid; fallback to bar
  if (chartType === 'line' && args.group_by === 'category') {
    chartType = 'bar';
  }

  const db = await getDatabase();
  const dbType = args.metric === 'income' ? 'in' : 'out';

  const snapshotData: {
    label: string;
    value: number;
    color?: string;
    percent?: number;
  }[] = [];

  if (args.group_by === 'category' || chartType === 'pie') {
    // Category aggregation
    const rows = await db.getAllAsync<{ name: string; color: string; total: number }>(
      `SELECT c.name, c.color, SUM(t.amount) as total
       FROM transactions t
       JOIN categories c ON t.category_id = c.id
       WHERE t.type = ? AND t.date >= ? AND t.date <= ? AND (? IS NULL OR c.name=? COLLATE NOCASE)
       GROUP BY c.id
       ORDER BY total DESC;`,
      dbType,
      from,
      to,
      args.category ?? null,
      args.category ?? null,
    );

    const totalPaiseAll = rows.reduce((acc, r) => acc + r.total, 0);

    if (chartType === 'pie') {
      // Max 6 slices: top 5 + "Others"
      const top5 = rows.slice(0, 5);
      const rest = rows.slice(5);

      for (const r of top5) {
        snapshotData.push({
          label: r.name,
          value: paiseToRupees(r.total),
          color: r.color,
          percent: totalPaiseAll > 0 ? Math.round((r.total / totalPaiseAll) * 100) : 0,
        });
      }

      if (rest.length > 0) {
        const otherPaise = rest.reduce((acc, r) => acc + r.total, 0);
        snapshotData.push({
          label: 'Others',
          value: paiseToRupees(otherPaise),
          color: '#94A3B8',
          percent: totalPaiseAll > 0 ? Math.round((otherPaise / totalPaiseAll) * 100) : 0,
        });
      }
    } else {
      // Bar chart by category
      for (const r of rows) {
        snapshotData.push({
          label: r.name,
          value: paiseToRupees(r.total),
          color: r.color,
          percent: totalPaiseAll > 0 ? Math.round((r.total / totalPaiseAll) * 100) : 0,
        });
      }
    }
  } else {
    const unit = unitFor(from, to, args.group_by ?? 'day');
    for (const p of await series(from, to, unit, args.category)) {
      snapshotData.push({ label: p.label, value: paiseToRupees(p[args.metric ?? 'expense']) });
    }
  }

  const today = getTodayDateString();

  const snapshot: ChartSnapshot = {
    type: chartType,
    title: args.title,
    metric: args.metric || 'expense',
    from,
    to,
    created_date: today,
    data: snapshotData,
  };

  return {
    result: { ok: true },
    chartSnapshot: snapshot,
  };
}

function range(a?: string | null, b?: string | null) {
  const r = normalizeDateRange(a ?? undefined, b ?? undefined);
  if (r.adjustedNote) throw Error('Invalid range');
  return r;
}
