import type { Draft, Entry } from '../services/actions';
import { formatDisplayDate } from './dates';
import { formatINR, toPaise } from './money';

export function receiptPreview(content: string) {
  const match =
    /^(Panda|Archived) (create|update|delete) #\d+ · (committed|reversed|cancelled|pending)\b/.exec(
      content,
    );
  if (!match)
    return content.replace(/^Review receipt #\d+ above/, 'Review the matching receipt above');
  const [, source, kind, state] = match;
  const result =
    state === 'pending'
      ? 'Previous proposal'
      : state === 'cancelled'
        ? 'Cancelled'
        : state === 'reversed'
          ? kind === 'delete'
            ? 'Transaction restored'
            : 'Change undone'
          : kind === 'create'
            ? 'Transaction added'
            : kind === 'update'
              ? 'Transaction updated'
              : 'Transaction deleted';
  return source === 'Archived' ? 'Archived · ' + result : result;
}

export function actionHeading(d: Draft, state: string) {
  const batch = d.entries.length > 1;
  const type = d.entries[0]?.type ?? (d.before[0]?.type === 'in' ? 'income' : 'expense');
  const noun = batch ? 'Transactions' : type === 'income' ? 'Income' : 'Expense';
  if (state === 'cancelled') return 'Cancelled · No changes made';
  if (state === 'reversed')
    return d.kind === 'delete'
      ? noun + ' restored'
      : d.kind === 'update'
        ? 'Update undone'
        : noun + ' removed';
  if (state === 'committed')
    return noun + (d.kind === 'delete' ? ' deleted' : d.kind === 'update' ? ' updated' : ' added');
  if (d.choices) return 'Which transaction did you mean?';
  if (d.kind === 'delete') return 'Delete this ' + type + '?';
  if (d.kind === 'update') return 'Review your changes';
  return batch ? 'Review ' + d.entries.length + ' transactions' : 'Add this ' + type + '?';
}

export function comparison(original: Entry, proposed: Entry) {
  const fields = ['amount', 'category', 'date', 'note', 'type'] as const;
  const display = (e: Entry, key: keyof Entry) => {
    if (key === 'amount') return formatINR(toPaise(e.amount));
    if (key === 'date') return formatDisplayDate(e.date);
    if (key === 'type') return e.type === 'income' ? 'Income' : 'Expense';
    return e[key] || 'No note';
  };
  return fields
    .map((key) => ({
      label: key[0].toUpperCase() + key.slice(1),
      before: display(original, key),
      after: display(proposed, key),
    }))
    .filter((row) => row.before !== row.after);
}
