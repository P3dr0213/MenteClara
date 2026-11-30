import * as SecureStore from 'expo-secure-store';
import { api, ApiError, WellbeingSnapshot } from './api';
import { customizationCosts, pointsSpent } from './customizations';

export type WellbeingGoal = WellbeingSnapshot['goals'][number];

export type WellbeingState = WellbeingSnapshot;

const emptyState: WellbeingState = {
  reminderEnabled: false,
  reminderTime: '20:00',
  completedActivities: [],
  goals: [],
  points: 0,
  earnedBadges: [],
  dailyChallengePoints: 0,
  purchasedCustomizations: [],
  selectedColorTheme: 'classic',
  selectedAppIcon: 'leaf',
  updatedAt: '',
};
export function wellbeingPayload(state: WellbeingState): Omit<WellbeingState, 'updatedAt'> {
  return {
    reminderEnabled: state.reminderEnabled,
    reminderTime: state.reminderTime,
    completedActivities: state.completedActivities,
    goals: state.goals,
    points: state.points,
    earnedBadges: state.earnedBadges,
    ...(state.dailyCycleStartedAt !== undefined ? { dailyCycleStartedAt: state.dailyCycleStartedAt } : {}),
    ...(state.dailyCompletedChallengeIds !== undefined ? { dailyCompletedChallengeIds: state.dailyCompletedChallengeIds } : {}),
    ...(state.dailyChallengePoints !== undefined ? { dailyChallengePoints: state.dailyChallengePoints } : {}),
    ...(state.purchasedCustomizations !== undefined ? { purchasedCustomizations: state.purchasedCustomizations } : {}),
    ...(state.selectedColorTheme !== undefined ? { selectedColorTheme: state.selectedColorTheme } : {}),
    ...(state.selectedAppIcon !== undefined ? { selectedAppIcon: state.selectedAppIcon } : {}),
  };
}
const activityIds = new Set(['gratidao', 'pausa', 'alongamento', 'aterramento', 'pausa-corporal']);

export function parseWellbeingState(value: unknown): WellbeingState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const state = value as Record<string, unknown>;
  const activities = state.completedActivities;
  const goals = state.goals;
  const dailyCycleStartedAt = state.dailyCycleStartedAt;
  const dailyCompletedChallengeIds = state.dailyCompletedChallengeIds;
  const dailyChallengePoints = state.dailyChallengePoints;
  const purchasedCustomizations = state.purchasedCustomizations;
  const selectedColorTheme = state.selectedColorTheme;
  const selectedAppIcon = state.selectedAppIcon;
  const validTime = typeof state.reminderTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(state.reminderTime);
  if (typeof state.reminderEnabled !== 'boolean' || !validTime || !Array.isArray(activities) ||
    activities.length > activityIds.size || activities.some(id => typeof id !== 'string' || !activityIds.has(id)) ||
    new Set(activities).size !== activities.length || !Array.isArray(goals) || goals.length > 30 ||
    goals.some(goal => !goal || typeof goal !== 'object' || typeof goal.id !== 'string' || !/^[\w-]{1,80}$/.test(goal.id) ||
      typeof goal.title !== 'string' || !goal.title.trim() || goal.title.length > 100 ||
      !Number.isInteger(goal.target) || goal.target < 1 || goal.target > 100 ||
      !Number.isInteger(goal.progress) || goal.progress < 0 || goal.progress > goal.target) ||
    !Array.isArray(state.earnedBadges) || (state.updatedAt !== undefined && typeof state.updatedAt !== 'string') ||
    (dailyCycleStartedAt !== undefined && (typeof dailyCycleStartedAt !== 'string' || (dailyCycleStartedAt !== '' && !Number.isFinite(Date.parse(dailyCycleStartedAt))))) ||
    (dailyCompletedChallengeIds !== undefined && (!Array.isArray(dailyCompletedChallengeIds) || dailyCompletedChallengeIds.length > 3 ||
      dailyCompletedChallengeIds.some(id => typeof id !== 'string' || !activityIds.has(id)) || new Set(dailyCompletedChallengeIds).size !== dailyCompletedChallengeIds.length)) ||
    (dailyChallengePoints !== undefined && (typeof dailyChallengePoints !== 'number' || !Number.isSafeInteger(dailyChallengePoints) || dailyChallengePoints < 0 || dailyChallengePoints > 10_000_000)) ||
    (purchasedCustomizations !== undefined && (!Array.isArray(purchasedCustomizations) ||
      purchasedCustomizations.some(id => typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(customizationCosts, id)) ||
      new Set(purchasedCustomizations).size !== purchasedCustomizations.length)) ||
    (selectedColorTheme !== undefined && !['classic', 'ocean', 'lavender', 'sunset'].includes(String(selectedColorTheme))) ||
    (selectedAppIcon !== undefined && !['leaf', 'sun', 'flower', 'star', 'heart'].includes(String(selectedAppIcon)))) {
    return null;
  }
  if (new Set(goals.map(goal => goal.id)).size !== goals.length) return null;
  const normalizedActivities = [...activities] as string[];
  const challengePoints = typeof dailyChallengePoints === 'number' ? dailyChallengePoints : 0;
  const points = normalizedActivities.length * 10 + challengePoints;
  const purchasedIds = Array.isArray(purchasedCustomizations) ? purchasedCustomizations as string[] : [];
  const spent = pointsSpent(purchasedIds);
  const theme = (typeof selectedColorTheme === 'string' ? selectedColorTheme : 'classic') as NonNullable<WellbeingSnapshot['selectedColorTheme']>;
  const icon = (typeof selectedAppIcon === 'string' ? selectedAppIcon : 'leaf') as NonNullable<WellbeingSnapshot['selectedAppIcon']>;
  const themeRewardId = theme === 'classic' ? null : `theme-${theme}`;
  const iconRewardId = icon === 'leaf' ? null : `icon-${icon}`;
  if (spent > points || (themeRewardId && !purchasedIds.includes(themeRewardId)) ||
    (iconRewardId && !purchasedIds.includes(iconRewardId))) return null;
  return {
    reminderEnabled: state.reminderEnabled,
    reminderTime: state.reminderTime as string,
    completedActivities: normalizedActivities,
    goals: (goals as WellbeingGoal[]).map(goal => ({ ...goal, title: goal.title.trim() })),
    points: points - spent,
    earnedBadges: points >= 50 ? ['constancia'] : [],
    ...(typeof dailyCycleStartedAt === 'string' ? { dailyCycleStartedAt } : {}),
    ...(Array.isArray(dailyCompletedChallengeIds) ? { dailyCompletedChallengeIds: dailyCompletedChallengeIds as string[] } : {}),
    dailyChallengePoints: challengePoints,
    ...(Array.isArray(purchasedCustomizations) ? { purchasedCustomizations: purchasedIds } : {}),
    ...(typeof selectedColorTheme === 'string' ? { selectedColorTheme: theme } : {}),
    ...(typeof selectedAppIcon === 'string' ? { selectedAppIcon: icon } : {}),
    updatedAt: typeof state.updatedAt === 'string' ? state.updatedAt : '',
  };
}

