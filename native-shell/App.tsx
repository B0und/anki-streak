import { calculateStudy, startUpdateJob } from './generated/actor';
import { RestartNotice, UpdateBar } from './Update';
import { AccessibilityPrompt } from './Accessibility';
import { type GestureResponderEvent, type ViewRef, createMotion, host, mount, signal, token, untracked, View, Scroll, Text, computed, effect, safeAreaInsets, setColorScheme, windowSize } from 'nsh';
import { Icon } from './art';
import { Medal } from './medal';
import { Home, dismissStudyDay } from './Home';
import { Widget } from './Widget';
import { GoalNotice } from './Goals';
import { Settings, settingsTitle, PreferenceSheet } from './Settings';
import { Confirmation, Social, SocialFeedback } from './Social';
import { useAppTheme } from './theme';
import { Button, IconButton, Label, Portrait, Pressable, TabBar, TabItem, display, row } from './ui';
import {
  state,
  change,
  connect,
  readSnapshot,
  go,
  back,
  post,
  onboard,
  character,
  darkMode,
  colors as c,
  local,
  t,
  awards,
  agentActive,
  agentAction,
} from './store';

const tabs = ['home', 'widget', 'progress', 'leaderboards', 'settings'] as const;
const icons = {
  home: 'house',
  widget: 'panels-top-left',
  progress: 'trophy',
  leaderboards: 'chart-no-axes-column-increasing',
  settings: 'settings',
} as const;

