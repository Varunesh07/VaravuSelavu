import { TextInput } from 'react-native';
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme';
import { useDataStore } from '../../src/store/dataStore';
import { dashboard, Dashboard, periods, validPeriod } from '../../src/db/dashboard';
import { getSetting, setSetting } from '../../src/services/settings';
import { PeriodCharts } from '../../src/components/PeriodCharts';
import { formatINR } from '../../src/utils/money';
import { router, useFocusEffect } from 'expo-router';
import { createChat } from '../../src/db/chats';
import { Pressable, Alert } from 'react-native';
import { BalanceCard } from '../../src/components/BalanceCard';
import { PandaBanner } from '../../src/components/PandaBanner';
import { RecentTransactions } from '../../src/components/RecentTransactions';
import { BackupReminderCard } from '../../src/components/BackupReminderCard';
import { FirstLaunchRestoreModal } from '../../src/components/FirstLaunchRestoreModal';
import { formatDisplayDate, getTodayDateString } from '../../src/utils/dates';

export default function HomeScreen() {
  const { colors, typography, spacing } = useTheme();
  const dataVersion = useDataStore((s) => s.dataVersion);

  const [custom, showCustom] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const selectPeriod = (p: string) => {
    if (!validPeriod(p)) {
      Alert.alert('Use YYYY-MM-DD dates in order, up to 366 days.');
      return;
    }
    showCustom(false);
    if (period === p) return;
    setData(undefined);
    setPeriod(p);
    setSetting('dashboardPeriod', p).catch(() =>
      Alert.alert('Period preference could not be saved'),
    );
  };
  const [period, setPeriod] = useState('');
  const [data, setData] = useState<Dashboard>();
  const [refreshing, setRefreshing] = useState(false);
  const [revision, reload] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    getSetting('dashboardPeriod')
      .then((p) => setPeriod(p && validPeriod(p) ? p : periods[2]))
      .catch(() => setPeriod(periods[2]));
  }, []);
  useFocusEffect(
    React.useCallback(() => {
      reload((n) => n + 1);
    }, []),
  );
  useEffect(() => {
    if (!period) return;
    let live = true;
    setError(false);
    dashboard(period)
      .then((d) => {
        if (live) setData(d);
      })
      .catch(() => {
        if (live) setError(true);
      })
      .finally(() => {
        if (live) setRefreshing(false);
      });
    return () => {
      live = false;
    };
  }, [dataVersion, period, revision]);
  const onRefresh = () => {
    setRefreshing(true);
    reload((n) => n + 1);
  };
  const voice = async () => {
    try {
      const id = await createChat('Voice entry');
      router.push({ pathname: '/chat/[id]', params: { id: String(id), voice: '1' } });
    } catch {
      Alert.alert('Unable to open voice entry');
    }
  };

  const todayStr = getTodayDateString();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top']}
    >
      <FirstLaunchRestoreModal />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingHorizontal: spacing.screenPadding }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        {/* Header with App Title & Date */}
        <View style={styles.header}>
          <View>
            <Text style={[typography.title, { color: colors.text }]}>Varavuselavu</Text>
            <Text style={[typography.caption, { color: colors.textMuted, marginTop: 2 }]}>
              {formatDisplayDate(todayStr, { showTodayText: true })}
            </Text>
          </View>
          <Pressable accessibilityRole="button" style={{ paddingVertical: 14 }} onPress={voice}>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>Voice entry</Text>
          </Pressable>
        </View>

        {/* Gentle Backup Folder Reminder Card */}
        <BackupReminderCard />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {periods.map((p) => (
            <Pressable
              key={p}
              accessibilityRole="button"
              accessibilityState={{ selected: p === period }}
              onPress={() => selectPeriod(p)}
              style={{
                backgroundColor: p === period ? colors.primary : colors.card,
                borderRadius: 14,
                padding: 13,
              }}
            >
              <Text style={{ color: p === period ? 'white' : colors.text }}>{p}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              setStart(data?.from ?? todayStr);
              setEnd(data?.to ?? todayStr);
              showCustom(!custom);
            }}
            style={{ padding: 13 }}
          >
            <Text style={{ color: colors.primary, fontWeight: '700' }}>Custom dates</Text>
          </Pressable>
        </View>
        {custom && (
          <View
            style={{
              padding: 12,
              backgroundColor: colors.card,
              borderRadius: 12,
              marginBottom: 10,
            }}
          >
            <Text style={{ color: colors.text }}>From and to · YYYY-MM-DD</Text>
            <TextInput
              accessibilityLabel="Start date"
              style={{ color: colors.text, minHeight: 46 }}
              value={start}
              onChangeText={setStart}
            />
            <TextInput
              accessibilityLabel="End date"
              style={{ color: colors.text, minHeight: 46 }}
              value={end}
              onChangeText={setEnd}
            />
            <Pressable
              style={{ paddingVertical: 14 }}
              onPress={() => selectPeriod(start + '/' + end)}
            >
              <Text style={{ color: colors.primary }}>Apply dates</Text>
            </Pressable>
          </View>
        )}
        {error ? (
          <Text style={{ color: colors.expense }}>Could not load totals. Pull down to retry.</Text>
        ) : !data ? (
          <Text style={{ color: colors.text }}>Loading…</Text>
        ) : (
          <>
            <Text style={{ color: colors.textMuted, marginBottom: 10 }}>
              {data.from} – {data.to}
            </Text>
            <BalanceCard
              totalIncomePaise={data.income}
              totalExpensePaise={data.expense}
              netPaise={data.net}
            />
            <Text style={{ color: colors.text, marginBottom: 12 }}>
              All-time recorded balance · {formatINR(data.all)}
            </Text>
            <PandaBanner totalIncomePaise={data.income} totalExpensePaise={data.expense} />
            <PeriodCharts key={period} data={data} />
            <RecentTransactions transactions={data.recent} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingVertical: 12,
    paddingBottom: 110, // Avoid overlap with floating bottom pill bar
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
});
