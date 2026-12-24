import { runMigrations, getDatabase } from '../db';
import { SCHEMA_V1_STATEMENTS } from '../db/schema';
import { getCategories } from '../db/categories';
import { prepare, decide, saveDraft, loadAction, Draft, choose, revise } from '../services/actions';
import { executeToolCall, executeTransactions, executeShowChart } from '../services/toolExecutor';
import { getTransactionById } from '../db/transactions';
import { series, bucket } from '../db/analytics';
import { toPaise } from '../utils/money';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: () => mockDb }));
const { DatabaseSync } = (globalThis as any).process.getBuiltinModule('node:sqlite');
let sql: any;
async function atomic(fn: any) {
  sql.exec('BEGIN');
  try {
    await fn(mockDb);
    sql.exec('COMMIT');
  } catch (e) {
    sql.exec('ROLLBACK');
    throw e;
  }
}
const mockDb: any = {
  execAsync: async (s: string) => sql.exec(s),
  runAsync: async (s: string, ...p: any[]) => {
    const r = sql.prepare(s).run(...p);
    return { ...r, lastInsertRowId: r.lastInsertRowid };
  },
  getFirstAsync: async (s: string, ...p: any[]) => sql.prepare(s).get(...p) ?? null,
  getAllAsync: async (s: string, ...p: any[]) => sql.prepare(s).all(...p),
  withTransactionAsync: atomic,
  withExclusiveTransactionAsync: atomic,
};
let cat: string;
beforeEach(async () => {
  sql = new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  await runMigrations(mockDb);
  await getDatabase();
  cat = (await getCategories({ type: 'out' }))[0].name;
  sql.exec("INSERT INTO chats VALUES(1,'test',1,1)");
});
afterEach(() => sql.close());
const data = () => ({
  type: 'expense',
  amount: '₹1,250.50',
  category: cat,
  date: '2024-02-29',
  note: 'tea',
});
const create = async (transactions: any[] = [data()]) =>
  (await prepare('prepare_transactions', { transactions }, [], 1)) as Draft;
