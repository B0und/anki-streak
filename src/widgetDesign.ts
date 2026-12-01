import type { ReviewHistory } from './activity';
import type { WidgetCard, WidgetProps } from './AnkiWidget';
import { characterPalettes } from './character-palettes';
import { getI18n, type Language } from './i18n';
import { messages, widgetWeekdays } from './messages';
import type { getQuestTargets, WidgetLayout, WidgetSize } from './preferences';
import { dailyQuests, type StudyActivity } from './studyProgress';
import { themes, type WidgetTheme } from './themes';

function widgetBackdrop(color: `#${string}`, transparency: number): `#${string}` {
  const alpha = Math.round(255 * (1 - transparency / 100)).toString(16).padStart(2, '0');
  return `${color}${alpha}`;
}

function widgetCard(
  layout: WidgetLayout, language: Language, stats: WidgetStats, palette: (typeof characterPalettes)[WidgetTheme]['widget'],
  targets: ReturnType<typeof getQuestTargets>, transparency: number,
): WidgetCard {
  const { accent, pulse } = palette;
  const i18n = getI18n(language);
  if (layout === 'studyPulse') {
    return {
      value: String(stats.today),
      label: i18n.t(messages.pulseToday),
      secondary: '',
      accent,
      pulse: {
        surface: widgetBackdrop(pulse.surface, transparency),
        shade: widgetBackdrop(pulse.footer, transparency),
        hero: pulse.hero,
        muted: pulse.label,
        detail: pulse.value,
        metrics: [
          {
            label: i18n.t(messages[stats.streakPending ? 'streakPendingShort' : 'pulseStreak']),
            value: String(stats.streak),
            icon: 'widget_pulse_streak',
          },
          { label: i18n.t(messages.pulseReviews), value: String(stats.dailyReviewed), icon: 'widget_pulse_reviews' },
          { label: i18n.t(messages.pulseNew), value: String(stats.dailyLearned), icon: 'widget_pulse_new' },
        ],
      },
    };
  }
  if (layout === 'dailyQuests') {
    const quests = dailyQuests(stats, targets);
    const completed = quests.filter(({ value, target }) => value >= target).length;
    const goals = quests.flatMap(({ id, value, target }) => {
      if (id !== 'reviewTarget' && id !== 'newTarget') return [];
      return [{
        label: i18n.t(messages[id === 'reviewTarget' ? 'shortReviews' : 'newCards']),
        value: `${Math.min(value, target)}/${target}`,
        fraction: Math.min(1, value / target),
      }];
    });
    return {
      value: `${completed}/${quests.length}`,
      label: i18n.t(messages.widgetDailyQuests),
      secondary: '',
      accent,
      quests: { completed, total: quests.length, goals },
    };
  }
  const focus = layout !== 'first';
  const secondary = focus ? stats.streak : stats.today;
  const pending = focus && stats.streakPending
    ? i18n.t(messages.widgetStreakPending.id, { count: stats.streak })
    : undefined;
  const streakLabel = stats.streakPending ? messages.streakPending : messages.streak;
  return {
    value: String(focus ? stats.today : stats.streak),
    label: i18n.t(focus ? messages.reviewed : streakLabel),
    secondary: pending ?? i18n.t(messages[focus ? 'widgetStreak' : 'widgetReviewCount'].id, { count: secondary }),
    shortLabel: i18n.t(focus ? messages.shortReviews : stats.streakPending ? streakLabel : messages.shortStreak),
    averages: layout === 'current' ? i18n.t(messages.widgetAverages.id, { reviews: stats.dailyReviewed, learned: stats.dailyLearned }) : undefined,
    shortSecondary: pending ?? i18n.t(messages[focus ? 'widgetStreakCount' : 'widgetReviewCount'].id, { count: secondary }),
    accent,
  };
}

function widgetWeek(language: Language, stats: { today: number; history: ReviewHistory }): NonNullable<WidgetCard["days"]> {
  const { counts, todayRow } = stats.history;
  const monday = counts.length - 1 - todayRow;
  const i18n = getI18n(language);
  return widgetWeekdays.map((day, index) => {
    const label = i18n.t(day);
    if (index > todayRow) {
      return { label, state: 'future' };
    }
    if (index === todayRow) {
      return { label, state: stats.today > 0 ? 'today-reviewed' : 'today' };
    }
    return { label, state: (counts[monday + index] ?? 0) > 0 ? 'reviewed' : 'missed' };
  });
}

type WidgetStats = Pick<StudyActivity, 'today' | 'newToday' | 'dueReviews' | 'streak' | 'streakPending' | 'history' | 'dailyReviewed' | 'dailyLearned'>;

export function widgetProps({ stats, language, themeId, layouts, transparency, targets }: {
  stats: WidgetStats | null;
  language: Language;
  themeId: WidgetTheme;
  layouts: Record<WidgetSize, WidgetLayout>;
  transparency: number;
  targets: ReturnType<typeof getQuestTargets>;
}): WidgetProps {
  const i18n = getI18n(language);
  const theme = themes[themeId];
  const palette = characterPalettes[themeId].widget;
  const backdrop = widgetBackdrop(stats ? palette.card : palette.shade, transparency);
  return {
    happy: !!stats && stats.today > 0,
    portraitAspect: theme.portraitAspect,
    description: stats ? i18n.t(messages.activityDescription.id, {
      name: theme.name,
      streak: stats.streakPending ? i18n.t(messages.widgetStreakPending.id, { count: stats.streak }) : stats.streak,
      today: stats.today,
      reviews: stats.dailyReviewed, learned: stats.dailyLearned,
    }) : '',
    waitingDrawable: theme.waiting,
    happyDrawable: theme.happy,
    backdrop,
    cardBackdrop: backdrop,
    connectLabel: i18n.t(messages.connectWidget),
    cards: stats ? {
      compact: widgetCard(layouts.compact, language, stats, palette, targets, transparency),
      tall: {
        ...widgetCard(layouts.tall, language, stats, palette, targets, transparency),
        ...(layouts.tall === 'current' && { label: i18n.t(messages.widgetReviewed), days: widgetWeek(language, stats) }),
      },
    } : undefined,
  };
}
