import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/runtime-macro';
import { RestartNotice, UpdateBar } from './Update';
import { AccessibilityPrompt } from './Accessibility';
import { type GestureResponderEvent, type ViewRef, createMotion, mount, signal, token, untracked, View, Scroll, Text, computed, effect, safeAreaInsets, setColorScheme, windowSize } from 'nsh';
import { Icon } from './art';
import { Medal } from './medal';
import { Home, dismissStudyDay } from './Home';
import { Widget } from './Widget';
import { GoalNotice } from './Goals';
import { Settings, settingsTitle, PreferenceSheet } from './Settings';
import { Confirmation, Social, SocialFeedback } from './Social';
import { useAppTheme } from './theme';
import { Button, IconButton, Label, Portrait, Pressable, TabBar, TabItem, display, row, railWidth } from './ui';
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
  t,
  awards,
  agentActive,
  agentAction,
  activityMessage,
  desktop,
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
const onboardingTitles: MessageDescriptor[] = [
  msg`Make it a streak`,
  msg`Make it a streak`,
  msg`Connect your reviews`,
  msg`Give today a goal`,
];
const onboardingDetails: MessageDescriptor[] = [
  msg`See what you’ve studied, keep your streak going, and give your favorite character a reason to smile.`,
  msg`See what you’ve studied, keep your streak going, and give your favorite character a reason to smile.`,
  desktop
    ? msg`Open Anki with AnkiConnect enabled to read your review counts and due cards.`
    : msg`Allow Anki Streak to read your review counts and due cards from AnkiDroid.`,
  msg`Daily quests give you something to aim for. Over time, your study streak earns permanent achievements.`,
];
const title = () => onboardingTitles[state().step] ?? onboardingTitles[1];
const titleDetail = () => onboardingDetails[state().step] ?? onboardingDetails[1];
function activityHelp(kind: string) {
  if (desktop) {
    return kind === 'loading'
      ? t(msg`Refreshing…`)
      : t(msg`Open Anki with AnkiConnect enabled, then refresh.`);
  }
  return activityMessage(kind);
}
const connectLabel = () => {
  const kind = state().activity.kind;
  if (kind === 'ready') {
    return t(desktop ? msg`AnkiConnect connected` : msg`AnkiDroid connected`);
  }
  return activityHelp(kind);
};
const tabMessages: Record<(typeof tabs)[number], MessageDescriptor> = {
  home: msg`Home`,
  widget: msg`Widget`,
  progress: msg`Progress`,
  leaderboards: msg`Leaderboards`,
  settings: msg`Settings`,
};
const awardMessages: Record<string, { title: MessageDescriptor; detail: MessageDescriptor }> = {
  firstReview: { title: msg`First Steps`, detail: msg`Review your first card.` },
  clearQueue: { title: msg`All Caught Up`, detail: msg`Finish a day’s due reviews.` },
  weekStreak: { title: msg`One Full Week`, detail: msg`Review for 7 days in a row.` },
  monthStreak: { title: msg`Thirty Strong`, detail: msg`Review for 30 days in a row.` },
};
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
    { id: 'firstReview', title: msg`First review of the day`, icon: 'book-open', value: today ? 1 : 0, target: 1 },
    {
      id: 'questReviews',
      title: msg`Review cards`,
      icon: 'list-checks',
      value: today ?? 0,
      target: Number(state().prefs.reviewTarget || 20),
    },
    { id: 'questNew', title: msg`Learn new cards`, icon: 'layers', value: newToday ?? 0, target: Number(state().prefs.newTarget || 5) },
    { id: 'questDue', title: msg`Clear due reviews`, icon: 'check', value: queueCleared ? 1 : 0, target: 1 },
  ] as const;
});
function Progress() {
  const ready = computed(() => activity().kind === 'ready');
  return (
    <View style={{ gap: 14 }}>
      <View style={{ ...row, justifyContent: 'space-between', paddingHorizontal: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: c().muted }}>{t(msg`Daily quests`)}</Text>
        <Label
          value={
            ready()
              ? t(msg`${{ count: activity().progress?.completed ?? 0 }} of ${{ total: 4 }} done`)
              : '—'
          }
        />
      </View>
      <View style={{ backgroundColor: c().surface, paddingHorizontal: 15, borderRadius: 18 }}>
        <Each of={quests()} key={(q) => q.id}>
          {(q) => (
            <View
              style={{
                ...row,
                minHeight: 57,
                borderTopWidth: q().id === 'firstReview' ? 0 : 1,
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
                        ? t(msg`Done`)
                        : q().id === 'questDue' && activity().dueReviews
                          ? t(msg`${{ count: activity().dueReviews }} left`)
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
        <Text style={{ fontSize: 15, fontWeight: '600', color: c().muted }}>{t(msg`Achievements`)}</Text>
        <Label
          value={t(msg`${{ count: earned().length }} of ${{ total: 4 }} earned`)}
        />
      </View>
      <View style={{ backgroundColor: c().surface, paddingHorizontal: 15, borderRadius: 18 }}>
        <Each of={awards} key={(id) => id}>
          {(id) => (
            <Pressable
              variant="plain"
              accessibilityLabel={
                t(awardMessages[id()]?.title ?? msg`Achievement`) + ' · ' +
                t(earned().includes(id()) ? msg`Replay celebration` : msg`Locked`)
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
                <Text style={{ color: c().text, fontWeight: '700' }}>{t(awardMessages[id()]?.title ?? msg`Achievement`)}</Text>
                <Label value={t(awardMessages[id()]?.detail ?? msg`Achievement`)} />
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
        <Label value={activityHelp(activity().kind)} />
      </If>
    </View>
  );
}
function ConnectionStatus() {
  if (desktop) {
    return (
      <View style={{ minHeight: 48, justifyContent: 'center', gap: 8 }}>
        <Label value={connectLabel()} />
        <If when={!['ready', 'loading'].includes(state().activity.kind)}>
          <Button primary label={t(msg`Refresh`)} tap={() => post('refresh')} />
        </If>
      </View>
    );
  }
  return (
    <View style={{ minHeight: 48, justifyContent: 'center' }}>
      <If
        when={state().activity.kind === 'permission'}
        else={<Label value={connectLabel()} />}
      >
        <Button primary label={t(msg`Connect AnkiDroid`)} tap={() => post('permission')} />
      </If>
    </View>
  );
}
function Intro() {
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ padding: 24, gap: 18 }}>
        <Label value={t(msg`Step ${{ step: state().step }} of 3`)} />
        <Button label={t(msg`Skip`)} tap={() => onboard(0)} />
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
        <Label value={t(titleDetail())} />
        <If when={state().step === 2}>
          <ConnectionStatus />
        </If>
        <If when={state().step === 3}>
          <Label
            value={t(
              desktop
                ? msg`Choose a character and show the widget on your desktop from the Widget tab.`
                : msg`Add a character to your home screen from the Widget tab.`,
            )}
          />
        </If>
        <Button
          primary
          label={t(
            state().step === 3
              ? msg`Go to Home`
              : state().step === 2 && !desktop && state().activity.kind === 'permission'
                ? msg`Connect later`
                : msg`Continue`,
          )}
          tap={() => onboard((state().step + 1) % 4)}
        />
        <If when={state().step > 1}>
          <Button label={t(msg`Back`)} tap={back} />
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
        {t(msg`Refreshing…`)}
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

const railItems = ['home', 'widget', 'progress', 'leaderboards', 'friends', 'agent'] as const;
const railIcons = { ...icons, friends: 'users', agent: 'sparkles' } as const;

function Rail(p: { selected: string }) {
  return (
    <View class="items-center gap-2 border-r border-border bg-card py-4" style={{ width: railWidth }}>
      <View class="mb-3 size-10 items-center justify-center rounded-(--radius-card) bg-primary">
        <Icon name="layers" size={23} color={token('primary-foreground')} />
      </View>
      <Each of={railItems} key={(id) => id}>
        {(id) => (
          <IconButton
            label={id() === 'home' ? t(msg`Today`) : settingsTitle(id())}
            icon={railIcons[id()]}
            selected={p.selected === id()}
            variant={p.selected === id() ? 'default' : 'ghost'}
            tap={() => go(id())}
          />
        )}
      </Each>
      <View class="flex-1" />
      <IconButton icon="settings" label={t(msg`Settings`)} selected={p.selected === 'settings'}
        variant={p.selected === 'settings' ? 'default' : 'ghost'} tap={() => go('settings')} />
    </View>
  );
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
      style={{ flex: 1, flexDirection: desktop ? 'row' : 'column' }}
    >
      <If when={desktop}>
        <Rail selected={['agent', 'friends'].includes(page()) ? page() : selected()} />
      </If>
      <View style={{ flex: 1 }}>
      <View style={{ ...row, minHeight: desktop ? 70 : 62, paddingHorizontal: 20, width: '100%', maxWidth: desktop ? 1000 : undefined, alignSelf: 'center' }}>

        <If when={sub() && !(desktop && ['agent', 'friends'].includes(page()))}>
          <IconButton
            label={t(msg`Back`)}
            icon="arrow-left"
            variant="ghost"
            tap={back}
          />
        </If>
        <Text
          role="header"
          style={{
            ...(desktop || ['settings', 'progress'].includes(selected()) ? { fontWeight: '700' as const } : display),
            fontSize: desktop ? 26 : ['settings', 'progress'].includes(selected()) ? (sub() ? 23 : 30) : 28,
            color: c().text,
            flex: 1,
          }}
        >
          {page() === 'home'
            ? desktop ? t(msg`Today`) : 'Anki Streak'
            : settingsTitle(page() === 'layouts' ? 'widgetLayouts' : page())}
        </Text>
        <If when={desktop && page() === 'home'}>
          <View class="size-2 rounded-full bg-primary" />
          <Label value={state().activity.kind === 'ready' ? t(msg`Anki connected`)
            : state().activity.kind === 'loading' ? t(msg`Refreshing…`) : t(msg`Anki offline`)} />
          <IconButton label={t(msg`Refresh`)} icon="refresh-ccw" variant="ghost"
            disabled={state().refreshing} tap={() => post('refresh')} />
        </If>
        <If when={agentActive() && page() !== 'agent'}>
          <Button label={t(msg`End session`)} tap={() => agentAction('stop')} />
        </If>
        <If when={page() === 'home' && state().savedHome && (state().checkingStudy || state().refreshing)}>
          <StudyRefresh />
        </If>
      </View>
      <Each of={[page()]} key={(id) => id}>
        {(id) => (
          <Scroll
            style={{ flex: 1, width: '100%', maxWidth: desktop ? 1000 : 640, alignSelf: 'center' }}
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
      <If when={!desktop}>
      <TabBar
        accessibilityLabel={t(msg`Sections`)}
        class="border-t border-border bg-card"
      >
        <Each of={tabs} key={(id) => id}>
          {(id) => (
            <TabItem
              label={t(tabMessages[id()])}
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
                {t(tabMessages[id()])}
              </Text>
            </TabItem>
          )}
        </Each>
      </TabBar>
      </If>
      </View>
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
                  <Text style={{ ...display, fontSize: 34, color: '#FFF3CE' }}>{t(awardMessages[award()]?.title ?? msg`Achievement`)}</Text>
                  <Text style={{ fontSize: 16, color: '#E0C9B4' }}>{t(awardMessages[award()]?.detail ?? msg`Achievement`)}</Text>
                  <If when={state().extraAwards}>
                    <Text style={{ color: '#FFF3CE' }}>
                      {t(msg`You unlocked ${{ count: state().extraAwards ?? 0 }} more`)}
                    </Text>
                  </If>
                  <Button primary label={t(msg`Continue`)} tap={() => change({ award: '' })} />
                </View>
              </Scroll>
            )}
          </If>
        }
      >
        <Intro />
      </If>
      <If when={!desktop && state().accessibilityPrompt && !state().step && !state().award}>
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
            <Button primary label={t(msg`Try again`)} tap={readSnapshot} />
          </If>
        </View>
      }
    >
      <Content />
    </If>
  );
}
mount(App);