const activity = () => state().activity;
const title = () => ['', 'onboardingWelcome', 'onboardingConnect', 'onboardingRoutine'][state().step];
const earned = computed(() =>
  awards.filter((id) => state().prefs['earned-achievements']?.split(',').includes(id)),
);
const awardIcon = {
  firstReview: 'sparkles',
  clearQueue: 'check',
  weekStreak: 'flame',
  monthStreak: 'trophy',
} as const;
const quests = computed(() => {
  const { today, newToday, queueCleared } = activity();
  return [
    { title: 'firstReview', icon: 'book-open', value: today ? 1 : 0, target: 1 },
    {
      title: 'questReviews',
      icon: 'list-checks',
      value: today ?? 0,
      target: Number(state().prefs.reviewTarget || 20),
    },
    { title: 'questNew', icon: 'layers', value: newToday ?? 0, target: Number(state().prefs.newTarget || 5) },
    { title: 'questDue', icon: 'check', value: queueCleared ? 1 : 0, target: 1 },
  ] as const;
});
function Progress() {
  const ready = computed(() => activity().kind === 'ready');
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...row, justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: c().muted }}>{t('dailyQuests')}</Text>
        <Label
          value={
            ready()
              ? t('questsComplete')
                  .replace('{count}', String(quests().filter((q) => q.value >= q.target).length))
                  .replace('{total}', '4')
              : '—'
          }
        />
      </View>
      <View style={{ backgroundColor: c().surface, paddingHorizontal: 15, borderRadius: 18 }}>
        <Each of={quests()} key={(q) => q.title}>
          {(q) => (
            <View
              style={{
                ...row,
                minHeight: 57,
                borderTopWidth: q().title === 'firstReview' ? 0 : 1,
                borderTopColor: c().line,
              }}
            >
              <Icon name={q().icon} size={19} color={q().value >= q().target ? c().accent : c().muted} />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={row}>
                  <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c().text }}>
                    {t(q().title)}
                  </Text>
                  <Text style={{ color: q().value >= q().target ? c().accent : c().muted }}>
                    {!ready()
                      ? '—'
                      : q().value >= q().target
                        ? t('questDone')
                        : q().title === 'questDue' && activity().dueReviews
                          ? local(activity().dueReviews + ' left', 'Осталось: ' + activity().dueReviews)
                          : q().value + ' / ' + q().target}
                  </Text>
                </View>
                <If when={q().target > 1}>
                  <View style={{ height: 5, marginRight: 0, backgroundColor: c().subtle, borderRadius: 2 }}>
                    <View
                      style={{
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: c().accent,
                        width: `${Math.min(1, q().value / q().target) * 100}%`,
                      }}
                    />
                  </View>
                </If>
              </View>
            </View>
          )}
        </Each>
      </View>
      <View style={{ ...row, justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: c().muted }}>{t('achievements')}</Text>
        <Label
          value={t('achievementsEarned').replace('{count}', String(earned().length)).replace('{total}', '4')}
        />
      </View>
      <View style={{ backgroundColor: c().surface, paddingHorizontal: 15, borderRadius: 18 }}>
        <Each of={awards} key={(id) => id}>
          {(id) => (
            <Pressable
              variant="plain"
              accessibilityLabel={
                t(id() + 'Award') + ' · ' + t(earned().includes(id()) ? 'replayAward' : 'awardLocked')
              }
              disabled={!earned().includes(id())}
              onPress={() => {
                if (earned().includes(id())) change({ award: id(), extraAwards: 0 });
              }}
              class="min-h-15 flex-row items-center gap-2.5"
            >
              <Icon
                name={awardIcon[id()]}
                color={earned().includes(id()) ? token('primary') : token('muted-foreground')}
                size={21}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: c().text, fontWeight: '700' }}>{t(id() + 'Award')}</Text>
                <Label value={t(id() + 'AwardDetail')} />
              </View>
              <Icon
                name={earned().includes(id()) ? 'play' : 'lock'}
                size={16}
                color={token('muted-foreground')}
              />
            </Pressable>
          )}
        </Each>
      </View>
      <If when={!ready() && activity().kind !== 'loading'}>
        <Label value={t(activity().kind)} />
      </If>
    </View>
  );
}
function Intro() {
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ padding: 24, gap: 18 }}>
        <Label value={t('onboardingStep').replace('{step}', String(state().step))} />
        <Button label={t('onboardingSkip')} tap={() => onboard(0)} />
        <View
          style={{
            height: Math.min(windowSize().height * 0.3, 238),
            backgroundColor: c().hero,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <If
            when={state().step === 1}
            else={<Icon name={state().step === 2 ? 'book-open' : 'trophy'} size={46} color={c().accent} />}
          >
            <Portrait drawable={character().happy} style={{ width: '100%', height: '100%' }} />
          </If>
        </View>
        <Text style={{ ...display, fontSize: 32, color: c().text }}>{t(title())}</Text>
        <Label value={t(title() + 'Detail')} />
        <If when={state().step === 2}>
          <View style={{ minHeight: 48, justifyContent: 'center' }}>
            <If
              when={state().activity.kind === 'permission'}
              else={
                <Label value={t(state().activity.kind === 'ready' ? 'onboardingConnected'
                  : state().activity.kind === 'loading' ? 'refreshing' : state().activity.kind)} />
              }
            >
              <Button primary label={t('connect')} tap={() => post('permission')} />
            </If>
          </View>
        </If>
        <If when={state().step === 3}>
          <Label value={t('onboardingWidget')} />
        </If>
        <Button
          primary
          label={t(
            state().step === 3
              ? 'onboardingFinish'
              : state().step === 2 && state().activity.kind === 'permission'
                ? 'onboardingLater'
                : 'onboardingContinue',
          )}
          tap={() => onboard((state().step + 1) % 4)}
        />
        <If when={state().step > 1}>
          <Button label={t('back')} tap={back} />
        </If>
      </View>
    </Scroll>
  );
}
function StudyRefresh() {
  const spin = createMotion({ enter: 'spin' });
  return (
    <View style={{ ...row, gap: 5, maxWidth: '30%' }}>
      <View style={spin.style}>
        <Icon name="refresh-ccw" size={16} color={c().accent} />
      </View>
      <Text adjustsFontSizeToFit style={{ color: c().muted, fontSize: 13, numberOfLines: 1, flexShrink: 1 }}>
        {t('refreshing')}
      </Text>
    </View>
  );
}

