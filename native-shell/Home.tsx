import { View, Text, computed, signal, cleanup, effect, reduceMotion, windowSize } from 'nsh';
import { Laurels, ReviewStamp } from './art';
import { colors as c, local, t, state, character, post, change, excludedCount, russian } from './store';
import { Button, Label, Portrait, row, display } from './ui';

// Only Home can display a saved read. Other consumers still see the host's live status.
const activity = computed(() => {
  const { activity: live, savedHome } = state();
  if (savedHome && live.kind === 'loading') return savedHome;
  if (savedHome && live.kind === 'unavailable') return { ...savedHome, ...live };
  return live;
});

const dayMs = 86_400_000;

function formatDay(day: number) {
  const date = new Date(day * dayMs);
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const year = date.getUTCFullYear();
  return local(m + '/' + d + '/' + year, d + '.' + m + '.' + year);
}

function cardsReviewed(count: number) {
  if (!russian()) return count + (count === 1 ? ' card reviewed' : ' cards reviewed');
  const lastTwo = count % 100;
  const last = count % 10;
  const word = last === 1 && lastTwo !== 11
    ? 'карточка'
    : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)
      ? 'карточки'
      : 'карточек';
  return 'Повторено: ' + count + ' ' + word;
}

export function dismissStudyDay() {
  if (state().selectedStudyDay !== undefined) change({ selectedStudyDay: undefined });
}

