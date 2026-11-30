import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  loadWellbeing,
  saveWellbeing,
  WellbeingGoal,
  WellbeingState,
  reconcileWellbeing,
  wellbeingPayload,
} from './wellbeing';
import { api, ApiError, Mood } from './api';
import { recommendActivity, summarizeMoodNotes } from './sentiment';
import { customizationColors, customizationCosts, iconRewards, pointsSpent, themeRewards } from './customizations';
import type { CustomIconId, CustomThemeId } from './customizations';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

async function clearDailyReminder() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled
    .filter(request => request.content.data?.kind === 'mente-clara-mood-reminder')
    .map(request => Notifications.cancelScheduledNotificationAsync(request.identifier)));
}

async function scheduleDailyReminder(time: string) {
  const [hour, minute] = time.split(':').map(Number);
  await clearDailyReminder();
  return Notifications.scheduleNotificationAsync({
    content: {
      title: 'Um momento para você',
      body: 'Como você está se sentindo? Registre seu humor ou escolha uma prática de bem-estar.',
      data: { kind: 'mente-clara-mood-reminder' },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute },
  });
}

type Props = {
  userId: string;
  token: string;
  darkMode: boolean;
  selectedColorTheme: CustomThemeId;
  onCustomizationChange: (theme: CustomThemeId, icon: CustomIconId) => void;
  onThemeChange: () => void;
  onBreathing: () => void;
};

const articles = [
  { title: 'Nomear o que você sente', text: 'Dar nome às emoções pode ajudar a perceber necessidades e escolher como agir. Experimente descrever o sentimento sem se julgar.' },
  { title: 'Pequenas pausas', text: 'Pausas curtas para alongar, respirar ou beber água podem ajudar a dividir um dia intenso em momentos mais manejáveis.' },
  { title: 'Sono e bem-estar', text: 'Uma rotina regular e um período tranquilo antes de dormir podem apoiar o descanso. Se as dificuldades persistirem, procure orientação profissional.' },
  { title: 'Gratidão sem cobrança', text: 'Você pode registrar algo que apreciou hoje, mesmo que seja pequeno. Não é necessário se sentir positivo o tempo todo.' },
];

const activities = [
  { id: 'gratidao', title: 'Gratidão', detail: 'Anote uma coisa que você gostaria de guardar do dia.' },
  { id: 'pausa', title: 'Pausa consciente', detail: 'Afaste-se por alguns minutos e observe como está se sentindo.' },
  { id: 'alongamento', title: 'Alongamento leve', detail: 'Faça movimentos confortáveis, respeitando os limites do seu corpo.' },
];

const practices = [
  { id: 'respiracao', title: 'Respiração guiada', detail: 'Inspire por 4 segundos, segure por 4 e expire por 6.', action: true },
  { id: 'aterramento', title: 'Aterramento 5–4–3–2–1', detail: 'Perceba 5 coisas que vê, 4 que sente pelo toque, 3 que ouve, 2 cheiros e 1 sabor.' },
  { id: 'pausa-corporal', title: 'Pausa corporal', detail: 'Observe os pés, pernas, ombros e rosto, soltando a tensão apenas se for confortável.' },
];
const dailyChallengeCatalog = [...activities, ...practices.filter(item => !item.action)];
const DAILY_CHALLENGE_INTERVAL_MS = 24 * 60 * 60 * 1000;

function challengesForCycle(startedAt: string) {
  const timestamp = Date.parse(startedAt) || Date.now();
  const offset = Math.floor(timestamp / DAILY_CHALLENGE_INTERVAL_MS) % dailyChallengeCatalog.length;
  return Array.from({ length: 3 }, (_, index) => dailyChallengeCatalog[(offset + index) % dailyChallengeCatalog.length]);
}