async function record(d: Draft) {
  const id = sql
    .prepare("INSERT INTO messages(chat_id,role,content,created_at) VALUES(1,'assistant','test',1)")
    .run().lastInsertRowid;
  await saveDraft(id, d);
  return (await loadAction(id))!;
}
const count = () => sql.prepare('SELECT COUNT(*) n FROM transactions').get().n;
test.each(['1a', '1.999', '-1', '2.', '1,00', '90071992547409.92', '0', '1e2'])('reject %s', (s) =>
  expect(toPaise(s)).toBe(0),
);
test('Indian grouping', () => expect(toPaise('₹1,25,000.50')).toBe(12500050));
test.each([1, 2])('migrate v%i with data', async (version) => {
  sql.close();
  sql = new DatabaseSync(':memory:');
  for (const s of SCHEMA_V1_STATEMENTS) sql.exec(s);
  sql.exec(
    "INSERT INTO categories VALUES(1,'Test','out','a','b',1,0);INSERT INTO transactions VALUES(1,'out',50,1,'tea','2024-02-29',null,1,1)",
  );
  if (version === 1) sql.exec('ALTER TABLE transactions DROP COLUMN photo_uri');
  sql.exec('PRAGMA user_version=' + version);
  await runMigrations(mockDb);
  expect((await getTransactionById(1))?.amount).toBe(50);
  expect(sql.prepare('PRAGMA user_version').get().user_version).toBe(3);
});
test('persist, confirm once, undo batch', async () => {
  const row = await record(
    await create([
      data(),
      { ...data(), category: (await getCategories({ type: 'in' }))[0].name, type: 'income' },
    ]),
  );
  expect(count()).toBe(0);
  const saved = await decide((await loadAction(row.message_id))!, 'confirm');
  expect(count()).toBe(2);
  expect((await getTransactionById(1))?.amount).toBe(125050);
  await expect(decide(row, 'confirm')).rejects.toThrow();
  await decide(saved, 'undo');
  expect(count()).toBe(0);
});
test('batch rollback and cancellation', async () => {
  const d = await create([data(), data()]);
  const row = await record(d);
  d.entries[1].amount = '0';
  await expect(decide(row, 'confirm', d)).rejects.toThrow();
  expect(count()).toBe(0);
  await decide(row, 'cancel');
  await expect(decide(row, 'confirm')).rejects.toThrow();
});
test.each(['update', 'delete'])('%s with photo, reverse, stale conflict', async (kind) => {
  await decide(await record(await create()), 'confirm');
  sql.exec("UPDATE transactions SET photo_uri='photo.jpg'");
  const t = (await getTransactionById(1))!;
  const make = async () =>
    record(
      (await prepare(
        'prepare_' + kind + '_transaction',
        kind === 'update' ? { id: 1, changes: { amount: '3' } } : { id: 1 },
        [t],
        1,
      )) as Draft,
    );
  const stale = await make();
  const saved = await decide(await make(), 'confirm');
  expect((await getTransactionById(1))?.amount).toBe(kind === 'update' ? 300 : undefined);
  await decide(saved, 'undo');
  expect((await getTransactionById(1))?.photo_uri).toBe('photo.jpg');
  sql.exec("UPDATE transactions SET note='new'");
  await expect(decide(stale, 'confirm')).rejects.toThrow();
});
test('untrusted inputs', async () => {
  for (const change of [
    { amount: undefined },
    { date: '2025-02-29' },
    { category: 'fake' },
    { type: 'income' },
    { confirm: true },
  ]) {
    await expect(create([{ ...data(), ...change }])).rejects.toThrow();
  }
  await expect(prepare('prepare_delete_transaction', { id: 1 }, [], 1)).rejects.toThrow();
  expect((await executeToolCall('get_trend', { from: '2024-02-31' })).result.error).toBeTruthy();
});
test('sparse dates and Monday boundaries', async () => {
  expect(bucket('2025-01-01', 'week')).toBe('2024-12-30');
  expect(await series('2024-02-28', '2024-03-01', 'day')).toHaveLength(3);
  expect(await series('2024-02-28', '2024-03-01', 'month')).toHaveLength(2);
});
test('large chart totals, pagination and ambiguous choices', async () => {
  await decide(await record(await create()), 'confirm');
  sql.exec(
    "WITH RECURSIVE nums(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM nums WHERE x<3000) INSERT INTO transactions(type,amount,category_id,date,created_at,updated_at) SELECT type,100,category_id,date('2024-01-01','+'||(x%90)||' days'),1,1 FROM transactions,nums",
  );
  const dates = { from: '2024-01-01', to: '2024-03-31' };
  const chart = await executeShowChart({ ...dates, type: 'line', title: 'Tea', group_by: 'day' });
  expect(chart.chartSnapshot.data.reduce((a, p) => a + p.value, 0)).toBe(4250.5);
  const page = await executeTransactions({ ...dates, amount: '1', offset: 1, limit: 2 });
  expect(page.total_count).toBe(3000);
  const records = await Promise.all(page.transactions.map((t) => getTransactionById(t.id)));
  const d = (await prepare(
    'prepare_delete_transaction',
    { id: records[0]!.id },
    records as any,
    1,
  )) as Draft;
  expect(d.choices).toHaveLength(2);
  expect(choose(d, records[1]!, []).before[0]).toEqual(records[1]);
});

import { sendChatMessage } from '../services/ai';
import { dashboard } from '../db/dashboard';
import { getTodayDateString } from '../utils/dates';
import { shift } from '../db/analytics';
jest.mock('@react-native-community/netinfo', () => ({
  fetch: async () => ({ isConnected: true }),
}));
jest.mock('../services/aiKey', () => ({ getGroqApiKey: async () => 'mock' }));
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});
function response(name: string, args: unknown) {
  return {
    ok: true,
    json: async () => ({
      choices: [
        {
          message: {
            role: 'assistant',
            tool_calls: [
              { id: 'tool', type: 'function', function: { name, arguments: JSON.stringify(args) } },
            ],
          },
        },
      ],
    }),
  };
}
test.each(['Spent 150 yesterday', 'நேற்று 150 செலவு', 'Nethu 150 selavu'])(
  'mock native draft for %s',
  async (text) => {
    const date = shift(getTodayDateString(), -1);
    const fetcher = jest
      .fn()
      .mockRejectedValueOnce(Error('offline'))
      .mockResolvedValueOnce(
        response('prepare_transactions', { transactions: [{ ...data(), amount: '150', date }] }),
      );
    globalThis.fetch = fetcher;
    expect((await sendChatMessage(text)).canRetry).toBe(true);
    expect((await sendChatMessage(text)).draft?.entries[0].date).toBe(date);
    expect(JSON.parse(fetcher.mock.calls[1][1].body).messages[0].content).toContain(
      getTodayDateString(),
    );
    expect(count()).toBe(0);
  },
);
test('model confirmation gets a tool error and cannot write', async () => {
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(
      response('prepare_transactions', { transactions: [data()], confirmed: true }),
    )
    .mockResolvedValueOnce(response('prepare_transactions', { transactions: [data(), data()] }));
  globalThis.fetch = fetcher;
  expect((await sendChatMessage('tea and lunch')).draft?.entries).toHaveLength(2);
  const last = JSON.parse(fetcher.mock.calls[1][1].body).messages.at(-1);
  expect(last.tool_call_id).toBe('tool');
  expect(JSON.parse(last.content).error).toBeTruthy();
  expect(count()).toBe(0);
});
test('period math and comparison', async () => {
  await decide(await record(await create()), 'confirm');
  const d = await dashboard('Last 7 days', '2024-03-01');
  expect(d.net).toBe(-125050);
  expect(d.change).toBeNull();
  expect(d.categories[0].percent).toBe(100);
  expect(d.trend.at(-1)?.cumulative).toBe(125050);
  const next = await dashboard('Last 7 days', '2024-03-08');
  expect(next.change).toBe(-100);
  expect(next.recent).toHaveLength(0);
  expect(next.all).toBe(-125050);
});

