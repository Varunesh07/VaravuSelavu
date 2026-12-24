import { z } from 'zod';
import { getCurrentYearMonth, getMonthRange } from '../utils/dates';

/**
 * Standard OpenAI Tool Definitions for Groq.
 */
const reads = [
  {
    type: 'function' as const,
    function: {
      name: 'get_spending_summary',
      description:
        'Get spending and income summary for a date range: total money in, total spent, net savings, transaction count, and top 3 expense categories. Dates are optional YYYY-MM-DD.',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: ['string', 'null'],
            description:
              'Start date in YYYY-MM-DD format (inclusive). Optional or null, defaults to start of current month.',
          },
          to: {
            type: ['string', 'null'],
            description:
              'End date in YYYY-MM-DD format (inclusive). Optional or null, defaults to end of current month.',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_category_breakdown',
      description:
        'Get category-wise breakdown of spending or income with exact amounts, transaction counts, and percentages calculated in SQL. Sorted from highest to lowest.',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: ['string', 'null'],
            description:
              'Start date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          to: {
            type: ['string', 'null'],
            description:
              'End date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          type: {
            type: ['string', 'null'],
            enum: ['expense', 'income', null],
            description: 'Whether to break down expenses or income. Default is expense.',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'get_trend',
      description:
        'Get spending trend over time grouped by day, week, or month (max 31 data points). Useful for seeing if spending is increasing or decreasing.',
      parameters: {
        type: 'object',
        properties: {
          from: {
            type: ['string', 'null'],
            description:
              'Start date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          to: {
            type: ['string', 'null'],
            description:
              'End date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          group_by: {
            type: ['string', 'null'],
            enum: ['day', 'week', 'month', null],
            description: 'How to group data points: day, week, or month.',
          },
          category: {
            type: ['string', 'null'],
            description: 'Optional category name to filter the trend (e.g. "Food & snacks").',
          },
        },
        required: [],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'compare_periods',
      description:
        'Compare spending between two date ranges (period A vs period B). Returns totals, difference, and category-level changes computed by SQL.',
      parameters: {
        type: 'object',
        properties: {
          from_a: {
            type: ['string', 'null'],
            description: 'Start date of Period A (e.g. last month).',
          },
          to_a: {
            type: ['string', 'null'],
            description: 'End date of Period A.',
          },
          from_b: {
            type: ['string', 'null'],
            description: 'Start date of Period B (e.g. this month).',
          },
          to_b: {
            type: ['string', 'null'],
            description: 'End date of Period B.',
          },
        },
        required: ['from_a', 'to_a', 'from_b', 'to_b'],
      },
    },
  },
  {
    type: 'function' as const,
    function: {
      name: 'show_chart',
      description:
        'Display an interactive chart to the user. Guidance: pie for category breakdown/share of whole; bar for comparing categories or months; line for trend over time. Local tool: app renders chart directly.',
      parameters: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['pie', 'bar', 'line'],
            description: 'Type of chart.',
          },
          title: {
            type: 'string',
            description: 'Short descriptive title for the chart (e.g. "December Expenses").',
          },
          metric: {
            type: ['string', 'null'],
            enum: ['expense', 'income', null],
            description: 'Whether to plot expense or income. Default is expense.',
          },
          group_by: {
            type: ['string', 'null'],
            enum: ['category', 'day', 'week', 'month', null],
            description:
              'Grouping dimension: category (for pie/bar), day/week/month (for line/bar).',
          },
          from: {
            type: ['string', 'null'],
            description:
              'Start date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          to: {
            type: ['string', 'null'],
            description:
              'End date in YYYY-MM-DD format. Optional or null, defaults to current month.',
          },
          category: {
            type: ['string', 'null'],
            description: 'Optional category name filter.',
          },
        },
        required: ['type', 'title'],
      },
    },
  },
];

/**
 * Zod validation schemas for AI-provided tool arguments.
 */
const DateStringSchema = z.iso.date().nullable().optional();

export const SpendingSummaryArgsSchema = z.strictObject({
  from: DateStringSchema,
  to: DateStringSchema,
});

export const CategoryBreakdownArgsSchema = z.strictObject({
  from: DateStringSchema,
  to: DateStringSchema,
  type: z.enum(['expense', 'income']).nullable().optional().default('expense'),
});

export const TrendArgsSchema = z.strictObject({
  from: DateStringSchema,
  to: DateStringSchema,
  group_by: z.enum(['day', 'week', 'month']).nullable().optional().default('day'),
  category: z.string().trim().min(1).nullable().optional(),
});