function History() {
  // Page insets, weekday labels and 17 gaps.
  const side = computed(() => {
    const width = Math.min(windowSize().width, 640) - 40 - 26 - 17 * 3;
    return Math.max(1, Math.floor(width / 17));
  });
  const history = computed(() => activity().history);
  const today = computed(() => 112 + (history()?.todayRow ?? 6));
  // Shift the observation to local wall time, then apply Anki's 4 a.m. rollover.
  const studyDay = computed(() => {
    const clock = activity().clock;
    return clock && Math.floor((clock.at + clock.offset - 4 * 3_600_000) / dayMs);
  });
  const cells = computed(() => {
    const values = history()?.counts.slice(-today() - 1) ?? [];
    const sorted = values.filter((n) => n > 0).sort((a, b) => a - b);
    const thresholds = [0.45, 0.72, 0.9].map((p) => sorted[Math.floor((sorted.length - 1) * p)] || 0);
    const last = studyDay();
    return values.map((count, i) => {
      const ago = values.length - 1 - i;
      const day = last === undefined ? undefined : last - ago;
      const label = ago === 0 ? local('Today', 'Сегодня') : ago === 1 ? local('Yesterday', 'Вчера')
        : day === undefined ? '' : formatDay(day);
      const heat = count ? 1 + thresholds.filter((n) => count > n).length : 0;
      return { day, label, heat, reviews: cardsReviewed(count) };
    });
  });
  const selection = computed(() => {
    const day = state().selectedStudyDay;
    return day === undefined ? undefined : cells().find((cell) => cell.day === day);
  });
  const heading = computed(() => {
    const day = selection()?.day;
    return day === undefined ? t('activity') : formatDay(day);
  });
  return (
    <View style={{ gap: 14 }}>
      <View accessibilityLiveRegion="polite" style={{ ...row, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <Text role="header" style={{ fontWeight: '700', fontSize: 18, color: c().text }}>
          {heading()}
        </Text>
        <Text testID="review-history-summary" style={{ color: selection() ? c().text : c().muted, fontSize: 13 }}>
          {selection()?.reviews ?? t('historyWeeks')}
        </Text>
      </View>
      <View style={{ gap: 3 }}>
        <Each of={['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']} key="index">
          {(day, y) => (
            <View style={{ ...row, gap: 3 }}>
              <Text style={{ fontSize: 10, width: 26, color: c().muted }}>{t(day())}</Text>
              <Each of={Array.from({ length: 17 }, (_, i) => i)} key="index">
                {(x) => {
                  const index = () => x() * 7 + y();
                  const cell = () => cells()[index()];
                  const valid = () => cell()?.day !== undefined;
                  const isSelected = () => valid() && selection() === cell();
                  return (
                    <View
                      role={valid() ? 'button' : undefined}
                      accessibilityLabel={valid() ? cell().label + ', ' + cell().reviews : undefined}
                      accessibilityState={valid() ? { selected: isSelected() } : undefined}
                      hitSlop={1.5}
                      onPress={valid() ? () => change({ selectedStudyDay: isSelected() ? undefined : cell().day }) : undefined}
                      activeStyle={valid() ? { opacity: 0.7 } : undefined}
                      style={{
                        width: side(),
                        height: side(),
                        borderRadius: 3,
                        backgroundColor:
                          index() > today() ? 'transparent' : c().heat[cell()?.heat ?? 0],
                        borderWidth: isSelected() ? 2 : history() && index() === today() ? 1.4 : 0,
                        borderColor: isSelected() ? c().text : c().accent,
                      }}
                    />
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
      </View>
      <View style={{ ...row, justifyContent: 'flex-end', gap: 4 }}>
        <Label value={t('less')} />
        <Each of={c().heat} key="index">
          {(color) => <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: color() }} />}
        </Each>
        <Label value={t('more')} />
      </View>
    </View>
  );
}

const openLabel = () => local('Open AnkiDroid', 'Открыть AnkiDroid');

const streakTarget = () => Number(state().prefs.streakTarget) || 7;
const portraitWidth = () => (Math.min(windowSize().width, 640) - 40) * 0.48;

function StreakMilestone() {
  const enabled = computed(() => {
    const { prefs, notificationsAllowed } = state();
    return prefs.milestone === 'streakTarget' &&
      (prefs.animate !== 'off' || (prefs.notifications === 'on' && notificationsAllowed !== false));
  });
  const remaining = computed(() => {
    const { streak = 0, today } = activity();
    const progress = streak % streakTarget();
    // At a multiple carried over from yesterday, today's review begins a new interval.
    return progress === 0 && streak > 0 && today ? 0 : streakTarget() - progress;
  });
  return (
    <If when={enabled()}>
      <View style={{ minHeight: 64, width: '84%', gap: 7 }}>
        <If when={activity().kind === 'ready'}>
          <View style={{ height: 5, backgroundColor: c().line, borderRadius: 3 }}>
            <View style={{
              height: 5, borderRadius: 3, backgroundColor: c().accent,
              width: `${100 * (1 - remaining() / streakTarget())}%`,
            }} />
          </View>
          <Text style={{ color: c().text, fontSize: 13, lineHeight: 17, textAlign: 'center' }}>
            {remaining()
              ? local(
                  remaining() + (remaining() === 1 ? ' day' : ' days') + ' to the next celebration',
                  'Дней до награды: ' + remaining(),
                )
              : local('Streak milestone reached', 'Цель серии достигнута')}
          </Text>
        </If>
      </View>
    </If>
  );
}

export function Home() {
  const animate = computed(() => state().celebrate && !state().award && !state().step);
  const elapsed = signal(1200);
  effect(() => {
    if (!animate()) return;
    if (reduceMotion()) {
      change({ celebrate: false });
      return;
    }
    let start: number | undefined;
    let frame = 0;
    function tick(now: number) {
      start ??= now;
      elapsed.set(now - start);
      if (now - start < 950) frame = requestAnimationFrame(tick);
      else change({ celebrate: false });
    }
    elapsed.set(0);
    frame = requestAnimationFrame(tick);
    cleanup(() => cancelAnimationFrame(frame));
  });
  function count(n: number | undefined, delay: number) {
    const f = Math.min(1, Math.max(0, (elapsed() - delay) / 620));
    return n === undefined ? '—' : String(Math.round(n * (1 - (1 - f) ** 3)));
  }
  function openAnki() {
    dismissStudyDay();
    post(permission() ? 'permission' : 'open');
  }
  const permission = () => activity().kind === 'permission';
  const unavailable = () => ['missing', 'unsupported'].includes(activity().kind);
  const due = () => (activity().dueReviews ?? 0) > 0;
  const learn = () => (activity().newToday ?? 0) < Number(state().prefs.newTarget || 5);
  const mood = () => activity().today ? 'happy' : 'waiting';
  return (
    <View style={{ gap: 14 }}>
      <View
        style={{
          minHeight: 208,
          borderRadius: 16,
          backgroundColor: c().hero,
          overflow: 'hidden',
          justifyContent: 'center',
        }}
      >
        <Portrait
          drawable={character()[mood()]}
          style={{
            position: 'absolute', bottom: 0, right: 0, width: '48%',
            height: Math.min(198, portraitWidth() / character().portraitAspect[mood()]),
          }}
        />
        <View style={{ width: '52%', paddingVertical: 4, alignItems: 'center' }}>
          <View style={{ width: '100%', height: 100, alignItems: 'center', justifyContent: 'center' }}>
            <Laurels color={c().accent} />
            <Text
              adjustsFontSizeToFit
              style={{
                ...display,
                color: c().text,
                fontSize: 76,
                width: '48%',
                textAlign: 'center',
                numberOfLines: 1,
              }}
            >
              {count(activity().streak, 0)}
            </Text>
          </View>
          <Text style={{ color: c().accent, fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 6 }}>
            {activity().kind === 'unavailable' && activity().streak !== undefined
              ? local('Last known streak', 'Последняя серия') : t('streak')}
          </Text>
          <StreakMilestone />
        </View>
      </View>
      <If
        when={activity().kind === 'ready' && activity().queueCleared && !learn()}
        else={
          <If
            when={unavailable()}
            else={
              <Button
                minHeight={60}
                primary={permission() || due() || (activity().kind === 'ready' && learn())}
                trailingIcon="arrow-up-right"
                busyLabel={activity().kind === 'loading' ? t('refreshing') : undefined}
                label={
                  permission() ? t('connect')
                    : activity().kind === 'unavailable' ? openLabel()
                    : activity().kind !== 'ready' ? t('refreshing')
                    : due() && activity().today ? local('Continue reviewing', 'Продолжить повторение')
                    : due() ? t('startReviews')
                    : learn() ? local('Learn new cards', 'Учить новые карты')
                    : openLabel()
                }
                tap={openAnki}
              />
            }
          >
            <View style={{ minHeight: 60, justifyContent: 'center' }}>
              <Label value={t(activity().kind)} />
            </View>
          </If>
        }
      >
        <View
          role="button"
          accessibilityLabel={openLabel()}
          onPress={openAnki}
          style={{
            ...row,
            minHeight: 60,
            paddingHorizontal: 16,
            borderRadius: 14,
            backgroundColor: c().subtle,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text style={{ color: c().text, fontWeight: '700' }}>
              {excludedCount() ? local('Selected reviews complete', 'Выбранные повторы завершены') : t('reviewsComplete')}
            </Text>
            <Text style={{ color: c().accent }}>{openLabel()}</Text>
          </View>
          <ReviewStamp
            ink={
              state().prefs.appearance === 'dark' || (state().prefs.appearance !== 'light' && state().dark)
                ? '#FF927D'
                : '#9F2D26'
            }
          />
        </View>
      </If>
      <View style={{ gap: 22, paddingTop: 10, paddingBottom: 6 }}>
        <View style={{ ...row, gap: 18 }}>
          <Each of={['reviewed', 'learned']} key="index">
            {(name, i) => (
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: c().text, fontSize: 14 }}>{t(name())}</Text>
                <Text style={{ fontSize: 34, fontWeight: '700', color: c().text }}>
                  {i() ? count(activity().newToday, 305) : count(activity().today, 160)}
                </Text>
                <Text style={{ color: c().muted, fontSize: 13 }}>
                  {local('Avg. ', 'Ср. ') + ((i() ? activity().dailyLearned : activity().dailyReviewed) ?? '—') + local(' / day', ' в день')}
                </Text>
              </View>
            )}
          </Each>
          <View style={{ position: 'absolute', left: '48%', width: 1, height: '100%', backgroundColor: c().line }} />
        </View>
        <View style={{ height: 1, backgroundColor: c().line }} />
      </View>
      <History />
      <If when={state().status || activity().kind === 'unavailable' || permission()}>
        <Label value={state().status || t(activity().kind)} />
      </If>
    </View>
  );
}
