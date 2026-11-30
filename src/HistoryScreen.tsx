import { SafeAreaView } from 'react-native-safe-area-context';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { api, Mood, Period } from './api';
import { dailyIntensity } from './history';
import { getPending, pendingMood, removePendingRecord } from './offlineQueue';
import { customizationColors } from './customizations';
import type { CustomThemeId } from './customizations';

function localDayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dayHeading(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (localDayKey(value) === localDayKey(today.toISOString())) return 'Hoje';
  if (localDayKey(value) === localDayKey(yesterday.toISOString())) return 'Ontem';
  const formatted = date.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  return formatted.charAt(0).toLocaleUpperCase('pt-BR') + formatted.slice(1);
}

export default function HistoryScreen({
  token,
  userId = '',
  onBack,
  onEdit = () => undefined,
  darkMode = false,
  selectedColorTheme = 'classic',
}: {
  token: string;
  userId?: string;
  onBack: () => void;
  onEdit?: (entry: Mood) => void;
  darkMode?: boolean;
  selectedColorTheme?: CustomThemeId;
}) {
  const [period, setPeriod] = useState<Period>('week');
  const [entries, setEntries] = useState<Mood[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const customAccent = customizationColors(selectedColorTheme, darkMode);
  const theme = darkMode
    ? {
        background: '#111A18',
        surface: '#1C2925',
        text: '#F1F5F2',
        textMuted: '#B5C4BD',
        border: '#34473F',
        accent: customAccent.accent,
        accentSoft: customAccent.soft,
        danger: '#F0A6A0',
        dangerSoft: '#382825',
      }
    : {
        background: '#F5F7F4',
        surface: '#ffffff',
        text: '#24332F',
        textMuted: '#65746F',
        border: '#E0E8E2',
        accent: customAccent.accent,
        accentSoft: customAccent.soft,
        danger: '#B65A51',
        dangerSoft: '#F8ECEA',
      };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setEntries([]);
    Promise.all([api.history(token, period), getPending(userId)])
      .then(([result, pending]) => {
        if (active) {
          const offline = pending.map(pendingMood).filter((entry): entry is Mood => entry !== null);
          const cutoff = Date.now() - (period === 'week' ? 7 : 30) * 24 * 60 * 60 * 1000;
          const recentOffline = offline.filter(entry => new Date(entry.criado_em).getTime() >= cutoff);
          setEntries([...recentOffline, ...result.registros].sort((a, b) => b.criado_em.localeCompare(a.criado_em)));
        }
      })
      .catch(async reason => {
        if (active) {
          const pending = await getPending(userId).catch(() => []);
          const offline = pending.map(pendingMood).filter((entry): entry is Mood => entry !== null);
          if (offline.length) setEntries(offline);
          else setError(reason.message);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [token, userId, period, reload]);
  const points = dailyIntensity(entries);
  const groupedEntries = Array.from(entries.reduce((groups, entry) => {
    const key = localDayKey(entry.criado_em);
    const group = groups.get(key) || [];
    group.push(entry);
    groups.set(key, group);
    return groups;
  }, new Map<string, Mood[]>()).values()).map(group => group.sort((a, b) => a.criado_em.localeCompare(b.criado_em)));
  function confirmDelete(entry: Mood) {
    Alert.alert('Excluir registro?', 'Esta ação não pode ser desfeita.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Excluir', style: 'destructive', onPress: async () => {
        try {
          const wasPending = await removePendingRecord(userId, entry.id);
          if (!wasPending) await api.deleteMood(token, entry.id);
          setEntries(current => current.filter(item => item.id !== entry.id));
        } catch (reason) {
          Alert.alert('Não foi possível excluir', reason instanceof Error ? reason.message : 'Tente novamente.');
        }
      } },
    ]);
  }
  return (
    <SafeAreaView
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { backgroundColor: theme.background },
        ]}
      >
        <Text style={[styles.title, { color: theme.text }]}>
          Histórico de humor
        </Text>
        <View style={styles.row}>
          {(['week', 'month'] as const).map(value => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: period === value }}
              style={[
                styles.filter,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.border,
                },
                period === value && {
                  backgroundColor: theme.accentSoft,
                  borderColor: theme.accent,
                },
              ]}
              onPress={() => setPeriod(value)}
            >
              <Text style={{ color: theme.text }}>
                {value === 'week' ? 'Últimos 7 dias' : 'Últimos 30 dias'}
              </Text>
            </Pressable>
          ))}
        </View>
        {loading ? (
          <ActivityIndicator accessibilityLabel="Carregando histórico" />
        ) : error ? (
          <View>
            <Text accessibilityRole="alert" style={{ color: theme.text }}>
              {error}
            </Text>
            <Pressable
              style={[styles.button, { backgroundColor: theme.accentSoft }]}
              onPress={() => setReload(value => value + 1)}
            >
              <Text style={{ color: theme.text }}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : entries.length === 0 ? (
          <Text style={[styles.empty, { color: theme.textMuted }]}>
            Sem registros neste período. Registre como você está se sentindo
            para começar.
          </Text>
        ) : (
          <>
            <Text style={[styles.subtitle, { color: theme.text }]}>
              Intensidade média por dia
            </Text>
            <Text style={[styles.help, { color: theme.textMuted }]}>
              Escala de 1 a 5. A intensidade não indica se o humor foi positivo
              ou negativo.
            </Text>
            <ScrollView
              horizontal
              accessibilityLabel="Gráfico de intensidade média"
            >
              <View style={styles.chart}>
                {points.map(point => (
                  <View
                    key={point.day}
                    style={styles.column}
                    accessible
                    accessibilityLabel={
                      point.label +
                      ': intensidade média ' +
                      point.average.toFixed(1)
                    }
                  >
                    <Text style={{ color: theme.text }}>
                      {point.average.toFixed(1)}
                    </Text>
                    <View
                      style={[
                        styles.bar,
                        {
                          height: point.average * 22,
                          backgroundColor: theme.accent,
                        },
                      ]}
                    />
                    <Text style={[styles.date, { color: theme.textMuted }]}>
                      {point.label}
                    </Text>
                  </View>
                ))}
              </View>
            </ScrollView>
            <Text style={[styles.subtitle, { color: theme.text }]}>
              Seus registros
            </Text>
            <Text style={[styles.help, { color: theme.textMuted }]}>
              Você pode registrar emoções diferentes em vários momentos do mesmo dia.
            </Text>
            {groupedEntries.map(group => (
              <View key={localDayKey(group[0].criado_em)}>
                <View style={styles.dayHeadingRow}>
                  <Text style={[styles.dayHeading, { color: theme.text }]}>{dayHeading(group[0].criado_em)}</Text>
                  <Text style={[styles.dayCount, { color: theme.textMuted }]}>{group.length} {group.length === 1 ? 'registro' : 'registros'}</Text>
                </View>
                {group.map((entry, index) => (
              <View
                key={entry.id}
                style={[
                  styles.card,
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                    borderWidth: 1,
                  },
                ]}
              >
                <Text style={[styles.mood, { color: theme.text }]}>
                  {entry.tipo} · intensidade {entry.intensidade}/5
                </Text>
                <Text style={{ color: theme.textMuted }}>
                  {group.length > 1 ? `${index + 1}º momento · ` : ''}{new Date(entry.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                </Text>
                {entry.descricao ? (
                  <Text
                    style={[styles.description, { color: theme.textMuted }]}
                  >
                    {entry.descricao}
                  </Text>
                ) : null}
                <View style={styles.actions}>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Editar registro ${entry.tipo}`} onPress={() => onEdit(entry)} style={({ pressed }) => [styles.actionButton, { backgroundColor: theme.accentSoft }, pressed && styles.actionButtonPressed]}>
                    <Text style={{ color: theme.accent, fontWeight: '700' }}>Editar</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Excluir registro ${entry.tipo}`} onPress={() => confirmDelete(entry)} style={({ pressed }) => [styles.actionButton, { backgroundColor: theme.dangerSoft }, pressed && styles.actionButtonPressed]}>
                    <Text style={{ color: theme.danger, fontWeight: '700' }}>Excluir</Text>
                  </Pressable>
                </View>
              </View>
                ))}
              </View>
            ))}
          </>
        )}
        <Pressable
          style={[styles.button, { backgroundColor: theme.accentSoft }]}
          onPress={onBack}
        >
          <Text style={{ color: theme.text }}>Voltar</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f3f5f7' },
  content: { padding: 24, paddingBottom: 40 },
  title: {
    fontSize: 27,
    fontWeight: '700',
    color: '#1f2d2d',
    marginBottom: 20,
  },
  subtitle: {
    fontSize: 19,
    fontWeight: '700',
    color: '#1f2d2d',
    marginVertical: 16,
  },
  row: { flexDirection: 'row', gap: 10, marginBottom: 24 },
  filter: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dfe8eb',
  },
  selected: { backgroundColor: '#dff4ed', borderColor: '#2f8d72' },
  button: {
    padding: 15,
    borderRadius: 12,
    backgroundColor: '#dff4ed',
    alignItems: 'center',
    marginTop: 20,
  },
  empty: { color: '#5d6668', lineHeight: 24 },
  help: { color: '#5d6668', marginBottom: 12 },
  dayHeadingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 8, paddingHorizontal: 2 },
  dayHeading: { fontSize: 16, fontWeight: '700' },
  dayCount: { fontSize: 13 },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: 150,
    paddingTop: 12,
  },
  column: {
    width: 52,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  bar: { width: 24, backgroundColor: '#2f8d72', borderRadius: 5 },
  date: { fontSize: 11, color: '#5d6668' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
  },
  mood: { fontWeight: '700', fontSize: 16, color: '#1f2d2d', marginBottom: 6 },
  description: { marginTop: 8, color: '#3e4d4d' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  actionButton: { minHeight: 46, flex: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderWidth: 1, borderColor: 'transparent' },
  actionButtonPressed: { opacity: 0.82, transform: [{ scale: 0.98 }] },
});
