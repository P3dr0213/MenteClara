export type CustomThemeId = 'classic' | 'ocean' | 'lavender' | 'sunset';
export type CustomIconId = 'leaf' | 'sun' | 'flower' | 'star' | 'heart';

export const themeRewards = [
  { id: 'ocean' as const, rewardId: 'theme-ocean', title: 'Oceano', cost: 15, preview: '#397B98', description: 'Azul tranquilo para a interface.' },
  { id: 'lavender' as const, rewardId: 'theme-lavender', title: 'Lavanda', cost: 25, preview: '#8062A2', description: 'Tons lilás suaves.' },
  { id: 'sunset' as const, rewardId: 'theme-sunset', title: 'Pôr do sol', cost: 35, preview: '#B95F50', description: 'Tons quentes de coral.' },
];

export const iconRewards = [
  { id: 'sun' as const, rewardId: 'icon-sun', title: 'Sol', emoji: '☀️', cost: 10 },
  { id: 'flower' as const, rewardId: 'icon-flower', title: 'Flor', emoji: '🌼', cost: 20 },
  { id: 'star' as const, rewardId: 'icon-star', title: 'Estrela', emoji: '⭐', cost: 30 },
  { id: 'heart' as const, rewardId: 'icon-heart', title: 'Coração', emoji: '💚', cost: 40 },
];

export const customizationCosts = Object.fromEntries([
  ...themeRewards.map(item => [item.rewardId, item.cost]),
  ...iconRewards.map(item => [item.rewardId, item.cost]),
]) as Record<string, number>;

export function pointsSpent(rewards: string[] = []) {
  return rewards.reduce((sum, id) => sum + (customizationCosts[id] || 0), 0);
}

export function customizationColors(theme: CustomThemeId, darkMode: boolean) {
  const palettes = {
    classic: { accent: '#2F7563', soft: '#E2F0E9', darkAccent: '#75C7A8', darkSoft: '#25443A' },
    ocean: { accent: '#326F8A', soft: '#E5F2F8', darkAccent: '#83C9E2', darkSoft: '#203F4D' },
    lavender: { accent: '#755895', soft: '#F0EAF7', darkAccent: '#C5A9E4', darkSoft: '#3A2D4A' },
    sunset: { accent: '#B65E4E', soft: '#FBECE6', darkAccent: '#F0A18D', darkSoft: '#4A302D' },
  } as const;
  const palette = palettes[theme] || palettes.classic;
  return darkMode
    ? { accent: palette.darkAccent, soft: palette.darkSoft }
    : { accent: palette.accent, soft: palette.soft };
}
