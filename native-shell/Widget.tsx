import { Icon } from './art';
import { nativeComponent, View, Text, signal, windowSize, computed } from 'nsh';
import { Slider } from 'nsh/base';
import { characters, themeIds } from './generated/data';
import { state, post, change, save, go, colors as c, t, theme, character } from './store';
import { Label, Card, Choices, Portrait, row } from './ui';
import type { Bounds } from './state';
import { widgetSnapshot } from './widgetSnapshot';
const Preview = nativeComponent<{
  data: ReturnType<typeof widgetSnapshot>;
}>('streak.widget', { props: ['data'] });
const layouts = ['current', 'focus', 'first', 'dailyQuests'];
const candidates = computed(() => state().sizes.filter((item) => item.size === state().size));
const bounds = computed(
  (): Bounds =>
    candidates().find((item) => item.id === state().widgetId) ??
    candidates()[0] ?? { width: 360, height: state().size === 'compact' ? 97 : 202, size: state().size, id: 0 },
);
const layout = () => state().prefs['layout-' + state().size] || 'current';
function Sample(p: { layout: string; opacity?: number }) {
  const scale = computed(() =>
    Math.min(
      1,
      (Math.min(windowSize().width, 640) - 72) / bounds().width,
      (state().page === 'layouts' ? 188 : 168) / bounds().height,
    ),
  );
  const sample = computed(() => widgetSnapshot(state(), bounds(), theme(), p.layout, p.opacity));
  return (
    <View
      style={{
        height: state().page === 'layouts' ? bounds().height * scale() : 168,
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <View
        style={{
          width: bounds().width * scale(),
          height: bounds().height * scale(),
          borderRadius: p.layout === 'studyPulse' ? 0 : 16,
          overflow: 'hidden',
        }}
      >
        <Preview data={sample()} style={{ width: '100%', height: '100%', pointerEvents: 'none' }} />
      </View>
    </View>
  );
}

function Sizes() {
  return (
    <Choices
      values={['compact', 'tall']}
      selected={state().size}
      select={(id) => change({ widgetId: undefined, size: id === 'compact' ? 'compact' : 'tall' })}
    />
  );
}
export function Widget() {
  const slider = signal<number | null>(null);
  const value = () => slider() ?? Number(state().prefs.transparency || 0);
  return (
    <View style={{ gap: 14 }}>
      <If when={state().status}>
        <Label value={state().status} />
      </If>
      <If
        when={state().page === 'themes'}
        else={
          <>
            <If
              when={state().page === 'layouts'}
              else={
                <>
                  <View
                    role="button"
                    accessibilityLabel={t('character')}
                    onPress={() => go('themes')}
                    style={{
                      ...row,
                      minHeight: 64,
                      paddingHorizontal: 15,
                      paddingVertical: 8,
                      gap: 12,
                      borderRadius: 16,
                      backgroundColor: c().surface,
                      borderWidth: 1,
                      borderColor: c().line,
                    }}
                  >
                    <View
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: 10,
                        backgroundColor: c().hero,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Portrait
                        drawable={state().activity.today ? character().happy : character().waiting}
                        style={{ width: 36, height: 36 }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Label value={t('character')} />
                      <Text style={{ color: c().text, fontWeight: '700', fontSize: 17 }}>{character().name}</Text>
                    </View>
                    <Icon name="chevron-right" size={20} color={c().muted} />
                  </View>
                  <Card>
                    <View style={row}>
                      <Text role="header" style={{ flex: 1, color: c().text, fontSize: 18, fontWeight: '700' }}>
                        {t('homeWidgetPreview')}
                      </Text>
                      <View
                        role="button"
                        accessibilityLabel={t('addWidget')}
                        onPress={() => post('pin')}
                        style={{
                          ...row,
                          minHeight: 48,
                          paddingHorizontal: 11,
                          borderRadius: 12,
                          backgroundColor: c().accent,
                        }}
                      >
                        <Icon name="plus" color={c().onAccent} size={18} />
                        <Text style={{ fontWeight: '700', color: c().onAccent }}>{t('addWidgetShort')}</Text>
                      </View>
                    </View>
                    <View style={row}>
                      <View style={{ flex: 1 }}>
                        <Sizes />
                      </View>
                      <View
                        role="button"
                        accessibilityLabel={t('themePreview')}
                        onPress={() => change({ flip: !state().flip })}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 12,
                          justifyContent: 'center',
                          alignItems: 'center',
                          backgroundColor: c().subtle,
                        }}
                      >
                        <Icon
                          name={!!state().activity.today !== state().flip ? 'smile' : 'frown'}
                          color={c().accent}
                          size={22}
                        />
                      </View>
                    </View>
                    <If when={candidates().length > 1}>
                      <View style={row}>
                        <Each of={candidates()} key={(item) => item.id}>
                          {(item) => (
                            <View
                              role="radio"
                              onPress={() => change({ widgetId: item().id })}
                              accessibilityState={{ checked: item().id === bounds().id }}
                              style={{
                                flex: 1,
                                minHeight: 48,
                                borderRadius: 10,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: item().id === bounds().id ? c().hero : c().subtle,
                              }}
                            >
                              <Text style={{ color: c().text }}>
                                {Math.round(item().width) + ' × ' + Math.round(item().height)}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </If>
                    <View style={{ backgroundColor: c().background, borderRadius: 12 }}>
                      <Sample layout={layout()} opacity={value()} />
                    </View>
                    <View
                      role="button"
                      accessibilityLabel={t('layout')}
                      onPress={() => go('layouts')}
                      style={{ ...row, minHeight: 48, borderTopWidth: 1, borderTopColor: c().line }}
                    >
                      <Text style={{ flex: 1, color: c().text, fontWeight: '700' }}>{t('layout')}</Text>
                      <Label value={t(layout())} />
                      <Icon name="chevron-right" size={20} color={c().muted} />
                    </View>
                    <View style={row}>
                      <Text style={{ flex: 1, color: c().text, fontWeight: '600' }}>{t('transparency')}</Text>
                      <Text style={{ color: c().accent }}>{value()}%</Text>
                    </View>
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
                </>
              }
            >
              <Sizes />
              <Each of={state().size === 'compact' ? ['studyPulse', ...layouts] : layouts} key={(id) => id}>
                {(id) => (
                  <View
                    role="radio"
                    accessibilityLabel={t(id())}
                    accessibilityState={{ checked: layout() === id() }}
                    onPress={() => save('layout-' + state().size, id())}
                    style={{
                      gap: 8,
                      padding: 14,
                      borderRadius: 16,
                      borderWidth: 2,
                      backgroundColor: c().surface,
                      borderColor: layout() === id() ? c().accent : c().line,
                    }}
                  >
                    <View style={{ ...row, minHeight: 24 }}>
                      <Text
                        style={{
                          flex: 1,
                          fontSize: 15,
                          fontWeight: '700',
                          color: layout() === id() ? c().accent : c().text,
                        }}
                      >
                        {t(id())}
                      </Text>
                      <Text style={{ fontSize: 18, color: c().accent }}>{layout() === id() ? '✓' : '○'}</Text>
                    </View>
                    <Sample layout={id()} />
                  </View>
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