export const TransactionsArgsSchema = z.strictObject({
  from: DateStringSchema,
  to: DateStringSchema,
  category: z.string().trim().min(1).nullable().optional(),
  search: z.string().trim().min(1).nullable().optional().describe('Merchant or note keywords, e.g. SS biriyani. Words can appear separately.'),
  type: z.enum(['income', 'expense']).optional(),
  id: z.number().int().positive().optional(),
  amount: z.string().optional(),
  min_amount: z.string().optional(),
  max_amount: z.string().optional(),
  offset: z.number().int().nonnegative().default(0),
  sort: z.enum(['date_desc', 'amount_desc']).nullable().optional().default('date_desc'),
  limit: z.number().int().min(1).max(15).nullable().optional().default(10),
});

export const ComparePeriodsArgsSchema = z.strictObject({
  from_a: DateStringSchema.unwrap().unwrap(),
  to_a: DateStringSchema.unwrap().unwrap(),
  from_b: DateStringSchema.unwrap().unwrap(),
  to_b: DateStringSchema.unwrap().unwrap(),
});

export const ShowChartArgsSchema = z.strictObject({
  type: z.enum(['pie', 'bar', 'line']),
  title: z.string().min(1).max(60),
  metric: z.enum(['expense', 'income']).nullable().optional().default('expense'),
  group_by: z.enum(['category', 'day', 'week', 'month']).nullable().optional().default('category'),
  from: DateStringSchema,
  to: DateStringSchema,
  category: z.string().trim().min(1).nullable().optional(),
});

/**
 * Helper to normalize and validate a date range:
 * - If missing, defaults to current month.
 * - If from > to, swaps them.
 * - Caps maximum span to 366 days.
 */
export function normalizeDateRange(
  rawFrom?: string,
  rawTo?: string,
): {
  from: string;
  to: string;
  adjustedNote?: string;
} {
  const currentMonthRange = getMonthRange(getCurrentYearMonth());
  let from = rawFrom || currentMonthRange.from;
  let to = rawTo || currentMonthRange.to;
  let adjustedNote: string | undefined;

  // Swap if from > to
  if (from > to) {
    const temp = from;
    from = to;
    to = temp;
    adjustedNote = `Swapped inverted dates: ${from} to ${to}`;
  }

  // Cap span to 366 days
  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  const diffDays = Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));

  if (diffDays >= 366) {
    const adjustedFrom = new Date(toMs - 365 * 24 * 60 * 60 * 1000);
    const y = adjustedFrom.getFullYear();
    const m = String(adjustedFrom.getMonth() + 1).padStart(2, '0');
    const d = String(adjustedFrom.getDate()).padStart(2, '0');
    from = `${y}-${m}-${d}`;
    adjustedNote = `Requested range exceeded 366 days. Adjusted start date to ${from}`;
  }

  return { from, to, adjustedNote };
}

const id = z.number().int().positive();
export const entry = z.strictObject({
  type: z.enum(['income', 'expense']),
  amount: z.string().max(32).describe('Positive rupees, decimal string'),
  category: z.string().trim().min(1),
  note: z.string().max(1000),
  date: z.iso.date(),
});
export const actionSchemas = {
  prepare_transactions: z.strictObject({ transactions: z.array(entry).min(1).max(20) }),
  prepare_update_transaction: z.strictObject({ id, changes: entry.partial() }),
  prepare_delete_transaction: z.strictObject({ id }),
  prepare_undo_action: z.strictObject({ action_id: id.optional() }),
  get_categories: z.strictObject({}),
  search_transactions: TransactionsArgsSchema,
  get_transactions: TransactionsArgsSchema,
};
export const GROQ_TOOLS = [
  ...reads,
  ...Object.entries(actionSchemas).map(([name, schema]) => {
    const { $schema, ...parameters } = z.toJSONSchema(schema, { target: 'draft-7', io: 'input' });
    return {
      type: 'function',
      function: {
        name,
        parameters,
        description: name.startsWith('prepare')
          ? 'Prepare for local review only. Never commits. Use verified IDs.'
          : name === 'get_categories'
            ? 'Visible income (in) and expense (out) categories'
            : 'Search records with IDs. ' +
              (name === 'search_transactions'
                ? 'All dates by default. '
                : 'Current month by default. ') +
              'Amounts in rupees. Use offset for next page.',
      },
    };
  }),
];