export default function SprintTwoScreen({ userId, token, darkMode, selectedColorTheme, onCustomizationChange, onThemeChange, onBreathing }: Props) {
  const [data, setData] = useState<WellbeingState | null>(null);
  const latestData = useRef<WellbeingState | null>(null);
  const mutationQueue = useRef<Promise<void>>(Promise.resolve());
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('7');
  const [reminderTime, setReminderTime] = useState('20:00');
  const [selectedArticle, setSelectedArticle] = useState<number | null>(null);
  const [notificationNotice, setNotificationNotice] = useState('');
  const [recentMoods, setRecentMoods] = useState<Mood[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [insightsUnavailable, setInsightsUnavailable] = useState(false);
  const [insightsReload, setInsightsReload] = useState(0);
  const [tab, setTab] = useState<'rotina' | 'conteudos' | 'praticas' | 'metas' | 'conquistas'>('rotina');
  const customAccent = customizationColors(selectedColorTheme, darkMode);
  const theme = darkMode
    ? { background: '#111A18', surface: '#1C2925', text: '#F1F5F2', muted: '#B5C4BD', border: '#34473F', accent: customAccent.accent, soft: customAccent.soft }
    : { background: '#F5F7F4', surface: '#ffffff', text: '#24332F', muted: '#65746F', border: '#E0E8E2', accent: customAccent.accent, soft: customAccent.soft };

  useEffect(() => {
    let active = true;
    reconcileWellbeing(userId, token).catch(() => loadWellbeing(userId)).then(async value => {
      if (active) {
        latestData.current = value;
        setData(value);
        onCustomizationChange(value.selectedColorTheme || 'classic', value.selectedAppIcon || 'leaf');
        setReminderTime(value.reminderTime);
        if (value.reminderEnabled) {
          const permission = await Notifications.getPermissionsAsync();
          if (!permission.granted) {
            setNotificationNotice('O lembrete está salvo, mas as notificações estão bloqueadas nas configurações do aparelho.');
          } else {
            await scheduleDailyReminder(value.reminderTime);
          }
        }
      }
    }).catch(() => Alert.alert('Erro', 'Não foi possível carregar suas preferências.'));
    return () => { active = false; };
  }, [userId, token, onCustomizationChange]);

  useEffect(() => {
    let active = true;
    setInsightsLoading(true);
    setInsightsUnavailable(false);
    api.history(token, 'week')
      .then(result => {
        if (active) setRecentMoods(result.registros);
      })
      .catch(() => {
        if (active) setInsightsUnavailable(true);
      })
      .finally(() => {
        if (active) setInsightsLoading(false);
      });
    return () => { active = false; };
  }, [token, userId, insightsReload]);

  function update(change: (current: WellbeingState) => WellbeingState): Promise<boolean> {
    return new Promise(resolve => {
      mutationQueue.current = mutationQueue.current.then(async () => {
        const current = latestData.current;
        if (!current) {
          resolve(false);
          return;
        }
        const changed = change(current);
        if (changed === current) {
          resolve(false);
          return;
        }
        const next = { ...changed, updatedAt: new Date().toISOString() };
        latestData.current = next;
        setData(next);
        try {
          await saveWellbeing(userId, next);
          const saved = await api.saveWellbeing(token, wellbeingPayload(next));
          await saveWellbeing(userId, saved.state);
          latestData.current = saved.state;
          setData(saved.state);
          resolve(true);
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 0)) {
            latestData.current = current;
            setData(current);
            Alert.alert('Erro', error instanceof Error ? error.message : 'Não foi possível sincronizar suas alterações.');
            resolve(false);
            return;
          }
          try {
            await saveWellbeing(userId, next);
            Alert.alert('Salvo neste aparelho', 'A alteração será sincronizada quando a conexão retornar.');
            resolve(true);
          } catch (storageError) {
            latestData.current = current;
            setData(current);
            Alert.alert('Erro', storageError instanceof Error ? storageError.message : 'Não foi possível salvar com segurança.');
            resolve(false);
          }
        }
      }).catch(error => {
        Alert.alert('Erro', error instanceof Error ? error.message : 'Não foi possível salvar suas alterações.');
        resolve(false);
      });
    });
  }

  useEffect(() => {
    if (!data) return;
    const rotateChallenges = () => {
      const startedAt = Date.parse(data.dailyCycleStartedAt || '') || 0;
      if (startedAt && Date.now() - startedAt < DAILY_CHALLENGE_INTERVAL_MS) return;
      const nextCycleStartedAt = new Date().toISOString();
      update(current => {
        const currentStart = Date.parse(current.dailyCycleStartedAt || '') || 0;
        if (currentStart && Date.now() - currentStart < DAILY_CHALLENGE_INTERVAL_MS) return current;
        return {
          ...current,
          dailyCycleStartedAt: nextCycleStartedAt,
          dailyCompletedChallengeIds: [],
        };
      });
    };
    rotateChallenges();
    const timer = setInterval(rotateChallenges, 60_000);
    return () => clearInterval(timer);
  }, [data, userId, token]);

  async function configureReminder(enabled: boolean) {
    if (!data) return;
    const match = /^(\d{2}):(\d{2})$/.exec(reminderTime);
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
      Alert.alert('Horário inválido', 'Use o formato 24 horas HH:MM, por exemplo 20:00.');
      return;
    }
    try {
      if (enabled) {
        const permission = await Notifications.requestPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Permissão necessária', 'Ative as notificações nas configurações do aparelho para receber lembretes.');
          return;
        }
      }
      if (enabled) {
        setNotificationNotice('');
        await scheduleDailyReminder(reminderTime);
      } else {
        setNotificationNotice('');
        await clearDailyReminder();
      }
      const saved = await update(current => ({ ...current, reminderEnabled: enabled, reminderTime }));
      if (!saved) return;
      if (!enabled) setNotificationNotice('');
      Alert.alert('Lembrete atualizado', enabled ? `Você receberá um lembrete diário às ${reminderTime}.` : 'Lembretes desativados.');
    } catch {
      Alert.alert('Erro', 'Não foi possível configurar o lembrete neste aparelho.');
    }
  }

  function completeActivity(id: string) {
    if (!data || data.completedActivities.includes(id)) return;
    update(current => {
      if (current.completedActivities.includes(id)) return current;
      const completedActivities = [...current.completedActivities, id];
      const earnedPoints = completedActivities.length * 10 + (current.dailyChallengePoints || 0);
      return {
        ...current,
        completedActivities,
        points: Math.max(0, earnedPoints - pointsSpent(current.purchasedCustomizations || [])),
        earnedBadges: earnedPoints >= 50 ? ['constancia'] : current.earnedBadges,
      };
    });
  }

  function completeDailyChallenge(id: string) {
    update(current => {
      const completed = current.dailyCompletedChallengeIds || [];
      if (completed.includes(id)) return current;
      const dailyChallengePoints = (current.dailyChallengePoints || 0) + 10;
      const earnedPoints = current.completedActivities.length * 10 + dailyChallengePoints;
      return {
        ...current,
        dailyCompletedChallengeIds: [...completed, id],
        dailyChallengePoints,
        points: Math.max(0, earnedPoints - pointsSpent(current.purchasedCustomizations || [])),
        earnedBadges: earnedPoints >= 50 ? ['constancia'] : current.earnedBadges,
      };
    });
  }

  async function unlockCustomization(rewardId: string) {
    if (!data || !Object.hasOwn(customizationCosts, rewardId)) return;
    const cost = customizationCosts[rewardId];
    let insufficientPoints = 0;
    let nextTheme: CustomThemeId = 'classic';
    let nextIcon: CustomIconId = 'leaf';
    const saved = await update(current => {
      const owned = current.purchasedCustomizations || [];
      if (owned.includes(rewardId)) return current;
      if (current.points < cost) {
        insufficientPoints = cost - current.points;
        return current;
      }
      nextTheme = rewardId.startsWith('theme-') ? rewardId.slice('theme-'.length) as CustomThemeId : current.selectedColorTheme || 'classic';
      nextIcon = rewardId.startsWith('icon-') ? rewardId.slice('icon-'.length) as CustomIconId : current.selectedAppIcon || 'leaf';
      return {
        ...current,
        points: current.points - cost,
        purchasedCustomizations: [...owned, rewardId],
        selectedColorTheme: nextTheme,
        selectedAppIcon: nextIcon,
      };
    });
    if (insufficientPoints) Alert.alert('Pontos insuficientes', `Faltam ${insufficientPoints} pontos para desbloquear esta personalização.`);
    if (saved) onCustomizationChange(nextTheme, nextIcon);
  }

  async function selectCustomization(kind: 'theme' | 'icon', id: string) {
    if (!data) return;
    const owned = data.purchasedCustomizations || [];
    if (kind === 'theme' && id !== 'classic' && !owned.includes(`theme-${id}`)) return;
    if (kind === 'icon' && id !== 'leaf' && !owned.includes(`icon-${id}`)) return;
    const nextTheme = kind === 'theme' ? id as CustomThemeId : data.selectedColorTheme || 'classic';
    const nextIcon = kind === 'icon' ? id as CustomIconId : data.selectedAppIcon || 'leaf';
    const saved = await update(current => ({ ...current, selectedColorTheme: nextTheme, selectedAppIcon: nextIcon }));
    if (saved) onCustomizationChange(nextTheme, nextIcon);
  }

  function addGoal() {
    const title = goalTitle.trim();
    const target = Number(goalTarget);
    if (!title || !Number.isInteger(target) || target < 1 || target > 100) {
      Alert.alert('Meta inválida', 'Informe um nome e uma meta entre 1 e 100.');
      return;
    }
    if (data && data.goals.length >= 30) {
      Alert.alert('Limite de metas', 'Você pode manter até 30 metas salvas.');
      return;
    }
    const goal: WellbeingGoal = { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, title, target, progress: 0 };
    update(current => ({ ...current, goals: [...current.goals, goal] }));
    setGoalTitle('');
  }

  function incrementGoal(goal: WellbeingGoal) {
    update(current => ({ ...current, goals: current.goals.map(item => item.id === goal.id ? { ...item, progress: Math.min(item.target, item.progress + 1) } : item) }));
  }

  const actionButton = (label: string, onPress: () => void, secondary = false, disabled = false) => (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, { backgroundColor: secondary ? theme.soft : theme.accent, borderColor: secondary ? theme.border : theme.accent }, !secondary && styles.primaryButton, disabled && styles.buttonDisabled, pressed && !disabled && styles.buttonPressed]}>
      <Text style={[styles.buttonText, { color: secondary ? theme.accent : '#ffffff' }]}>{label}</Text>
    </Pressable>
  );

  if (!data) return <View style={[styles.screen, { backgroundColor: theme.background }]}><Text style={{ color: theme.text }}>Carregando seu espaço de bem-estar…</Text></View>;

  const card = (title: string, body: string, trailing?: React.ReactNode) => (
    <View key={title} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>{title}</Text>
      <Text style={[styles.body, { color: theme.muted }]}>{body}</Text>
      {trailing}
    </View>
  );
  const ownedCustomizations = data.purchasedCustomizations || [];
  const availablePoints = Math.max(0, data.points);
  const activeTheme = data.selectedColorTheme || 'classic';
  const activeIcon = data.selectedAppIcon || 'leaf';
  const customizationOption = (
    id: string,
    title: string,
    description: string,
    cost: number,
    preview: { color?: string; emoji?: string },
    owned: boolean,
    selected: boolean,
    onPress: () => void,
  ) => {
    const canAfford = availablePoints >= cost;
    const label = owned
      ? selected ? 'Selecionado ✓' : 'Usar'
      : canAfford ? `Desbloquear · ${cost} pontos` : `Faltam ${cost - availablePoints} pontos`;
    return (
      <View key={id} style={[styles.customizationOption, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <View style={styles.customizationOptionHeader}>
          <View style={[styles.customizationPreview, { backgroundColor: preview.color || theme.soft }]}>
            {preview.emoji ? <Text style={styles.customizationEmoji}>{preview.emoji}</Text> : null}
          </View>
          <View style={styles.customizationDescription}>
            <Text style={[styles.cardTitle, { color: theme.text, marginBottom: 3 }]}>{title}</Text>
            <Text style={[styles.body, { color: theme.muted }]}>{description}</Text>
          </View>
        </View>
        {actionButton(label, onPress, true, selected || (!owned && !canAfford))}
      </View>
    );
  };
  const sentimentSummary = summarizeMoodNotes(recentMoods);
  const recommendation = recommendActivity(recentMoods, sentimentSummary);
  const cycleStartedAt = data.dailyCycleStartedAt || new Date().toISOString();
  const todayChallenges = challengesForCycle(cycleStartedAt);
  const dailyCompleted = new Set(data.dailyCompletedChallengeIds || []);
  const completedDailyCount = todayChallenges.filter(item => dailyCompleted.has(item.id)).length;
  const recommendationContext = insightsUnavailable
    ? 'As sugestões baseadas nos seus registros estão indisponíveis. Tente novamente quando a conexão voltar.'
    : recentMoods.length
      ? 'Sugestão organizada a partir dos registros de humor dos últimos 7 dias. É uma opção de autocuidado, não uma avaliação clínica.'
      : 'Ainda não há registros recentes; esta é uma sugestão geral de autocuidado.';
  const sentimentDescription = insightsUnavailable
    ? 'Não foi possível carregar os registros recentes. Tente novamente quando a conexão voltar.'
    : sentimentSummary.analyzed === 0
      ? 'Ainda não há descrições recentes com palavras reconhecidas. Ao registrar seu humor, você pode acrescentar uma descrição para ver um resumo.'
      : sentimentSummary.positive > sentimentSummary.negative
        ? `Entre ${sentimentSummary.analyzed} descrições analisáveis, apareceram mais descrições com palavras associadas a sentimentos positivos (${sentimentSummary.positive}) do que a sentimentos difíceis (${sentimentSummary.negative}).`
        : sentimentSummary.negative > sentimentSummary.positive
          ? `Entre ${sentimentSummary.analyzed} descrições analisáveis, apareceram mais descrições com palavras associadas a sentimentos difíceis (${sentimentSummary.negative}) do que a sentimentos positivos (${sentimentSummary.positive}).`
          : `Foram encontradas descrições variadas: ${sentimentSummary.positive} com palavras positivas, ${sentimentSummary.negative} com palavras de sentimentos difíceis e ${sentimentSummary.mixed} com sinais mistos.`;

  return (
    <ScrollView style={[styles.screen, { backgroundColor: theme.background }]} contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Bem-estar</Text>
      <Text style={[styles.subtitle, { color: theme.muted }]}>Práticas e ferramentas para sua rotina, no seu ritmo.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs} accessibilityLabel="Seções de bem-estar">
        {([
          ['rotina', 'Rotina'], ['conteudos', 'Conteúdos'], ['praticas', 'Práticas'], ['metas', 'Metas'], ['conquistas', 'Conquistas'],
        ] as const).map(([key, label]) => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => { setTab(key); setSelectedArticle(null); }} style={({ pressed }) => [styles.tab, { borderColor: tab === key ? theme.accent : theme.border, backgroundColor: tab === key ? theme.soft : theme.surface }, pressed && styles.buttonPressed]}><Text style={[styles.tabText, { color: tab === key ? theme.accent : theme.text }]}>{label}</Text></Pressable>)}
      </ScrollView>

      {tab === 'rotina' && <>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>Sugestão para você</Text>
          {insightsLoading ? <ActivityIndicator accessibilityLabel="Analisando registros recentes" color={theme.accent} /> : insightsUnavailable ? <Text style={[styles.body, { color: theme.muted }]}>{recommendationContext}</Text> : <>
            <Text style={[styles.recommendationTitle, { color: theme.accent }]}>{recommendation.title}</Text>
            <Text style={[styles.body, { color: theme.muted }]}>{recommendation.explanation}</Text>
            {actionButton(recommendation.activity === 'respiracao' ? 'Iniciar respiração guiada' : 'Ver práticas', () => {
              if (recommendation.activity === 'respiracao') onBreathing();
              else setTab('praticas');
            })}
          </>}
          {insightsUnavailable ? actionButton('Tentar novamente', () => setInsightsReload(value => value + 1), true) : <Text style={[styles.body, { color: theme.muted, marginTop: 8 }]}>{recommendationContext}</Text>}
        </View>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>Leitura das descrições recentes</Text>
          {insightsLoading ? <ActivityIndicator accessibilityLabel="Analisando descrições" color={theme.accent} /> : <Text style={[styles.body, { color: theme.muted }]}>{sentimentDescription}</Text>}
          <Text style={[styles.body, { color: theme.muted, marginTop: 8 }]}>O app procura um conjunto limitado de palavras nas descrições dos registros de humor dos últimos 7 dias. A leitura é feita no aparelho, pode não captar nuances e não é diagnóstico nem análise clínica.</Text>
        </View>
        {card('Lembrete diário', 'Escolha um horário para receber um lembrete local neste aparelho.')}
        {notificationNotice ? <Text accessibilityRole="alert" style={[styles.body, { color: theme.muted, marginBottom: 12 }]}>{notificationNotice}</Text> : null}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Horário (24 h)</Text>
          <TextInput accessibilityLabel="Horário do lembrete" value={reminderTime} onChangeText={setReminderTime} keyboardType="numbers-and-punctuation" maxLength={5} placeholder="20:00" placeholderTextColor={theme.muted} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
          {actionButton(data.reminderEnabled ? 'Atualizar lembrete' : 'Ativar lembrete diário', () => configureReminder(true))}
          {data.reminderEnabled ? actionButton('Desativar lembrete', () => configureReminder(false), true) : null}
        </View>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Acessibilidade e aparência</Text>
          <Text style={[styles.body, { color: theme.muted }]}>Controles com rótulos para leitor de tela. O tamanho do texto também pode ser ampliado nas configurações do aparelho.</Text>
          {actionButton(darkMode ? 'Ativar tema claro' : 'Ativar tema escuro', onThemeChange, true)}
        </View>
        {card('Pontos de cuidado', `Saldo: ${availablePoints} pontos para desbloquear temas e ícones. Cada prática diferente e cada desafio diário concluído valem 10 pontos.`)}
      </>}

      {tab === 'conteudos' && (selectedArticle === null ? articles.map((item, index) => <Pressable key={item.title} accessibilityRole="button" onPress={() => setSelectedArticle(index)} style={({ pressed }) => pressed && styles.cardPressed}>{card(item.title, item.text + '  Ler conteúdo →')}</Pressable>) : <>
        {card(articles[selectedArticle].title, articles[selectedArticle].text)}
        {actionButton('Voltar aos conteúdos', () => setSelectedArticle(null), true)}
      </>)}

      {tab === 'praticas' && <>
        {activities.map(item => {
          const completed = data.completedActivities.includes(item.id);
          return <View key={item.id}>{card(item.title, item.detail, actionButton(completed ? 'Concluída ✓' : 'Marcar como concluída · +10 pontos', () => completeActivity(item.id), true, completed))}</View>;
        })}
        {practices.map(item => {
          const completed = !item.action && data.completedActivities.includes(item.id);
          return <View key={item.id}>{card(item.title, item.detail, actionButton(item.action ? 'Iniciar respiração guiada' : completed ? 'Concluída ✓' : 'Concluir prática · +10 pontos', () => item.action ? onBreathing() : completeActivity(item.id), true, completed))}</View>;
        })}
      </>}

      {tab === 'metas' && <>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Nova meta de bem-estar</Text>
          <TextInput accessibilityLabel="Nome da meta" value={goalTitle} onChangeText={setGoalTitle} placeholder="Ex.: respirar por alguns minutos" placeholderTextColor={theme.muted} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
          <TextInput accessibilityLabel="Frequência da meta" value={goalTarget} onChangeText={setGoalTarget} keyboardType="number-pad" placeholder="Frequência desejada" placeholderTextColor={theme.muted} style={[styles.input, { color: theme.text, borderColor: theme.border }]} />
          {actionButton('Criar meta', addGoal)}
        </View>
        {data.goals.length === 0 ? card('Suas metas', 'Suas metas pessoais aparecerão aqui.') : data.goals.map(goal => <View key={goal.id}>{card(goal.title, `Progresso: ${goal.progress} de ${goal.target}`)}{actionButton(goal.progress >= goal.target ? 'Meta concluída ✓' : 'Registrar progresso', () => incrementGoal(goal), true)}</View>)}
      </>}

      {tab === 'conquistas' && <>
        {card('Seu progresso', `${availablePoints} pontos disponíveis · ${data.completedActivities.length} práticas concluídas`)}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>Loja de personalizações</Text>
          <Text style={[styles.body, { color: theme.muted, marginBottom: 12 }]}>
            Saldo: {availablePoints} pontos. Desbloqueie temas e ícones; depois, escolha os que quer usar. O ícone aparece ao lado do nome do app na tela inicial.
          </Text>
          <Text style={[styles.storeSectionTitle, { color: theme.accent }]}>Temas</Text>
          {customizationOption('theme-classic', 'Clássico', 'Verde original do Mente Clara · gratuito', 0, { color: theme.soft }, true, activeTheme === 'classic', () => void selectCustomization('theme', 'classic'))}
          {themeRewards.map(item => {
            const owned = ownedCustomizations.includes(item.rewardId);
            return customizationOption(item.rewardId, item.title, item.description, item.cost, { color: item.preview }, owned, activeTheme === item.id, () => void (owned ? selectCustomization('theme', item.id) : unlockCustomization(item.rewardId)));
          })}
          <Text style={[styles.storeSectionTitle, { color: theme.accent }]}>Ícones</Text>
          {customizationOption('icon-leaf', 'Folha', 'Ícone original · gratuito', 0, { emoji: '🌿' }, true, activeIcon === 'leaf', () => void selectCustomization('icon', 'leaf'))}
          {iconRewards.map(item => {
            const owned = ownedCustomizations.includes(item.rewardId);
            return customizationOption(item.rewardId, item.title, 'Ícone para personalizar a tela inicial.', item.cost, { emoji: item.emoji }, owned, activeIcon === item.id, () => void (owned ? selectCustomization('icon', item.id) : unlockCustomization(item.rewardId)));
          })}
        </View>
        {card('Primeiros passos', data.completedActivities.length ? 'Conquista desbloqueada: você concluiu sua primeira prática.' : 'Conclua uma prática para desbloquear sua primeira conquista.')}
        {card('Explorador', data.completedActivities.length >= 3 ? 'Conquista desbloqueada: você experimentou três práticas diferentes.' : `Experimente três práticas diferentes para desbloquear esta conquista (${data.completedActivities.length}/3).`)}
        {card('Cuidado completo', data.completedActivities.length >= 5 ? 'Conquista desbloqueada: você experimentou todas as práticas disponíveis.' : `Experimente todas as cinco práticas para desbloquear esta conquista (${data.completedActivities.length}/5).`)}
        {card('Constância', data.earnedBadges.includes('constancia') ? 'Conquista desbloqueada: você acumulou 50 pontos.' : 'Acumule 50 pontos em práticas e desafios diários para desbloquear esta conquista.')}
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Text accessibilityRole="header" style={[styles.cardTitle, { color: theme.text }]}>Conquistas diárias</Text>
          <Text style={[styles.body, { color: theme.muted, marginBottom: 4 }]}>
            Complete os três desafios para conquistar o selo do dia. Uma nova seleção aparece a cada 24 horas. Progresso de hoje: {completedDailyCount}/3.
          </Text>
        </View>
        {todayChallenges.map(item => {
          const completed = dailyCompleted.has(item.id);
          return card(item.title, item.detail, actionButton(
            completed ? 'Concluído ✓ · +10 pontos' : 'Concluir desafio · +10 pontos',
            () => completeDailyChallenge(item.id),
            true,
            completed,
          ));
        })}
        {completedDailyCount === 3 ? card('Selo do dia conquistado ✨', 'Você completou os três desafios deste ciclo de 24 horas. Os próximos desafios chegam no próximo ciclo.') : null}
        {data.goals.filter(goal => goal.progress >= goal.target).map(goal => card(`Meta alcançada: ${goal.title}`, 'Parabéns por registrar seu progresso.'))}
        {card('Personalize seu espaço', 'Use seus pontos disponíveis na loja para desbloquear temas e ícones. As práticas de bem-estar continuam sempre acessíveis.')}
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 40 },
  title: { fontSize: 29, fontWeight: '800', marginBottom: 6, letterSpacing: -0.4 },
  subtitle: { fontSize: 15, lineHeight: 22, marginBottom: 20 },
  tabs: { flexDirection: 'row', gap: 9, paddingBottom: 18 },
  tab: { minHeight: 44, paddingHorizontal: 16, borderWidth: 1, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontSize: 14, fontWeight: '700' },
  card: { borderWidth: 1, borderRadius: 21, padding: 18, marginBottom: 15, shadowColor: '#172820', shadowOpacity: 0.045, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  cardPressed: { opacity: 0.84, transform: [{ scale: 0.99 }] },
  cardTitle: { fontSize: 17, lineHeight: 23, fontWeight: '700', marginBottom: 8 },
  recommendationTitle: { fontSize: 19, lineHeight: 25, fontWeight: '800', marginTop: 5, marginBottom: 7 },
  storeSectionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 10, marginBottom: 8 },
  customizationOption: { borderWidth: 1, borderRadius: 17, padding: 13, marginBottom: 10 },
  customizationOptionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  customizationPreview: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  customizationEmoji: { fontSize: 25 },
  customizationDescription: { flex: 1 },
  body: { fontSize: 15, lineHeight: 23 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginTop: 12, marginBottom: 5, minHeight: 52, fontSize: 15 },
  button: { minHeight: 50, borderWidth: 1, borderRadius: 15, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, paddingVertical: 12, marginTop: 13 },
  primaryButton: { shadowColor: '#183E32', shadowOpacity: 0.16, shadowRadius: 7, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
  buttonPressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
  buttonDisabled: { opacity: 0.62 },
  buttonText: { fontWeight: '700', fontSize: 15, lineHeight: 20, letterSpacing: 0.15, textAlign: 'center' },
});
