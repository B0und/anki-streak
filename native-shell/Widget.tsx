import { nativeComponent, View, Text, signal, windowSize, computed } from 'nsh';
import { Slider } from 'nsh/base';
import { characters, themeIds } from './generated/data';
import { state, post, change, save, go, colors as c, t, theme, character } from './store';
import { Button, Card, Choices, Portrait, row } from './ui';

const Preview = nativeComponent<{
  data: {
    width: number;
    height: number;
    layout: string;
    happy: boolean;
    theme: string;
    opacity: string;
    reviews?: number;
  };
}>('streak.widget', { props: ['data'] });
const layouts = ['current', 'focus', 'first', 'dailyQuests'];
const w = () => Math.max(80, Math.min(windowSize().width - 72, 380));
const h = () => (state().size === 'compact' ? 94 : 176);
const layout = () => state().prefs['layout-' + state().size] || 'current';
function Sample(p: { layout: string }) {
  const sample = computed(() => ({
    layout: p.layout,
    width: Math.floor(w()),
    height: h(),
    theme: theme(),
    opacity: state().prefs.transparency,
    happy: !!state().activity.today !== state().flip,
    reviews: state().activity.today,
  }));
  return (
    <Preview data={sample()} style={{ width: w(), height: h(), alignSelf: 'center', pointerEvents: 'none' }} />
  );
}
export function Widget() {
  const slider = signal<number | null>(null);
  const value = () => slider() ?? Number(state().prefs.transparency || 0);
  return (
    <View style={{ gap: 14 }}>
      <If
        when={state().page === 'themes'}
        else={
          <>
            <Choices
              values={['compact', 'tall']}
              selected={state().size}
              select={(id) => change({ size: id === 'compact' ? 'compact' : 'tall' })}
            />
            <If
              when={state().page === 'layouts'}
              else={
                <>
                  <Button label={t('character')} detail={character().name} tap={() => go('themes')} />
                  <Card title={t('homeWidgetPreview')}>
                    <Sample layout={layout()} />
                    <Button
                      label={t('themePreview')}
                      icon={state().flip ? 'frown' : 'smile'}
                      tap={() => change({ flip: !state().flip })}
                    />
                    <Button label={t('layout')} detail={t(layout())} tap={() => go('layouts')} />
                    <Text style={{ color: c().text }}>
                      {t('transparency')} · {value()}%
                    </Text>
                    <Slider
                      accessibilityLabel={t('transparency')}
                      min={0}
                      max={100}
                      step={1}
                      value={value()}
                      trackStyle={{ height: 48, justifyContent: 'center', marginHorizontal: 5 }}
                      indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: c().line }}
                      rangeStyle={{ height: 5, borderRadius: 3, backgroundColor: c().accent }}
                      thumbStyle={{ width: 20, height: 20, borderRadius: 10, backgroundColor: c().accent }}
                      onChange={({ value }) => {
                        if (typeof value === 'number') slider.set(value);
                      }}
                      onChangeEnd={({ value }) => {
                        if (typeof value === 'number') save('transparency', String(value));
                        slider.set(null);
                      }}
                    />
                  </Card>
                  <Button primary label={t('addWidget')} tap={() => post('pin')} />
                </>
              }
            >
              <Each of={state().size === 'compact' ? ['studyPulse', ...layouts] : layouts} key={(id) => id}>
                {(id) => (
                  <Card>
                    <Sample layout={id()} />
                    <Button
                      label={t(id())}
                      primary={layout() === id()}
                      tap={() => save('layout-' + state().size, id())}
                    />
                  </Card>
                )}
              </Each>
            </If>
          </>
        }
      >
        <Each of={themeIds} key={(id) => id}>
          {(id) => (
            <View
              role="radio"
              accessibilityState={{ checked: id() === theme() }}
              onPress={() => save('theme', id())}
              style={{
                ...row,
                borderRadius: 16,
                backgroundColor: c().surface,
                borderColor: id() === theme() ? c().accent : c().line,
                borderWidth: 2,
                overflow: 'hidden',
              }}
            >
              <Portrait drawable={characters[id()].happy} style={{ width: 112, height: 120 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c().text, fontSize: 18, fontWeight: '700' }}>{characters[id()].name}</Text>
                <Text style={{ color: c().muted }}>{characters[id()].source}</Text>
              </View>
            </View>
          )}
        </Each>
      </If>
    </View>
  );
}