import {
  BackupDataSchema,
  exportDatabaseSnapshot,
  restoreFromFile,
  writeBackupToFolder,
} from '../services/backup';
import { seal, unseal } from '../services/encryption';
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///storage/',
  getInfoAsync: async (uri: string) => ({ exists: mockFiles.has(uri) }),
  readAsStringAsync: async (uri: string) => mockFiles.get(uri),
  StorageAccessFramework: {
    readDirectoryAsync: async () => [...mockFiles.keys()].filter(uri => uri.startsWith('content://')),
    createFileAsync: async (_: string, n: string) => 'content://' + n,
    readAsStringAsync: async (u: string) => mockFiles.get(u),
    writeAsStringAsync: async (u: string, s: string) => {
      if (s === 'broken') throw Error('No space');
      mockFiles.set(u, s);
    },
  },
}));
jest.mock('expo-crypto', () => ({
  randomUUID: () => String(Math.random()),
  getRandomBytes: (n: number) => new Uint8Array(n).fill(7),
}));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('../store/dataStore', () => ({
  useDataStore: { getState: () => ({ bumpDataVersion: jest.fn() }) },
}));
test('versioned SAF writes and legacy restore', async () => {
  await decide(await record(await create()), 'confirm');
  const snapshot = await exportDatabaseSnapshot();
  expect(snapshot.actions?.[0].state).toBe('committed');
  for (const extra of [
    { schema_version: 4 },
    { categories: [] },
    { transactions: [{ ...snapshot.transactions[0], date: '2024-02-30' }] },
  ])
    expect(BackupDataSchema.safeParse({ ...snapshot, ...extra }).success).toBe(false);
  const content = JSON.stringify({ ...snapshot, schema_version: 1, actions: undefined });
  const file = await writeBackupToFolder('content://folder', 'backup.json', content);
  await expect(writeBackupToFolder('content://folder', 'backup.json', 'broken')).rejects.toThrow(
    'No space',
  );
  const uri = 'content://' + file.slice(0, -5);
  expect(mockFiles.get(uri)).toBe(content);
  sql.exec('DELETE FROM transactions');
  expect(await restoreFromFile(uri)).toEqual({ ok: true });
  expect(count()).toBe(1);
});
test('authenticated backup round trip and tampering', async () => {
  const password = 'test passphrase';
  const box = JSON.parse(await seal('₹120 டீ', password));
  expect(await unseal(box, password)).toBe('₹120 டீ');
  box.data = (box.data[0] === '0' ? '1' : '0') + box.data.slice(1);
  await expect(unseal(box, password)).rejects.toThrow();
}, 90000);

test('edited draft survives reload and a stale card cannot confirm', async () => {
  const d = await create();
  const row = await record(d);
  d.entries[0].amount = '200';
  await revise(row, d);
  await expect(decide(row, 'confirm')).rejects.toThrow();
  await decide((await loadAction(row.message_id))!, 'confirm');
  expect((await getTransactionById(1))?.amount).toBe(20000);
});
test('Groq search then prepare with the actual record ID', async () => {
  await decide(await record(await create()), 'confirm');
  const fetcher = jest
    .fn()
    .mockResolvedValueOnce(response('search_transactions', { search: 'tea' }))
    .mockResolvedValueOnce(
      response('prepare_update_transaction', { id: 1, changes: { amount: '200' } }),
    );
  globalThis.fetch = fetcher;
  const proposal = await sendChatMessage('Change tea to 200', [], 1);
  expect(proposal.draft?.before[0].id).toBe(1);
  expect((await getTransactionById(1))?.amount).toBe(125050);
  expect(proposal.draft?.entries[0].note).toBe('tea');
});
test('missing amount gets clarification', async () => {
  globalThis.fetch = jest
    .fn()
    .mockResolvedValueOnce(
      response('prepare_transactions', { transactions: [{ ...data(), amount: undefined }] }),
    );
  expect((await sendChatMessage('Spent on tea')).text).toMatch(/amount/);
});
test('income-only, custom dates and year boundary', async () => {
  await decide(
    await record(
      await create([
        { ...data(), category: (await getCategories({ type: 'in' }))[0].name, type: 'income' },
      ]),
    ),
    'confirm',
  );
  const d = await dashboard('2023-12-30/2024-03-01');
  expect(d.net).toBe(125050);
  expect(d.categories).toEqual([]);
  expect(d.trend.every((t) => !t.cumulative)).toBe(true);
  expect(d.trend[0].label).toBe('2023-12-25');
});

