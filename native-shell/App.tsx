import { mount, View, Scroll, Text, computed, safeAreaInsets, windowSize } from 'nsh';
import { Icon } from './art';
import { Medal } from './medal';
import { Today } from './Today';
import { Widget } from './Widget';
import { Settings } from './Settings';
import { Social } from './Social';
import { Button, Card, Label, Portrait, display, row } from './ui';
import { state, change, connect, go, back, post, onboard, character, colors as c, t, awards } from './store';

const tabs = ['today', 'widget', 'progress', 'leaderboards', 'settings'] as const;
const icons = {
  today: 'house',
  widget: 'panels-top-left',
  progress: 'trophy',
  leaderboards: 'chart-no-axes-column-increasing',
  settings: 'settings',
} as const;

const activity = () => state().activity;
const title = () => ['', 'onboardingWelcome', 'onboardingConnect', 'onboardingRoutine'][state().step];
function Progress() {
  return (
    <View style={{ gap: 14 }}>
      <Card title={t('dailyQuests')}>
        <Each of={['firstReview', 'reviewTarget', 'newTarget', 'finishDue']} key={(id) => id}>
          {(id) => (
            <View style={{ ...row, minHeight: 48 }}>
              <Text style={{ flex: 1, color: c().text }}>{t(id())}</Text>
              <Text style={{ color: c().accent, fontWeight: '700' }}>
                {id() === 'firstReview'
                  ? activity().today
                    ? '✓'
                    : '—'
                  : id() === 'finishDue'
                    ? activity().today && !activity().dueReviews
                      ? '✓'
                      : (activity().dueReviews ?? '—')
                    : String((id() === 'reviewTarget' ? activity().today : activity().newToday) ?? '—') +
                      ' / ' +
                      (state().prefs[id()] || (id() === 'reviewTarget' ? '20' : '5'))}
              </Text>
            </View>
          )}
        </Each>
      </Card>
      <Card title={t('achievements')}>
        <Each of={awards} key={(id) => id}>
          {(id) => (
            <Button
              label={t(id() + 'Award')}
              icon="medal"
              disabled={!state().prefs['earned-achievements']?.split(',').includes(id())}
              tap={() => change({ award: id() })}
            />
          )}
        </Each>
      </Card>
    </View>
  );
}
function Intro() {
  return (
    <Scroll style={{ flex: 1 }}>
      <View style={{ padding: 24, gap: 18 }}>
        <Button label={t('onboardingSkip')} tap={() => onboard(0)} />
        <Portrait drawable={character().happy} style={{ width: '100%', height: 218 }} />
        <Text style={{ ...display, fontSize: 32, color: c().text }}>{t(title())}</Text>
        <Label value={t(title() + 'Detail')} />
        <If when={state().step === 2 && state().activity.kind === 'permission'}>
          <Button primary label={t('connect')} tap={() => post('permission')} />
        </If>
        <Button
          primary
          label={t(state().step === 3 ? 'onboardingFinish' : 'onboardingContinue')}
          tap={() => onboard((state().step + 1) % 4)}
        />
        <If when={state().step > 1}>
          <Button label={t('back')} tap={back} />
        </If>
      </View>
    </Scroll>
  );
}
function Screen() {
  const page = computed(() => state().page);
  const sub = () => ['themes', 'layouts', 'friends'].includes(page());
  const selected = () => (page() === 'friends' ? 'settings' : sub() ? 'widget' : page());
  return (
    <View style={{ flex: 1 }}>
      <View style={{ ...row, minHeight: 62, paddingHorizontal: 20 }}>
        <If when={sub()}>
          <View
            role="button"
            accessibilityLabel={t('back')}
            onPress={back}
            style={{ width: 48, height: 48, justifyContent: 'center' }}
          >
            <Icon name="arrow-left" size={22} color={c().accent} />
          </View>
        </If>
        <Text role="header" style={{ ...display, fontSize: 28, color: c().text, flex: 1 }}>
          {page() === 'today' ? 'Anki Streak' : t(page() === 'layouts' ? 'widgetLayouts' : page())}
        </Text>
      </View>
      <Each of={[page()]} key={(id) => id}>
        {(id) => (
          <Scroll style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
            <View style={{ paddingHorizontal: 20, paddingBottom: 24 }}>
              <If when={id() === 'today'}>
                <Today />
              </If>
              <If when={['widget', 'themes', 'layouts'].includes(id())}>
                <Widget />
              </If>
              <If when={id() === 'progress'}>
                <Progress />
              </If>
              <If when={id() === 'settings'}>
                <Settings />
              </If>
              <If when={id() === 'leaderboards' || id() === 'friends'}>
                <Social />
              </If>
            </View>
          </Scroll>
        )}
      </Each>
      <View
        role="tablist"
        style={{ ...row, gap: 0, backgroundColor: c().surface, borderTopWidth: 1, borderTopColor: c().line }}
      >
        <Each of={tabs} key={(id) => id}>
          {(id) => (
            <View
              role="tab"
              accessibilityLabel={t(id())}
              accessibilityState={{ selected: selected() === id() }}
              onPress={() => go(id())}
              style={{ minHeight: 54, flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 }}
            >
              <Icon name={icons[id()]} color={selected() === id() ? c().accent : c().muted} size={24} />
              <Text
                style={{
                  fontWeight: '600',
                  fontSize: id() === 'leaderboards' || windowSize().width < 360 ? 10 : 12,
                  color: selected() === id() ? c().accent : c().muted,
                }}
              >
                {t(id())}
              </Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
function App() {
  connect();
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
                  <Button primary label={t('awardContinue')} tap={() => change({ award: '' })} />
                </View>
              </Scroll>
            )}
          </If>
        }
      >
        <Intro />
      </If>
    </View>
  );
}
mount(App);
