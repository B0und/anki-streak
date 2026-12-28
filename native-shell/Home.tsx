import type { MessageDescriptor } from '@lingui/core';
import { View, Text, computed, signal, cleanup, effect, reduceMotion, token } from 'nsh';
import { msg, plural } from '@lingui/core/runtime-macro';
import { historyWeeks, rolloverHour } from './generated/data';
import { Icon, Laurels, ReviewStamp } from './art';
import { colors as c, t, state, character, post, change, excludedCount, russian, activityMessage, desktop } from './store';
import { contentWidth, Button, Label, Portrait, Pressable, display } from './ui';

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
  return russian() ? `${d}.${m}.${year}` : `${m}/${d}/${year}`;
}

function cardsReviewed(count: number) {
  return t(msg`${plural({ count }, { one: '# card reviewed', other: '# cards reviewed' })}`);
}

export function dismissStudyDay() {
  if (state().selectedStudyDay !== undefined) change({ selectedStudyDay: undefined });
}

const weekdayMessages: MessageDescriptor[] = [
  msg`Mon`, msg`Tue`, msg`Wed`, msg`Thu`, msg`Fri`, msg`Sat`, msg`Sun`,
];
const metricMessages: MessageDescriptor[] = [
  msg`Cards today`, msg`New cards today`,
];

