import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import Svg, { Line, Polyline, Rect, Circle } from 'react-native-svg';
import { PieChart } from 'react-native-gifted-charts';
import { Dashboard } from '../db/dashboard';
import { formatINR } from '../utils/money';
import { useTheme } from '../theme';

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors, radius } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: radius.card,
        padding: 16,
        marginBottom: 14,
        gap: 10,
      }}
    >
      <Text style={{ fontWeight: '700', fontSize: 17, color: colors.text }}>{title}</Text>
      {children}
    </View>
  );
}
function Trend({ data, bars = false }: { data: Dashboard; bars?: boolean }) {
  const { colors: c } = useTheme();
  const [running, setRunning] = useState(false);
  const [index, select] = useState(data.trend.length - 1);
  const [width, resize] = useState(240);
  const rows = data.trend;
  const i = Math.min(index, rows.length - 1);
  const values = rows.map((p) => (running ? p.cumulative : p.expense));
  const max = Math.max(...values, ...(bars ? rows.map((p) => p.income) : [0]));
  const step = width / rows.length;
  const x = (j: number) => step * (j + 0.5);
  const y = (v: number) => 150 - (v * 140) / (max || 1);
  const message =
    rows[i].label +
    ' · ' +
    (bars ? 'In ' + formatINR(rows[i].income) + ' · Out ' : '') +
    formatINR(values[i]);
  return (
    <Card title={bars ? 'Income and expenses' : running ? 'Cumulative spending' : 'Spending trend'}>
      {bars ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 15 }}>
          <Text style={{ color: c.income }}>● Income</Text>
          <Text style={{ color: c.expense }}>● Expenses</Text>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => setRunning(!running)}
          style={{ paddingVertical: 12 }}
        >
          <Text style={{ color: c.primary }}>
            Show {running ? 'per ' + data.unit : 'running total'}
          </Text>
        </Pressable>
      )}
      {!max ? (
        <Text style={{ color: c.textMuted }}>No activity for this chart.</Text>
      ) : (
        <>
          <Text style={{ color: c.textMuted }}>
            {formatINR(max)} ·{' '}
            {data.unit === 'week'
              ? 'Weeks start Monday'
              : data.unit === 'month'
                ? 'Monthly'
                : 'Daily'}
          </Text>
          <Pressable
            accessibilityRole="adjustable"
            accessibilityLabel={message}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) =>
              select(
                Math.max(
                  0,
                  Math.min(
                    rows.length - 1,
                    i + (e.nativeEvent.actionName === 'increment' ? 1 : -1),
                  ),
                ),
              )
            }
            onLayout={(e) => resize(e.nativeEvent.layout.width)}
            onPress={(e) =>
              select(
                Math.min(rows.length - 1, Math.max(0, Math.floor(e.nativeEvent.locationX / step))),
              )
            }
          >
            <Svg width={width} height={160} pointerEvents="none">
              {[10, 80, 150].map((v) => (
                <Line key={v} x1={0} x2={width} y1={v} y2={v} stroke={c.border} />
              ))}
              <Line
                x1={x(i)}
                x2={x(i)}
                y1={0}
                y2={150}
                stroke={c.textMuted}
                strokeDasharray="4 4"
              />
              {bars ? (
                rows.map((p, j) => (
                  <React.Fragment key={p.label}>
                    <Rect
                      x={x(j) - step * 0.39}
                      y={y(p.income)}
                      height={150 - y(p.income)}
                      width={step * 0.35}
                      fill={c.income}
                    />
                    <Rect
                      x={x(j) + step * 0.04}
                      y={y(p.expense)}
                      height={150 - y(p.expense)}
                      width={step * 0.35}
                      fill={c.expense}
                    />
                  </React.Fragment>
                ))
              ) : (
                <>
                  <Polyline
                    points={values.map((v, j) => x(j) + ',' + y(v)).join(' ')}
                    stroke={c.primary}
                    strokeWidth={2.5}
                    fill="none"
                  />
                  <Circle cx={x(i)} cy={y(values[i])} r={4} fill={c.primary} />
                </>
              )}
            </Svg>
          </Pressable>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <Text style={{ color: c.textMuted }}>{data.from}</Text>
            <Text style={{ color: c.textMuted }}>{data.to}</Text>
          </View>
          <Text accessibilityLiveRegion="polite" style={{ color: c.text, fontWeight: '600' }}>
            {message}
          </Text>
        </>
      )}
    </Card>
  );
}
export function PeriodCharts({ data: d }: { data: Dashboard }) {
  const { colors: c } = useTheme();
  const [expanded, expand] = useState(false);
  const slices = d.categories.slice(0, 5);
  const rest = d.categories.slice(5).reduce((a, p) => a + p.value, 0);
  if (rest)
    slices.push({
      name: 'Other',
      value: rest,
      color: c.textMuted,
      percent: Math.round((rest * 1000) / d.expense) / 10,
    });
  return (
    <>
      <Trend data={d} />
      <Trend data={d} bars />
      <Card title="Spending by category">
        {d.expense ? (
          <View style={{ alignItems: 'center' }}>
            <PieChart
              donut
              radius={88}
              innerRadius={61}
              innerCircleColor={c.card}
              data={slices}
              centerLabelComponent={() => (
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ width: 104, textAlign: 'center', color: c.text, fontWeight: '700' }}
                >
                  {formatINR(d.expense)}
                </Text>
              )}
            />
          </View>
        ) : (
          <Text style={{ color: c.textMuted }}>No expenses this period.</Text>
        )}
        {(expanded ? d.categories : slices).map((p, j) => (
          <Text key={j} style={{ color: c.text }}>
            <Text style={{ color: p.color }}>● </Text>
            {p.name} · {formatINR(p.value)} · {p.percent}%
          </Text>
        ))}
        {!!rest && (
          <Pressable style={{ paddingVertical: 12 }} onPress={() => expand(!expanded)}>
            <Text style={{ color: c.primary }}>{expanded ? 'Collapse' : 'All categories'}</Text>
          </Pressable>
        )}
      </Card>
      <Card title="Period insights">
        <Text style={{ color: c.text }}>
          {d.stats.n} transactions · {formatINR(d.average)} spent per day
        </Text>
        {!!d.expense && (
          <Text style={{ color: c.text }}>
            Largest expense {formatINR(d.stats.largest)} · Top category {d.categories[0]?.name}
          </Text>
        )}
        <Text style={{ color: c.text }}>
          {d.change === null
            ? 'No prior spending to compare'
            : (d.change > 0 ? '+' : '') + d.change + '% spending vs previous equal period'}
        </Text>
      </Card>
    </>
  );
}
