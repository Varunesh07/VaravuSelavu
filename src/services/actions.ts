import { cleanRetiredPhotos } from './photos';
import { z } from 'zod';
import type { SQLiteDatabase } from 'expo-sqlite';
import { getDatabase } from '../db';
import { getCategories, Category } from '../db/categories';
import {
  insertTransaction,
  updateTransaction,
  deleteTransaction,
  getTransactionById,
  TransactionWithCategory as Tx,
} from '../db/transactions';
import { entry, actionSchemas as schemas } from './tools';
import { toPaise } from '../utils/money';

export type Entry = z.infer<typeof entry>;
export type Draft = {
  kind: 'create' | 'delete' | 'update';
  before: Tx[];
  entries: Entry[];
  after?: Tx[];
  choices?: Tx[];
  changes?: Partial<Entry>;
};
export type Action = { id: number; message_id: number; state: string; payload: string };
export const asEntry = (t: Tx): Entry => ({
  type: t.type === 'in' ? 'income' : 'expense',
  category: t.category_name,
  amount: Math.floor(t.amount / 100) + '.' + String(t.amount % 100).padStart(2, '0'),
  date: t.date,
  note: t.note,
});
export function resolveEntry(raw: Entry, categories: Category[]) {
  const e = entry.parse(raw);
  const type = e.type === 'income' ? ('in' as const) : ('out' as const);
  const category = categories.find(
    (c) => !c.hidden && c.type === type && c.name.toLowerCase() === e.category.toLowerCase(),
  );
  if (!category) throw Error('Select an existing category for this transaction type.');
  const amount = toPaise(e.amount);
  if (!amount) throw Error('Please provide a positive amount with at most two decimal places.');
  return { type, amount, category_id: category.id, date: e.date, note: e.note };
}
export async function prepare(name: string, args: unknown, candidates: Tx[], chatId: number) {
  const categories = await getCategories();
  if (name === 'prepare_transactions') {
    const { transactions } = schemas.prepare_transactions.parse(args);
    transactions.forEach((t) => resolveEntry(t, categories));
    return { kind: 'create', entries: transactions, before: [] } satisfies Draft;
  }
  if (name === 'prepare_undo_action') {
    const { action_id } = schemas.prepare_undo_action.parse(args);
    const db = await getDatabase();
    const row = await db.getFirstAsync<Action>(
      "SELECT a.* FROM panda_actions a JOIN messages m ON m.id=a.message_id WHERE m.chat_id=? AND a.state='committed' AND (? IS NULL OR a.id=?) ORDER BY a.id DESC LIMIT 1",
      chatId,
      action_id ?? null,
      action_id ?? null,
    );
    if (!row) throw Error('No matching local receipt.');
    return { undo: row.id };
  }
  const update = name === 'prepare_update_transaction';
  if (!update && name !== 'prepare_delete_transaction') throw Error('Unknown tool');
  const { id } = update
    ? schemas.prepare_update_transaction.parse(args)
    : schemas.prepare_delete_transaction.parse(args);
  const changes = update ? schemas.prepare_update_transaction.parse(args).changes : undefined;
  if (changes && !Object.keys(changes).length) throw Error('Specify a change.');
  const target = candidates.find((t) => t.id === id);
  if (!target) throw Error('Search for the transaction first.');
  const draft: Draft = { kind: update ? 'update' : 'delete', before: [], entries: [], changes };
  if (candidates.length > 1) return { ...draft, choices: candidates };
  return choose(draft, target, categories);
}
export function choose(d: Draft, t: Tx, categories: Category[]): Draft {
  const entries = d.kind === 'update' ? [{ ...asEntry(t), ...d.changes }] : [];
  entries.forEach((e) => resolveEntry(e, categories));
  return { ...d, choices: undefined, before: [t], entries };
}
export async function loadAction(message: number) {
  return (await getDatabase()).getFirstAsync<Action>(
    'SELECT * FROM panda_actions WHERE message_id=?',
    message,
  );
}
export async function saveDraft(message: number, d: Draft) {
  const db = await getDatabase();
  await db.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync(
      "INSERT INTO panda_actions(message_id,state,payload) VALUES (?,'pending',?)",
      message,
      JSON.stringify(d),
    );
    await tx.runAsync(
      "UPDATE messages SET content='Expired proposal' WHERE id IN (SELECT message_id FROM panda_actions WHERE state='pending' ORDER BY id DESC LIMIT -1 OFFSET 50)",
    );
    await tx.runAsync(
      "DELETE FROM panda_actions WHERE state='pending' AND id NOT IN (SELECT id FROM panda_actions WHERE state='pending' ORDER BY id DESC LIMIT 50)",
    );
  });
}
export async function revise(row: Action, d: Draft) {
  const db = await getDatabase();
  const original: Draft = JSON.parse(row.payload);
  if (original.kind !== d.kind) throw Error(conflict);
  if (original.choices) {
    const target = original.choices.find((t) => t.id === d.before[0]?.id);
    if (!target) throw Error(conflict);
    original.before = [target];
    delete original.choices;
  }
  const categories = await getCategories();
  d.entries.forEach((e) => resolveEntry(e, categories));
  const payload = JSON.stringify({ ...original, entries: d.entries });
  const result = await db.runAsync(
    "UPDATE panda_actions SET payload=? WHERE id=? AND payload=? AND state='pending'",
    payload,
    row.id,
    row.payload,
  );
  if (!result.changes) throw Error(conflict);
  return { ...row, payload };
}
const conflict = 'Record changed or no longer available. Please start again.';
async function verify(db: SQLiteDatabase, t: Tx) {
  const current = await getTransactionById(t.id, db);
  if (!current || Object.keys(t).some((k) => current[k as keyof Tx] !== t[k as keyof Tx]))
    throw Error(conflict);
}
export async function decide(row: Action, mode: 'confirm' | 'cancel' | 'undo', review?: Draft) {
  const db = await getDatabase();
  const next = mode === 'undo' ? 'reversed' : mode === 'cancel' ? 'cancelled' : 'committed';
  const expected = mode === 'undo' ? 'committed' : 'pending';
  const d: Draft = JSON.parse(row.payload);
  await db.withExclusiveTransactionAsync(async (tx) => {
    const lock = await tx.runAsync(
      "UPDATE panda_actions SET state='executing' WHERE id=? AND state=? AND payload=?",
      row.id,
      expected,
      row.payload,
    );
    if (!lock.changes) throw Error(conflict);
    if (mode === 'confirm') {
      if (review) {
        if (d.choices) {
          const target = d.choices.find((t) => t.id === review.before[0]?.id);
          if (!target) throw Error(conflict);
          d.before = [target];
          delete d.choices;
        }
        d.entries = review.entries;
      }
      if (
        d.choices ||
        d.before.length !== (d.kind === 'create' ? 0 : 1) ||
        (d.kind === 'create'
          ? d.entries.length < 1 || d.entries.length > 20
          : d.entries.length !== (d.kind === 'delete' ? 0 : 1))
      )
        throw Error(conflict);
      for (const t of d.before) await verify(tx, t);
      if (d.kind === 'delete') await deleteTransaction(d.before[0].id, tx);
      d.after = [];
      const categories = await tx.getAllAsync<Category>('SELECT * FROM categories WHERE hidden=0');
      for (const e of d.entries) {
        const input = resolveEntry(e, categories);
        const id = d.kind === 'create' ? await insertTransaction(input, tx) : d.before[0].id;
        if (d.kind === 'update')
          await updateTransaction(
            id,
            { ...input, note: input.note === d.before[0].note ? undefined : input.note },
            tx,
          );
        const saved = await getTransactionById(id, tx);
        if (!saved) throw Error(conflict);
        d.after.push(saved);
      }
    }
    if (mode === 'undo') {
      for (const t of d.after ?? []) await verify(tx, t);
      if (d.kind === 'create') for (const t of d.after!) await deleteTransaction(t.id, tx);
      for (const t of d.before) {
        if (
          !(await tx.getFirstAsync(
            'SELECT id FROM categories WHERE id=? AND name=? AND type=?',
            t.category_id,
            t.category_name,
            t.type,
          ))
        )
          throw Error(conflict);
        if (d.kind === 'update') await updateTransaction(t.id, t, tx);
        else
          await tx.runAsync(
            'INSERT INTO transactions(id,type,amount,category_id,note,date,photo_uri,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
            t.id,
            t.type,
            t.amount,
            t.category_id,
            t.note,
            t.date,
            t.photo_uri ?? null,
            t.created_at,
            Date.now(),
          );
      }
    }
    await tx.runAsync(
      'UPDATE panda_actions SET state=?,payload=? WHERE id=?',
      next,
      JSON.stringify(d),
      row.id,
    );
    const ids = (d.after?.length ? d.after : d.before).map((t) => t.id);
    await tx.runAsync(
      'UPDATE messages SET content=? WHERE id=?',
      'Panda ' +
        d.kind +
        ' #' +
        row.id +
        ' · ' +
        next +
        (ids.length ? ' · record IDs ' + ids.join(', ') : ''),
      row.message_id,
    );
    await tx.runAsync(
      "DELETE FROM panda_actions WHERE state!='pending' AND id NOT IN (SELECT id FROM panda_actions WHERE state!='pending' ORDER BY id DESC LIMIT 50)",
    );
  });
  await cleanRetiredPhotos().catch(() => {});
  return { ...row, state: next, payload: JSON.stringify(d) };
}