const split = () => desktop && contentWidth() >= 700;
const historyWidth = () => Math.min(contentWidth() - 40 - (split() ? 200 : 0), 26 + historyWeeks * 31);
function History() {
  // Page insets, weekday labels and one gap per week.
  const side = computed(() => {
    const width = (desktop ? historyWidth() : contentWidth() - 40) - 26 - historyWeeks * 3;
    return Math.max(1, Math.floor(width / historyWeeks));
  });
  const history = computed(() => activity().history);
  const today = computed(() => (historyWeeks - 1) * 7 + (history()?.todayRow ?? 6));
  // Shift the observation to local wall time, then apply Anki's 4 a.m. rollover.
  const studyDay = computed(() => {
    const clock = activity().clock;
    return clock && Math.floor((clock.at + clock.offset - rolloverHour * 3_600_000) / dayMs);
  });
  const cells = computed(() => {
    const values = history()?.counts.slice(-today() - 1) ?? [];
    const sorted = values.filter((n) => n > 0).sort((a, b) => a - b);
    const thresholds = [0.45, 0.72, 0.9].map((p) => sorted[Math.floor((sorted.length - 1) * p)] || 0);
    const last = studyDay();
    return values.map((count, i) => {
      const ago = values.length - 1 - i;
      const day = last === undefined ? undefined : last - ago;
      const label = ago === 0 ? t(msg`Today`) : ago === 1 ? t(msg`Yesterday`)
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
    return day === undefined ? t(msg`Review history`) : formatDay(day);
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
          {selection()?.reviews ?? t(msg`${plural({ count: historyWeeks }, { one: '# week', other: '# weeks' })}`)}
        </Text>
      </View>
      <View class="gap-0.75">
        <Each of={weekdayMessages} key="index">
          {(day, y) => (
            <View class="flex-row items-center gap-0.75">
              <Text class="w-6.5 text-xs text-muted-foreground">{t(day())}</Text>
              <Each of={Array.from({ length: historyWeeks }, (_, i) => i)} key="index">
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
        <Label value={t(msg`Less`)} />
        <Each of={c().heat} key="index">
          {(color) => (
            <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: color() }} />
          )}
        </Each>
        <Label value={t(msg`More`)} />
      </View>
    </View>
  );
}

const openLabel = () => t(desktop ? msg`Study now` : msg`Open AnkiDroid`);

const portraitWidth = () => (contentWidth() - 40) * 0.48;

function StreakMilestone() {
  const enabled = computed(() => {
    const { prefs, notificationsAllowed } = state();
    return prefs.milestone === 'streakTarget' &&
      (prefs.animate !== 'off' || (prefs.notifications === 'on' && notificationsAllowed !== false));
  });
  const remaining = () => activity().progress?.remaining ?? 0;
  return (
    <If when={enabled()}>
      <View class="min-h-16 w-[84%] gap-2">
        <If when={activity().kind === 'ready' && !!activity().progress}>
          <View class="h-1.5 rounded-full bg-border">
            <View
              class="h-1.5 rounded-full bg-primary"
              style={{ width: `${100 * (1 - remaining() / (activity().progress?.interval || 1))}%` }}
            />
          </View>
          <Text class="text-center text-sm leading-5 text-foreground">
            {remaining()
              ? t(msg`${plural({ count: remaining() }, { one: '# day to the next celebration', other: '# days to the next celebration' })}`)
              : t(msg`Streak milestone reached`)}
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
  const permission = () => !desktop && activity().kind === 'permission';
  const unavailable = () => ['missing', 'unsupported'].includes(activity().kind);
  const due = () => (activity().dueReviews ?? 0) > 0;
  const learn = () => (activity().newToday ?? 0) < Number(state().prefs.newTarget || 5);
  const mood = () => activity().today ? 'happy' : 'waiting';
  if (desktop) {
    return (
      <View class="gap-5">
        <View class="justify-center overflow-hidden rounded-(--radius-card) bg-hero px-6" style={{ height: Math.min(230, Math.max(176, contentWidth() * 0.27)) }}>
          <View class="absolute -bottom-48 right-0 size-100 rounded-full border-[38px] border-primary/5" />
          <Portrait drawable={character()[mood()]}
            style={{ position: 'absolute', right: 12, bottom: 0, width: '45%', height: '98%' }} />
          <View class="items-start gap-1">
            <Text class="font-bold text-foreground" style={{ fontSize: 50 }}>{count(activity().today, 160)}</Text>
            <Text class="mb-2 text-base font-bold text-foreground">{t(msg`Cards reviewed today`)}</Text>
            <Button icon="play" primary label={openLabel()} tap={openAnki} />
          </View>
        </View>
        <View class={split() ? 'flex-row items-start gap-6' : 'gap-5'}>
        <View class={split() ? 'flex-1 gap-5 border-r border-border pr-5' : 'flex-row border-b border-border pb-5'}>
          <Each of={['streak', 'new', 'reviews']} key={(id) => id}>
            {(id) => (
              <View class={split() ? 'gap-1' : id() === 'streak' ? 'flex-1 gap-1' : 'flex-1 gap-1 border-l border-border pl-4'}>
                <View class="flex-row items-center gap-2">
                  <Icon name={id() === 'streak' ? 'flame' : id() === 'new' ? 'sparkles' : 'layers'}
                    size={16} color={token('primary')} />
                  <Label value={id() === 'streak' ? t(msg`Day streak`) : id() === 'new' ? t(msg`New cards`) : t(msg`Reviews`)} />
                </View>
                <View class="flex-row items-baseline gap-1.5">
                  <Text class="text-2xl font-bold text-foreground">
                    {id() === 'streak' ? count(activity().streak, 0) : id() === 'new' ? count(activity().newToday, 305) : count(activity().today, 160)}
                  </Text>
                  <If when={id() !== 'streak'}>
                    <Label value={'/ ' + (id() === 'new' ? state().prefs.newTarget : state().prefs.reviewTarget)} />
                  </If>
                </View>
              </View>
            )}
          </Each>
        </View>
        <View style={{ width: historyWidth(), alignSelf: 'center' }}>
          <History />
        </View>
        </View>
        <If when={state().status || activity().kind === 'unavailable'}>
          <Label value={state().status || t(msg`Open Anki with AnkiConnect enabled, then refresh.`)} />
        </If>
      </View>
    );
  }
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
              ? t(msg`Last known streak`) : t(msg`Day streak`)}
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
                busyLabel={activity().kind === 'loading' ? t(msg`Refreshing…`) : undefined}
                label={
                  permission() ? t(msg`Connect AnkiDroid`)
                    : activity().kind === 'unavailable' ? openLabel()
                    : activity().kind !== 'ready' ? t(msg`Refreshing…`)
                    : due() && activity().today ? t(msg`Continue reviewing`)
                    : due() ? t(msg`Start today’s reviews`)
                    : learn() ? t(msg`Learn new cards`)
                    : openLabel()
                }
                tap={openAnki}
              />
            }
          >
            <View class="min-h-15 justify-center">
              <Label
                value={desktop
                  ? t(msg`Open Anki with AnkiConnect enabled, then refresh.`)
                  : activityMessage(activity().kind)}
              />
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
              {excludedCount() ? t(msg`Selected reviews complete`) : t(msg`Today’s reviews complete`)}
            </Text>
            <Text class="text-primary">{openLabel()}</Text>
          </View>
          <ReviewStamp ink={token('reward-ink')} />
        </Pressable>
      </If>
      <View class="gap-5 pb-1.5 pt-2.5">
        <View class="flex-row gap-4.5">
          <Each of={metricMessages} key="index">
            {(name, i) => (
              <View class="flex-1 gap-1">
                <Text class="text-sm text-foreground">{t(name())}</Text>
                <Text class="text-4xl font-bold text-foreground">
                  {i() ? count(activity().newToday, 305) : count(activity().today, 160)}
                </Text>
                <Text class="text-sm text-muted-foreground">
                  {t(msg`Avg. ${{ value: (i() ? activity().dailyLearned : activity().dailyReviewed) ?? '—' }} / day`)}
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
        <Label
          value={state().status || (desktop
            ? t(msg`Open Anki with AnkiConnect enabled, then refresh.`)
            : activityMessage(activity().kind))}
        />
      </If>
    </View>
  );
}
