import { Ionicons } from '@expo/vector-icons';
import { actionHeading, comparison } from '../utils/actionDisplay';
import { formatDisplayDate } from '../utils/dates';
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, TextInput, Alert } from 'react-native';
import {
  Action,
  Draft,
  Entry,
  choose,
  loadAction,
  decide,
  asEntry,
  revise,
} from '../services/actions';
import { getCategories, Category } from '../db/categories';
import { getAllTimeTotals } from '../db/stats';
import { formatINR, toPaise } from '../utils/money';
import { useTheme } from '../theme';
import { useDataStore } from '../store/dataStore';
import { Panda, PandaReaction } from './panda/Panda';
import { getPostSaveReaction } from '../utils/pandaMood';

export function ActionCard({
  message,
  onChange,
}: {
  message: number;
  onChange: () => Promise<void>;
}) {
  const { colors, isDark } = useTheme();
  const [row, setRow] = useState<Action | null>(null);
  const [draft, setDraft] = useState<Draft>();
  const [cats, setCats] = useState<Category[]>([]);
  const [editing, edit] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [reaction, react] = useState<PandaReaction>();
  useEffect(() => {
    let live = true;
    loadAction(message)
      .then(async (a) => {
        if (!live) return;
        if (!a) {
          fail('This receipt is no longer available.');
          return;
        }
        setRow(a);
        setDraft(JSON.parse(a.payload));
        if (a.state === 'pending') {
          const options = await getCategories();
          if (live) setCats(options);
        }
      })
      .catch(() => fail('Unable to load receipt.'));
    return () => {
      live = false;
    };
  }, [message]);
  const label = { color: colors.text };
  if (!row || !draft) return <Text style={label}>{error || 'Loading transaction…'}</Text>;
  const pending = row.state === 'pending';
  const accent = isDark ? '#B89AFF' : colors.primary;
  const muted = { color: colors.textMuted, fontSize: 13 };
  const bold = { color: colors.text, fontWeight: '700' as const, fontSize: 16 };
  const panel = { backgroundColor: colors.cardAlt, padding: 12, borderRadius: 14, gap: 6 };
  const flow = {
    flexDirection: 'row' as const,
    flexWrap: 'wrap' as const,
    gap: 8,
    alignItems: 'center' as const,
  };
  const button = (
    title: string,
    onPress: () => void,
    tone: 'primary' | 'danger' | 'quiet' | 'remove' = 'quiet',
  ) => {
    const solid = tone === 'danger' || tone === 'primary';
    return (
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={onPress}
        style={({ pressed }) => ({
          minHeight: 46,
          justifyContent: 'center',
          alignItems: 'center',
          opacity: pressed || busy ? 0.6 : 1,
          borderRadius: 12,
          paddingHorizontal: 12,
          paddingVertical: 8,
          backgroundColor: tone === 'danger' ? '#C92A38' : solid ? '#7033D5' : colors.cardAlt,
        })}
      >
        <Text
          style={{
            fontWeight: '700',
            color: solid ? 'white' : tone === 'remove' ? colors.expense : accent,
          }}
        >
          {title}
        </Text>
      </Pressable>
    );
  };
  const summary = (e: Entry, icon?: string, color?: string, selectable = false) => {
    const category = cats.find(
      (c) => c.name === e.category && c.type === (e.type === 'income' ? 'in' : 'out'),
    );
    const tint = color || category?.color || accent;
    return (
      <View style={panel}>
        <View style={{ flexDirection: 'row', gap: 9, alignItems: 'center' }}>
          <View style={{ padding: 8, borderRadius: 12, backgroundColor: colors.card }}>
            <Ionicons
              name={(icon || category?.icon || 'receipt-outline') as keyof typeof Ionicons.glyphMap}
              size={19}
              color={tint}
            />
          </View>
          <Text style={[bold, { flex: 1 }]}>{e.note.trim() || e.category}</Text>
          {selectable && <Ionicons name="chevron-forward" color={accent} size={18} />}
        </View>
        <View style={flow}>
          <Text style={[bold, { fontSize: 20 }]}>{formatINR(toPaise(e.amount))}</Text>
          <Text
            style={{
              color: e.type === 'income' ? colors.income : colors.expense,
              fontWeight: '600',
            }}
          >
            {e.type === 'income' ? 'Income' : 'Expense'}
          </Text>
        </View>
        <Text style={muted}>
          {e.note.trim() ? e.category + ' · ' : ''}
          {formatDisplayDate(e.date)}
        </Text>
      </View>
    );
  };
  async function save(d: Draft) {
    setBusy(true);
    fail('');
    try {
      const updated = await revise(row!, d);
      setRow(updated);
      setDraft(JSON.parse(updated.payload));
      edit(-1);
    } catch {
      fail('Check amount, date and category. Reopen the chat if the proposal changed.');
    } finally {
      setBusy(false);
    }
  }
  async function run(mode: 'confirm' | 'undo' | 'cancel') {
    setBusy(true);
    fail('');
    try {
      const saved = await decide(row!, mode, draft);
      setRow(saved);
      setDraft(JSON.parse(saved.payload));
      onChange().catch(() => fail('Receipt changed. Reopen the chat to refresh.'));
      if (mode !== 'cancel') {
        try {
          useDataStore.getState().bumpDataVersion();
          const totals = await getAllTimeTotals();
          const last = draft!.entries.at(-1);
          react(
            mode === 'undo' || !last
              ? 'happy'
              : getPostSaveReaction(
                  last.type === 'income' ? 'in' : 'out',
                  totals.totalIncomePaise,
                  totals.totalExpensePaise,
                ),
          );
          setTimeout(() => react(undefined), 2400);
        } catch {
          fail('Saved. Refresh the app and check your backup.');
        }
      }
    } catch (e) {
      fail(e instanceof Error ? 'Failed · ' + e.message : 'Action failed. Check your history.');
    } finally {
      setBusy(false);
    }
  }
  const original = draft.before[0];
  const committed = row.state === 'committed';
  const deleting = draft.kind === 'delete';
  const reversed = row.state === 'reversed';
  const changes =
    original && draft.entries[0] ? comparison(asEntry(original), draft.entries[0]) : [];
  const headingIcon = committed
    ? 'checkmark-circle'
    : reversed
      ? 'arrow-undo-circle'
      : !pending
        ? 'close-circle-outline'
        : deleting
          ? 'trash-outline'
          : 'create-outline';
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Ionicons
          size={22}
          name={headingIcon}
          color={committed ? colors.income : pending && deleting ? colors.expense : accent}
        />
        <Text
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          style={[bold, { flex: 1, fontSize: 17 }]}
        >
          {actionHeading(draft, row.state)}
        </Text>
      </View>
      {reaction && <Panda size={58} reaction={reaction} animated />}
      {pending &&
        draft.choices?.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            disabled={busy || !cats.length}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
            onPress={() => {
              try {
                void save(choose(draft, t, cats));
              } catch {
                fail('Choose a compatible category in a new request.');
              }
            }}
          >
            {summary(asEntry(t), t.category_icon, t.category_color, true)}
          </Pressable>
        ))}
      {deleting &&
        original &&
        summary(asEntry(original), original.category_icon, original.category_color)}
      {deleting && original?.photo_uri && pending && (
        <Text style={muted}>The photo stays available for undo while this receipt is kept.</Text>
      )}
      {draft.entries.map((e, i) => {
        const change = (fields: Partial<Entry>) =>
          setDraft({
            ...draft,
            entries: draft.entries.map((v, j) => (i === j ? { ...v, ...fields } : v)),
          });
        const saved = draft.after?.[i];
        const showOriginal = original && (reversed || row.state === 'cancelled');
        return (
          <View key={i} style={{ gap: 8 }}>
            {editing !== i &&
              (showOriginal
                ? summary(asEntry(original), original.category_icon, original.category_color)
                : summary(e, saved?.category_icon, saved?.category_color))}
            {draft.kind === 'update' &&
              editing !== i &&
              (pending || committed) &&
              changes.map((field) => (
                <View key={field.label} style={{ gap: 5 }}>
                  <Text style={muted}>
                    {field.label} · {pending ? 'Current → Proposed' : 'Previous → Updated'}
                  </Text>
                  <View style={flow}>
                    <Text
                      accessibilityLabel={'Previous ' + field.label + ' ' + field.before}
                      style={{ color: colors.textMuted, flexShrink: 1 }}
                    >
                      {field.before}
                    </Text>
                    <Ionicons name="arrow-forward" size={16} color={accent} />
                    <Text
                      accessibilityLabel={'Updated ' + field.label + ' ' + field.after}
                      style={{ color: accent, fontWeight: '700', flexShrink: 1 }}
                    >
                      {field.after}
                    </Text>
                  </View>
                </View>
              ))}
            {pending && draft.kind === 'update' && editing < 0 && !changes.length && (
              <Text style={muted}>No changes yet. Tap Edit to change a field.</Text>
            )}
            {pending && editing === i && (
              <>
                {(['amount', 'date', 'note'] as const).map((k) => (
                  <View key={k}>
                    <Text style={muted}>
                      {k === 'amount'
                        ? 'Amount in rupees'
                        : k === 'date'
                          ? 'Date (YYYY-MM-DD)'
                          : 'Note'}
                    </Text>
                    <TextInput
                      accessibilityLabel={k}
                      keyboardType={k === 'amount' ? 'decimal-pad' : 'default'}
                      style={[
                        label,
                        { borderBottomWidth: 1, borderColor: colors.border, minHeight: 46 },
                      ]}
                      value={e[k]}
                      onChangeText={(v) => change({ [k]: v })}
                    />
                  </View>
                ))}
                {button('Switch to ' + (e.type === 'income' ? 'expense' : 'income'), () =>
                  change({ type: e.type === 'income' ? 'expense' : 'income', category: '' }),
                )}
                <Text style={muted}>Category</Text>
                <View style={flow}>
                  {cats
                    .filter((c) => c.type === (e.type === 'income' ? 'in' : 'out'))
                    .map((c) => (
                      <View key={c.id}>
                        {button(
                          c.name,
                          () => change({ category: c.name }),
                          e.category === c.name ? 'primary' : 'quiet',
                        )}
                      </View>
                    ))}
                </View>
              </>
            )}
            {pending && (editing < 0 || editing === i) && (
              <View style={flow}>
                {button(editing === i ? 'Done' : 'Edit', () =>
                  editing === i ? save(draft) : edit(i),
                )}
                {editing < 0 &&
                  draft.entries.length > 1 &&
                  button(
                    'Remove',
                    () => {
                      void save({ ...draft, entries: draft.entries.filter((_, j) => j !== i) });
                    },
                    'remove',
                  )}
              </View>
            )}
          </View>
        );
      })}
      {draft.entries.length > 1 &&
        (['income', 'expense'] as const)
          .filter((type) => draft.entries.some((e) => e.type === type))
          .map((type) => (
            <Text style={label} key={type}>
              Total {type} ·{' '}
              {formatINR(
                draft.entries.reduce(
                  (sum, e) => sum + (e.type === type ? toPaise(e.amount) : 0),
                  0,
                ),
              )}
            </Text>
          ))}
      {!!error && (
        <Text accessibilityRole="alert" style={label}>
          {error}
        </Text>
      )}
      {busy && <Text style={muted}>Working…</Text>}
      {pending &&
        !draft.choices &&
        editing < 0 &&
        (draft.kind !== 'update' || changes.length > 0) &&
        button(
          deleting
            ? original?.type === 'in'
              ? 'Delete income'
              : 'Delete expense'
            : draft.kind === 'update'
              ? 'Confirm update'
              : draft.entries.length > 1
                ? 'Save transactions'
                : 'Save transaction',
          () => run('confirm'),
          deleting ? 'danger' : 'primary',
        )}
      {pending && button('Cancel', () => run('cancel'))}
      {row.state === 'committed' &&
        button('Undo', () =>
          Alert.alert(
            deleting
              ? 'Restore this transaction?'
              : draft.kind === 'update'
                ? 'Undo this update?'
                : 'Remove the saved entries?',
            'Only unchanged records can be reversed.',
            [{ text: 'Cancel' }, { text: 'Confirm undo', onPress: () => run('undo') }],
          ),
        )}
    </View>
  );
}
