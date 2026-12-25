import { Icon } from './art';
import { nativeComponent, View, Text, signal, windowSize, computed, token } from 'nsh';
import { defaultLayout, widgetLayouts } from './generated/data';
import { state, post, change, save, go, local, t, theme, character, catalog } from './store';
import {
  Button, Card, Choices, IconButton, Label, Portrait, Pressable, RadioCard, RadioList, Slider,
} from './ui';
import type { Bounds } from './state';
import { widgetSnapshot } from './widgetSnapshot';

const Preview = nativeComponent<{
  data: ReturnType<typeof widgetSnapshot>;
}>('streak.widget', { props: ['data'] });
const candidates = computed(() => state().sizes.filter((item) => item.size === state().size));
const bounds = computed(
  (): Bounds =>
    candidates().find((item) => item.id === state().widgetId) ??
    candidates()[0] ?? { width: 360, height: state().size === 'compact' ? 97 : 202, size: state().size, id: 0 },
);
const layout = () => state().prefs['layout-' + state().size] || defaultLayout;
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
      accessibilityLabel={local('Widget size', 'Размер виджета')}
      values={['compact', 'tall']}
      selected={state().size}
      select={(id) => change({ widgetId: undefined, size: id === 'compact' ? 'compact' : 'tall' })}
    />
  );
}
export function Widget() {
  const slider = signal<number | null>(null);
  const value = () => slider() ?? Number(state().prefs.transparency || 0);
  const candidateValues = computed(() => candidates().map((item) => String(item.id)));
  const candidateLabel = (id: string) => {
    const item = candidates().find((entry) => String(entry.id) === id);
    return item ? Math.round(item.width) + ' × ' + Math.round(item.height) : '';
  };
  return (
    <View class="gap-3.5">
      <If
        when={state().page === 'themes'}
        else={
          <>
            <If
              when={state().page === 'layouts'}
              else={
                <>
                  <Pressable
                    variant="card"
                    accessibilityLabel={t('character')}
                    onPress={() => go('themes')}
                    class="min-h-16 gap-3 px-4 py-2"
                  >
                    <View class="size-11 items-center justify-center rounded-(--radius-small) bg-hero">
                      <Portrait
                        drawable={state().activity.today ? character().happy : character().waiting}
                        style={{ width: 36, height: 36 }}
                      />
                    </View>
                    <View class="flex-1">
                      <Label value={t('character')} />
                      <Text class="text-lg font-bold text-card-foreground">{character().name}</Text>
                    </View>
                    <Icon name="chevron-right" size={20} color={token('muted-foreground')} />
                  </Pressable>
                  <Card>
                    <View class="flex-row items-center gap-2.5">
                      <Text role="header" class="flex-1 text-lg font-bold text-card-foreground">
                        {t('homeWidgetPreview')}
                      </Text>
                      <Button
                        primary
                        icon="plus"
                        label={t('addWidgetShort')}
                        accessibilityLabel={t('addWidget')}
                        tap={() => post('pin')}
                      />
                    </View>
                    <View class="flex-row items-center gap-2.5">
                      <View class="flex-1">
                        <Sizes />
                      </View>
                      <IconButton
                        label={t('themePreview')}
                        icon={!!state().activity.today !== state().flip ? 'smile' : 'frown'}
                        tap={() => change({ flip: !state().flip })}
                      />
                    </View>
                    <If when={candidates().length > 1}>
                      <Choices
                        variant="tiles"
                        accessibilityLabel={local('Widget dimensions', 'Размеры виджета')}
                        values={candidateValues()}
                        selected={String(bounds().id)}
                        select={(id) => change({ widgetId: Number(id) })}
                        label={candidateLabel}
                        accessibleLabel={candidateLabel}
                      />
                    </If>
                    <View class="rounded-(--radius) bg-background">
                      <Sample layout={layout()} opacity={value()} />
                    </View>
                    <Pressable
                      variant="quiet"
                      accessibilityLabel={t('layout')}
                      onPress={() => go('layouts')}
                      class="min-h-12 gap-2.5 border-t border-border px-0"
                    >
                      <Text class="flex-1 text-base font-bold text-foreground">{t('layout')}</Text>
                      <Label value={t(layout())} />
                      <Icon name="chevron-right" size={20} color={token('muted-foreground')} />
                    </Pressable>
                    <View class="flex-row items-center gap-2.5">
                      <Text class="flex-1 text-base font-semibold text-card-foreground">{t('transparency')}</Text>
                      <Text class="text-primary">{value()}%</Text>
                    </View>
                    <Slider
                      accessibilityLabel={t('transparency')}
                      min={0}
                      max={100}
                      step={1}
                      value={value()}
                      onChange={(next) => slider.set(next)}
                      onChangeEnd={(next) => {
                        save('transparency', String(next));
                        slider.set(null);
                      }}
                    />
                  </Card>
                </>
              }
            >
              <Sizes />
              <RadioList variant="cards" accessibilityLabel={t('layout')}>
                <Each of={widgetLayouts[state().size]} key={(id) => id}>
                  {(id) => (
                    <RadioCard
                      variant="tile"
                      checked={layout() === id()}
                      accessibilityLabel={t(id())}
                      onSelect={() => save('layout-' + state().size, id())}
                    >
                      <View class="flex-row items-center gap-2 min-h-6">
                        <Text class="flex-1 text-base font-bold text-foreground group-checked:text-primary">
                          {t(id())}
                        </Text>
                        <Icon
                          name={layout() === id() ? 'circle-check' : 'circle'}
                          size={18}
                          color={layout() === id() ? token('primary') : token('muted-foreground')}
                        />
                      </View>
                      <Sample layout={id()} />
                    </RadioCard>
                  )}
                </Each>
              </RadioList>
            </If>
          </>
        }
      >
        <RadioList variant="cards" accessibilityLabel={t('character')}>
          <Each of={catalog()} key={(item) => item.id}>
            {(item) => (
              <RadioCard
                variant="media"
                checked={item().id === theme()}
                accessibilityLabel={item().name}
                onSelect={() => save('theme', item().id)}
              >
                <Portrait drawable={item().happy} style={{ width: 112, height: 120 }} />
                <View class="flex-1 gap-1 pe-3.5">
                  <Text class="text-lg font-bold text-card-foreground">{item().name}</Text>
                  <Text class="text-sm text-muted-foreground">{item().source}</Text>
                </View>
              </RadioCard>
            )}
          </Each>
        </RadioList>
      </If>
      <If when={state().status}>
        <Label value={state().status} />
      </If>
    </View>
  );
}