import { syncPhotosToBackupFolder } from '../services/photos';
test('photo sync verifies content, reuses the copy and reports missing files', async () => {
  const uri = 'file:///storage/memories/tx_1.jpg';
  mockFiles.set(uri, 'YWJj');
  const sync = () => syncPhotosToBackupFolder('content://folder', [uri, uri]);
  expect((await sync()).copied).toBe(1);
  expect((await sync()).skipped).toBe(1);
  expect((await syncPhotosToBackupFolder('content://folder', [uri + '.missing'])).failed).toBe(1);
});

test('lunch request retries an unavailable model and only drafts ₹200', async () => {
  const fetcher = jest.fn()
    .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { code: 'model_decommissioned' } }) })
    .mockResolvedValueOnce(response('prepare_transactions', {
      transactions: [{ ...data(), amount: '200', note: 'Lunch', date: getTodayDateString() }],
    }));
  globalThis.fetch = fetcher;
  const reply = await sendChatMessage('i ate lunch today for 200rs add it as expense');
  expect(fetcher.mock.calls.map(call => JSON.parse(call[1].body).model)).toEqual([
    'openai/gpt-oss-120b', 'openai/gpt-oss-20b',
  ]);
  expect(reply.draft?.entries[0]).toMatchObject({ type: 'expense', amount: '200', note: 'Lunch' });
  expect(count()).toBe(0);
});

test.each(['delete', 'update'])('merchant spelling and same-day %s selection', async (kind) => {
  const lunch = { ...data(), amount: '200', note: 'Lunch at SS Hyderabad Biryani' };
  await decide(await record(await create([lunch, { ...data(), amount: '100', note: '' }])), 'confirm');
  const tool = 'prepare_' + kind + '_transaction';
  const args = kind === 'update' ? { changes: { amount: '180' } } : {};
  globalThis.fetch = jest.fn()
    .mockResolvedValueOnce(response('search_transactions', { type: 'expense', limit: 1 }))
    .mockResolvedValueOnce(response(tool, { id: 2, ...args }))
    .mockResolvedValueOnce(response('search_transactions', { search: 'ss biriyani', type: 'expense' }))
    .mockResolvedValueOnce(response(tool, { id: 1, ...args }));
  const generic = await sendChatMessage(kind + ' the last expense');
  expect(generic.draft?.choices?.map(t => t.id)).toEqual([2, 1]);
  const specific = await sendChatMessage(kind + ' the last ss biriyani expense');
  expect(specific.draft?.before[0].amount).toBe(20000);
  expect(specific.draft?.before[0].id).toBe(1);
  expect(count()).toBe(2);
  await decide(await record(specific.draft!), 'confirm');
  expect((await getTransactionById(1))?.amount).toBe(kind === 'update' ? 18000 : undefined);
  expect((await getTransactionById(2))?.amount).toBe(10000);
});

import { getMessages } from '../db/chats';
import { actionHeading, comparison, receiptPreview } from '../utils/actionDisplay';
test('reopened receipts select native cards and hide internal references', async () => {
  const draft = await create();
  const row = await record(draft);
  expect((await getMessages(1))[0].has_action).toBe(1);
  const saved = await decide(row, 'confirm');
  const receipt = (await getMessages(1))[0];
  expect(receipt.has_action).toBe(1);
  expect(receiptPreview(receipt.content)).toBe('Transaction added');
  expect(actionHeading(draft, saved.state)).toBe('Expense added');
  await decide(saved, 'undo');
  expect(receiptPreview((await getMessages(1))[0].content)).toBe('Change undone');
  expect(receiptPreview('Archived delete #3 · reversed (read only)')).toBe('Archived · Transaction restored');
});
test('transaction comparison shows only effective changes', () => {
  const original = { ...data(), type:'expense' as const, amount:'200.00' };
  expect(comparison(original, {...original,amount:'200'})).toEqual([]);
  expect(comparison(original, {...original,amount:'250',note:''})).toEqual([
    {label:'Amount',before:'₹200',after:'₹250'},
    {label:'Note',before:'tea',after:'No note'},
  ]);
});