export function mergeWellbeingStates(current: WellbeingState, incoming: WellbeingState): WellbeingState {
  const completedActivities = [...new Set([...current.completedActivities, ...incoming.completedActivities])];
  const byId = new Map<string, WellbeingGoal>();
  [...current.goals, ...incoming.goals].forEach(goal => {
    const existing = byId.get(goal.id);
    byId.set(goal.id, existing
      ? { ...existing, progress: Math.min(existing.target, Math.max(existing.progress, goal.progress)) }
      : goal);
  });
  const dailyChallengePoints = Math.max(current.dailyChallengePoints || 0, incoming.dailyChallengePoints || 0);
  const earnedPoints = completedActivities.length * 10 + dailyChallengePoints;
  const currentTime = Date.parse(current.updatedAt) || 0;
  const incomingTime = Date.parse(incoming.updatedAt) || 0;
  const preferred = incomingTime > currentTime ? incoming : current;
  const purchasedCustomizations = preferred.purchasedCustomizations || [];
  const points = Math.max(0, earnedPoints - pointsSpent(purchasedCustomizations));
  const sameDailyCycle = Boolean(current.dailyCycleStartedAt) && current.dailyCycleStartedAt === incoming.dailyCycleStartedAt;
  const dailyCompletedChallengeIds = sameDailyCycle
    ? [...new Set([...(current.dailyCompletedChallengeIds || []), ...(incoming.dailyCompletedChallengeIds || [])])]
    : preferred.dailyCompletedChallengeIds || [];
  return {
    reminderEnabled: preferred.reminderEnabled,
    reminderTime: preferred.reminderTime,
    completedActivities,
    goals: [...byId.values()].slice(0, 30),
    points,
    earnedBadges: earnedPoints >= 50 ? ['constancia'] : [],
    ...(preferred.dailyCycleStartedAt !== undefined ? { dailyCycleStartedAt: preferred.dailyCycleStartedAt } : {}),
    ...(preferred.dailyCompletedChallengeIds !== undefined || sameDailyCycle ? { dailyCompletedChallengeIds } : {}),
    dailyChallengePoints,
    ...(preferred.purchasedCustomizations !== undefined ? { purchasedCustomizations } : {}),
    ...(preferred.selectedColorTheme !== undefined ? { selectedColorTheme: preferred.selectedColorTheme } : {}),
    ...(preferred.selectedAppIcon !== undefined ? { selectedAppIcon: preferred.selectedAppIcon } : {}),
    updatedAt: new Date(Math.max(Date.now(), currentTime, incomingTime) + 1).toISOString(),
  };
}

function storageKey(userId: string) {
  return `com.menteclara.wellbeing.${userId}`;
}

export async function loadWellbeing(userId: string): Promise<WellbeingState> {
  const value = await SecureStore.getItemAsync(storageKey(userId));
  if (!value) return emptyState;
  try {
    return parseWellbeingState(JSON.parse(value)) || emptyState;
  } catch {
    await SecureStore.deleteItemAsync(storageKey(userId));
    return emptyState;
  }
}

export async function saveWellbeing(userId: string, state: WellbeingState) {
  await SecureStore.setItemAsync(storageKey(userId), JSON.stringify(state), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function reconcileWellbeing(userId: string, token: string) {
  const local = await loadWellbeing(userId);
  try {
    const { state: remote } = await api.getWellbeing(token);
    const localTime = Date.parse(local.updatedAt) || 0;
    const remoteTime = Date.parse(remote.updatedAt) || 0;
    const localHasData = local.goals.length > 0 || local.completedActivities.length > 0 || (local.dailyChallengePoints || 0) > 0 || local.points > 0 || local.reminderEnabled || local.reminderTime !== '20:00' || (local.purchasedCustomizations?.length || 0) > 0;
    if (localTime > remoteTime || (remoteTime === 0 && localHasData)) {
      const state = wellbeingPayload(local);
      const saved = await api.saveWellbeing(token, state);
      await saveWellbeing(userId, saved.state);
      return saved.state;
    }
    await saveWellbeing(userId, remote);
    return remote;
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) return local;
    throw error;
  }
}

export async function syncWellbeing(userId: string, token: string) {
  return reconcileWellbeing(userId, token);
}
