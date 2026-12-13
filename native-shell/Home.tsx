import { View, Text, computed, signal, cleanup, effect, reduceMotion, windowSize } from 'nsh';
import { Laurels, ReviewStamp } from './art';
import { colors as c, local, t, state, character, post, change, excludedCount } from './store';
import { Card, Button, Label, Portrait, row, display } from './ui';

function History() {
  // Page insets, card padding and border, weekday labels, then the 17 gaps.
  const side = computed(() => {
    const width = Math.min(windowSize().width, 640) - 40 - 32 - 26 - 17 * 3;
    return Math.max(1, Math.floor(width / 17));
  });
  const history = computed(() => state().activity.history);
  const today = computed(() => 112 + (history()?.todayRow ?? 6));
  const cells = computed(() => {
    const values = history()?.counts.slice(-today() - 1) ?? [];
    const sorted = values.filter((n) => n > 0).sort((a, b) => a - b);
    const thresholds = [0.45, 0.72, 0.9].map((p) => sorted[Math.floor((sorted.length - 1) * p)] || 0);
    return Array.from({ length: 119 }, (_, i) =>
      values[i] ? 1 + thresholds.filter((n) => values[i] > n).length : 0,
    );
  });
  return (
    <Card title={t('activity')}>
      <View style={{ gap: 3 }}>
        <Each of={['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']} key="index">
          {(day, y) => (
            <View style={{ ...row, gap: 3 }}>
              <Text style={{ fontSize: 10, width: 26, color: c().muted }}>{t(day())}</Text>
              <Each of={Array.from({ length: 17 }, (_, i) => i)} key="index">
                {(x) => (
                  <View
                    style={{
                      width: side(),
                      height: side(),
                      borderRadius: 3,
                      backgroundColor:
                        x() * 7 + y() > today() ? 'transparent' : c().heat[cells()[x() * 7 + y()]],
                      borderWidth: history() && x() * 7 + y() === today() ? 1.4 : 0,
                      borderColor: c().accent,
                    }}
                  />
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
      <View style={{ ...row, justifyContent: 'flex-end', gap: 4 }}>
        <Text style={{ color: c().muted, flex: 1, fontSize: 12 }}>{t('historyWeeks')}</Text>
        <Label value={t('less')} />
        <Each of={c().heat} key="index">
          {(color) => <View style={{ width: 11, height: 11, borderRadius: 3, backgroundColor: color() }} />}
        </Each>
        <Label value={t('more')} />
      </View>
    </Card>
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
    const { streak = 0, today } = state().activity;
    const progress = streak % streakTarget();
    // At a multiple carried over from yesterday, today's review begins a new interval.
    return progress === 0 && streak > 0 && today ? 0 : streakTarget() - progress;
  });
  return (
    <If when={enabled()}>
      <View style={{ minHeight: 64, width: '84%', gap: 7 }}>
        <If when={state().activity.kind === 'ready' && !state().activity.streakPending}>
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
  const activity = computed(() => state().activity);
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
          borderRadius: 22,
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
        <View style={{ width: '53%', alignItems: 'center' }}>
          <View style={{ width: '100%', minHeight: 112, alignItems: 'center', justifyContent: 'center' }}>
            <Laurels color={c().accent} />
            <Text
              adjustsFontSizeToFit
              style={{
                ...display,
                color: c().text,
                fontSize: 58,
                width: '58%',
                textAlign: 'center',
                numberOfLines: 1,
              }}
            >
              {count(activity().streak, 0)}
            </Text>
            <Text style={{ color: c().accent, fontSize: 14, fontWeight: '700' }}>
              {t(activity().streakPending ? 'streakPending' : 'streak')}
            </Text>
          </View>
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
                icon="arrow-up-right"
                busyLabel={activity().kind === 'loading' ? t('refreshing') : undefined}
                label={
                  permission() ? t('connect')
                    : activity().kind === 'unavailable' ? openLabel()
                    : activity().kind !== 'ready' ? t('refreshing')
                    : due() ? t('startReviews')
                    : learn() ? local('Learn new cards', 'Учить новые карты')
                    : openLabel()
                }
                tap={() => post(permission() ? 'permission' : 'open')}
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
          onPress={() => post('open')}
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
      <Card>
        <View style={row}>
          <Each of={['reviewed', 'learned']} key="index">
            {(name, i) => (
              <View style={{ flex: 1, gap: 4 }}>
                <Label value={t(name())} />
                <Text style={{ fontSize: 32, fontWeight: '700', color: c().text }}>
                  {i() ? count(activity().newToday, 305) : count(activity().today, 160)}
                </Text>
                <Label
                  value={
                    String((i() ? activity().dailyLearned : activity().dailyReviewed) ?? '—') +
                    ' · ' +
                    t(i() ? 'avgNew' : 'avgReviews')
                  }
                />
              </View>
            )}
          </Each>
        </View>
      </Card>
      <History />
      <If when={state().status || activity().kind === 'unavailable' || permission()}>
        <Label value={state().status || t(activity().kind)} />
      </If>
    </View>
  );
}
