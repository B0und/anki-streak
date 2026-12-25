import { View, Text, computed, signal, cleanup, effect, reduceMotion, windowSize, token } from 'nsh';
import { Laurels, ReviewStamp } from './art';
import { colors as c, local, t, state, character, post, change, excludedCount, russian } from './store';
import { Button, Label, Portrait, Pressable, display } from './ui';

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
    <View class="gap-3.5">
      <View accessibilityLiveRegion="polite" class="flex-row flex-wrap items-center justify-between gap-2">
        <Text role="header" class="text-lg font-bold text-foreground">
          {heading()}
        </Text>
        <Text
          testID="review-history-summary"
          class={selection() ? 'text-sm text-foreground' : 'text-sm text-muted-foreground'}
        >
          {selection()?.reviews ?? t('historyWeeks')}
        </Text>
      </View>
      <View class="gap-0.75">
        <Each of={['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']} key="index">
          {(day, y) => (
            <View class="flex-row items-center gap-0.75">
              <Text class="w-6.5 text-xs text-muted-foreground">{t(day())}</Text>
              <Each of={Array.from({ length: 17 }, (_, i) => i)} key="index">
                {(x) => {
                  const index = () => x() * 7 + y();
                  const cell = () => cells()[index()];
                  const valid = () => cell()?.day !== undefined;
                  const isSelected = () => valid() && selection() === cell();
                  const cellStyle = () => ({
                    width: side(),
                    height: side(),
                    borderRadius: 3,
                    backgroundColor:
                      index() > today() ? 'transparent' : c().heat[cell()?.heat ?? 0] ?? 'transparent',
                    borderWidth: isSelected() ? 2 : history() && index() === today() ? 1.4 : 0,
                    borderColor: isSelected() ? token('foreground') : token('primary'),
                  });
                  return (
                    <If when={valid()} else={<View style={cellStyle()} />}>
                      <Pressable
                        variant="plain"
                        accessibilityLabel={cell().label + ', ' + cell().reviews}
                        selected={isSelected()}
                        hitSlop={1.5}
                        insetFocus
                        class="hover:opacity-90 active:opacity-70"
                        onPress={() => change({ selectedStudyDay: isSelected() ? undefined : cell().day })}
                        style={cellStyle()}
                      />
                    </If>
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
      </View>
      <View class="flex-row items-center justify-end gap-1">
        <Label value={t('less')} />
        <Each of={c().heat} key="index">
          {(color) => (
            <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: color() }} />
          )}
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
      <View class="min-h-16 w-[84%] gap-2">
        <If when={activity().kind === 'ready'}>
          <View class="h-1.5 rounded-full bg-border">
            <View
              class="h-1.5 rounded-full bg-primary"
              style={{ width: `${100 * (1 - remaining() / streakTarget())}%` }}
            />
          </View>
          <Text class="text-center text-sm leading-5 text-foreground">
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
    <View class="gap-3.5">
      <View class="min-h-52 justify-center overflow-hidden rounded-(--radius-card) bg-hero">
        <Portrait
          drawable={character()[mood()]}
          style={{
            position: 'absolute', bottom: 0, right: 0, width: '48%',
            height: Math.min(198, portraitWidth() / character().portraitAspect[mood()]),
          }}
        />
        <View class="w-[52%] items-center py-1">
          <View class="h-25 w-full items-center justify-center">
            <Laurels color={token('primary')} />
            <Text
              adjustsFontSizeToFit
              class="text-foreground"
              style={{
                ...display,
                fontSize: 76,
                width: '48%',
                textAlign: 'center',
                numberOfLines: 1,
              }}
            >
              {count(activity().streak, 0)}
            </Text>
          </View>
          <Text class="mb-1.5 text-center text-base font-bold text-primary">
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
                size="large"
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
            <View class="min-h-15 justify-center">
              <Label value={t(activity().kind)} />
            </View>
          </If>
        }
      >
        <Pressable
          variant="row"
          accessibilityLabel={openLabel()}
          onPress={openAnki}
          class="min-h-15 gap-3 px-4"
        >
          <View class="flex-1">
            <Text class="text-base font-bold text-foreground">
              {excludedCount() ? local('Selected reviews complete', 'Выбранные повторы завершены') : t('reviewsComplete')}
            </Text>
            <Text class="text-primary">{openLabel()}</Text>
          </View>
          <ReviewStamp ink={token('reward-ink')} />
        </Pressable>
      </If>
      <View class="gap-5 pb-1.5 pt-2.5">
        <View class="flex-row gap-4.5">
          <Each of={['reviewed', 'learned']} key="index">
            {(name, i) => (
              <View class="flex-1 gap-1">
                <Text class="text-sm text-foreground">{t(name())}</Text>
                <Text class="text-4xl font-bold text-foreground">
                  {i() ? count(activity().newToday, 305) : count(activity().today, 160)}
                </Text>
                <Text class="text-sm text-muted-foreground">
                  {local('Avg. ', 'Ср. ') + ((i() ? activity().dailyLearned : activity().dailyReviewed) ?? '—') + local(' / day', ' в день')}
                </Text>
              </View>
            )}
          </Each>
          <View class="absolute left-[48%] h-full w-px bg-border" />
        </View>
        <View class="h-px bg-border" />
      </View>
      <History />
      <If when={state().status || activity().kind === 'unavailable' || permission()}>
        <Label value={state().status || t(activity().kind)} />
      </If>
    </View>
  );
}