// A drag can still fire onPress when the whole page fits without scrolling.
function outsideDayTap() {
  const tapSlop = 8;
  let start: { x: number; y: number } | undefined;
  return {
    start(event: GestureResponderEvent) {
      start = event.touches.length > 1 ? undefined : { x: event.pageX, y: event.pageY };
    },
    move(event: GestureResponderEvent) {
      if (start && Math.hypot(event.pageX - start.x, event.pageY - start.y) > tapSlop) start = undefined;
    },
    press() {
      if (start) dismissStudyDay();
    },
  };
}

function Screen() {
  const page = computed(() => state().page);
  const daySelected = () => page() === 'home' && state().selectedStudyDay !== undefined;
  const outside = outsideDayTap();
  const sub = () => !tabs.some((tab) => tab === page());
  const selected = () => (['themes', 'layouts'].includes(page()) ? 'widget' : sub() ? 'settings' : page());
  const tabRefs: Partial<Record<(typeof tabs)[number], ViewRef>> = {};
  const blockedTab = signal<string | undefined>(undefined);
  const focusTab = (id: string | undefined) => {
    const tab = tabs.find((entry) => entry === id);
    if (tab) tabRefs[tab]?.focus();
  };
  function selectTab(id: (typeof tabs)[number]) {
    const before = state().page;
    go(id);
    if (state().page !== before || !state().discardTo) return;
    // NSH Tabs activates on arrow/Home/End focus moves. The dirty Goals guard keeps
    // the current page while remembering the destination; focus can keep moving
    // across tabs until the guard is cancelled or discarded.
    blockedTab.set(id);
  }
  effect(() => {
    const current = state().page;
    const discard = state().discardTo;
    const target = untracked(() => blockedTab());
    if (!target || discard) return;
    untracked(() => blockedTab.set(undefined));
    if (current === 'goals') focusTab(selected());
    else if (current === target) focusTab(target);
  });
  return (
    <View
      focusable={false}
      accessible={false}
      onTouchStartCapture={daySelected() ? outside.start : undefined}
      onTouchMoveCapture={daySelected() ? outside.move : undefined}
      onPress={daySelected() ? outside.press : undefined}
      style={{ flex: 1 }}
    >
      <View style={{ ...row, minHeight: 62, paddingHorizontal: 20 }}>
        <If when={sub()}>
          <IconButton
            label={t('back')}
            icon="arrow-left"
            variant="ghost"
            tap={back}
          />
        </If>
        <Text
          role="header"
          style={{
            ...(['settings', 'progress'].includes(selected()) ? { fontWeight: '700' as const } : display),
            fontSize: ['settings', 'progress'].includes(selected()) ? (sub() ? 23 : 30) : 28,
            color: c().text,
            flex: 1,
          }}
        >
          {page() === 'home'
            ? 'Anki Streak'
            : settingsTitle(page() === 'layouts' ? 'widgetLayouts' : page())}
        </Text>
        <If when={agentActive() && page() !== 'agent'}>
          <Button label={local('End session', 'Завершить сеанс')} tap={() => agentAction('stop')} />
        </If>
        <If when={page() === 'home' && state().savedHome && (state().checkingStudy || state().refreshing)}>
          <StudyRefresh />
        </If>
      </View>
      <Each of={[page()]} key={(id) => id}>
        {(id) => (
          <Scroll
            style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}
            contentStyle={id() === 'home' ? { flexGrow: 1 } : undefined}
          >
            <View
              accessible={false}
              focusable={false}
              onPress={daySelected() ? outside.press : undefined}
              style={{
                flexGrow: id() === 'home' ? 1 : 0,
                paddingHorizontal: selected() === 'settings' ? 18 : 20,
                paddingBottom: selected() === 'settings' ? 16 : 24,
              }}
            >
              <If when={id() === 'home'}>
                <Home />
              </If>
              <If when={['widget', 'themes', 'layouts'].includes(id())}>
                <Widget />
              </If>
              <If when={id() === 'progress'}>
                <Progress />
              </If>
              <If when={selected() === 'settings' && id() !== 'friends'}>
                <Settings />
              </If>
              <If when={id() === 'leaderboards' || id() === 'friends'}>
                <Social />
              </If>
            </View>
          </Scroll>
        )}
      </Each>
      <If when={page() === 'leaderboards' || page() === 'friends'}>
        <SocialFeedback />
      </If>
      <If when={state().undo && ['settings', 'rewards'].includes(page())}>
        <GoalNotice />
      </If>
      <If when={state().restartPrompt && state().stagedBuild && !state().update}>
        <RestartNotice />
      </If>
      <If when={selected() !== 'settings' && state().prompt && state().update}>
        <UpdateBar />
      </If>
      <TabBar
        accessibilityLabel={local('Sections', 'Разделы')}
        class="border-t border-border bg-card"
      >
        <Each of={tabs} key={(id) => id}>
          {(id) => (
            <TabItem
              label={t(id())}
              selected={selected() === id()}
              onPress={() => selectTab(id())}
              ref={(node) => { tabRefs[id()] = node; }}
            >
              <Icon
                name={icons[id()]}
                color={selected() === id() ? token('primary') : token('muted-foreground')}
                size={24}
              />
              <If when={id() === 'settings' && state().update}>
                <View class="absolute right-4 top-1 size-2.5 rounded-full bg-primary" />
              </If>
              <Text
                adjustsFontSizeToFit
                class={`${selected() === id() ? 'font-semibold text-primary' : 'font-semibold text-muted-foreground'} max-w-full text-center text-xs`}
                style={{ numberOfLines: 1 }}
              >
                {t(id())}
              </Text>
            </TabItem>
          )}
        </Each>
      </TabBar>
      <If when={page() === 'settings'}>
        <PreferenceSheet />
      </If>
      <If when={page() === 'friends' && state().signedIn}>
        <Confirmation />
      </If>
    </View>
  );
}
function Content() {
  return (
    <View
      style={{
        flex: 1,
        paddingTop: safeAreaInsets()().top,
        paddingBottom: safeAreaInsets()().bottom,
        backgroundColor: c().background,
      }}
    >
      <If
        when={state().step > 0}
        else={
          <If when={state().award} else={<Screen />}>
            {(award) => (
              <Scroll style={{ flex: 1, backgroundColor: '#231713' }}>
                <View style={{ alignItems: 'center', gap: 14, padding: 20 }}>
                  <Medal award={awards.find((id) => id === award()) ?? 'firstReview'} accent={c().accent} />
                  <Text style={{ ...display, fontSize: 34, color: '#FFF3CE' }}>{t(award() + 'Award')}</Text>
                  <Text style={{ fontSize: 16, color: '#E0C9B4' }}>{t(award() + 'AwardDetail')}</Text>
                  <If when={state().extraAwards}>
                    <Text style={{ color: '#FFF3CE' }}>
                      {t('additionalAwards').replace('{count}', String(state().extraAwards))}
                    </Text>
                  </If>
                  <Button primary label={t('awardContinue')} tap={() => change({ award: '' })} />
                </View>
              </Scroll>
            )}
          </If>
        }
      >
        <Intro />
      </If>
      <If when={state().accessibilityPrompt && !state().step && !state().award}>
        <AccessibilityPrompt />
      </If>
    </View>
  );
}
function App() {
  useAppTheme();
  effect(() => setColorScheme(darkMode() ? 'dark' : 'light'));
  connect();
  return (
    <If
      when={state().connected}
      else={
        <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
          <If when={state().status}>
            <Button primary label={local('Try again', 'Повторить')} tap={readSnapshot} />
          </If>
        </View>
      }
    >
      <Content />
    </If>
  );
}
if (host.params.updateJob !== undefined) {
  startUpdateJob(host.params.updateJob, (ok) => host.post('updateJob', { ok }));
} else if (host.params.study !== undefined) {
  host.post('studyResult', calculateStudy(host.params.study));
} else {
  mount(App);
}
