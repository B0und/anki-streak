import type { MessageDescriptor } from '@lingui/core';
import { Icon } from './art';
import { nativeComponent, View, Text, signal, computed, token } from 'nsh';
import { msg } from '@lingui/core/runtime-macro';
import { defaultLayout, widgetLayouts } from './generated/data';
import { state, post, change, save, go, t, theme, character, catalog, desktop } from './store';
import {
  contentWidth, Button, Card, Choices, IconButton, Label, Portrait, Pressable, RadioCard, RadioList, Slider,
  SwitchRow,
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
const layoutMessages: Record<string, MessageDescriptor> = {
  current: msg`Daily Progress`,
  focus: msg`Daily Focus`,
  first: msg`Streak First`,
  dailyQuests: msg`Daily quests`,
  studyPulse: msg`Study Pulse`,
};
const layoutLabel = (id: string) => t(layoutMessages[id] ?? msg`Layout`);
const sizeMessages: Record<string, MessageDescriptor> = {
  compact: msg`Compact`,
  tall: msg`Tall`,
};
const sizeLabel = (id: string) => t(sizeMessages[id] ?? msg`Widget`);
const pinned = () => state().prefs.pinned === 'on';
const locked = () => state().prefs.positionLocked === 'on';

const twoColumn = () => desktop && contentWidth() >= 710;
const splitSampleWidth = () => (contentWidth() - 118) / 2;

function Sample(p: { layout: string; opacity?: number; width?: number }) {
  const scale = computed(() =>
    Math.min(
      1,
      (p.width ?? contentWidth() - 72) / bounds().width,
      (state().page === 'layouts' ? 188 : 168) / bounds().height,
    ),
  );
  const sample = computed(() => widgetSnapshot(state(), bounds(), theme(), p.layout, p.opacity, character().palette));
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
      accessibilityLabel={t(msg`Widget size`)}
      values={['compact', 'tall']}
      selected={state().size}
      select={(id) => {
        change({ widgetId: undefined, size: id === 'compact' ? 'compact' : 'tall' });
        if (desktop) post('size', id);
      }}
      label={sizeLabel}
    />
  );
}

function CharacterRow() {
  return (
    <Pressable
      variant="card"
      accessibilityLabel={t(msg`Character`)}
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
        <Label value={t(msg`Character`)} />
        <Text class="text-lg font-bold text-card-foreground">{character().name}</Text>
      </View>
      <Icon name="chevron-right" size={20} color={token('muted-foreground')} />
    </Pressable>
  );
}

function PreviewHeader() {
  return (
    <View class="flex-row items-center gap-2.5">
      <Text role="header" class="flex-1 text-lg font-bold text-card-foreground">
        {t(desktop ? msg`Desktop widget preview` : msg`Home widget preview`)}
      </Text>
      <If when={!desktop}>
        <Button
          primary
          icon="plus"
          label={t(msg`Add`)}
          accessibilityLabel={t(msg`Add home-screen widget`)}
          tap={() => post('pin')}
        />
      </If>
    </View>
  );
}

function ShowOnDesktop() {
  return (
    <If when={desktop}>
      <SwitchRow
        label={t(msg`Show on desktop`)}
        checked={pinned()}
        onChange={() => post('pin')}
      />
    </If>
  );
}

function SizeMoodControls() {
  return (
    <View class="flex-row items-center gap-2.5">
      <View class="flex-1">
        <Sizes />
      </View>
      <IconButton
        label={t(msg`Flip preview mood`)}
        icon={!!state().activity.today !== state().flip ? 'smile' : 'frown'}
        tap={() => change({ flip: !state().flip })}
      />
    </View>
  );
}

function DimensionChoices() {
  const candidateValues = computed(() => candidates().map((item) => String(item.id)));
  const candidateLabel = (id: string) => {
    const item = candidates().find((entry) => String(entry.id) === id);
    return item ? Math.round(item.width) + ' × ' + Math.round(item.height) : '';
  };
  return (
    <If when={candidates().length > 1}>
      <Choices
        variant="tiles"
        accessibilityLabel={t(msg`Widget dimensions`)}
        values={candidateValues()}
        selected={String(bounds().id)}
        select={(id) => change({ widgetId: Number(id) })}
        label={candidateLabel}
        accessibleLabel={candidateLabel}
      />
    </If>
  );
}

function SampleBox(p: { opacity: number; width?: number }) {
  return (
    <View class="rounded-(--radius) bg-background">
      <Sample layout={layout()} opacity={p.opacity} width={p.width} />
    </View>
  );
}

function PositionSettings() {
  return (
    <If when={desktop}>
      <SwitchRow
        label={t(msg`Lock position`)}
        checked={locked()}
        onChange={() => post('lock')}
      />
      <View class="flex-row gap-2.5">
        <View class="flex-1">
          <Button
            label={t(msg`Reset size`)}
            disabled={locked()}
            tap={() => post('resetSize')}
          />
        </View>
        <View class="flex-1">
          <Button
            label={t(msg`Reset position`)}
            disabled={locked()}
            tap={() => post('resetPosition')}
          />
        </View>
      </View>
    </If>
  );
}

function LayoutRow() {
  return (
    <Pressable
      variant="quiet"
      accessibilityLabel={t(msg`Layout`)}
      onPress={() => go('layouts')}
      class="min-h-12 gap-2.5 border-t border-border px-0"
    >
      <Text class="flex-1 text-base font-bold text-foreground">{t(msg`Layout`)}</Text>
      <Label value={layoutLabel(layout())} />
      <Icon name="chevron-right" size={20} color={token('muted-foreground')} />
    </Pressable>
  );
}

function TransparencyControl(p: {
  value: number;
  onInput: (next: number) => void;
  onCommit: (next: number) => void;
}) {
  return (
    <>
      <View class="flex-row items-center gap-2.5">
        <Text class="flex-1 text-base font-semibold text-card-foreground">{t(msg`Background transparency`)}</Text>
        <Text class="text-primary">{p.value}%</Text>
      </View>
      <Slider
        accessibilityLabel={t(msg`Background transparency`)}
        min={0}
        max={100}
        step={1}
        value={p.value}
        onChange={p.onInput}
        onChangeEnd={p.onCommit}
      />
    </>
  );
}

export function Widget() {
  const slider = signal<number | null>(null);
  const value = () => slider() ?? Number(state().prefs.transparency || 0);
  const adjustTransparency = (next: number) => slider.set(next);
  const commitTransparency = (next: number) => {
    save('transparency', String(next));
    slider.set(null);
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
                <If
                  when={twoColumn()}
                  else={
                    <>
                      <CharacterRow />
                      <Card>
                        <PreviewHeader />
                        <ShowOnDesktop />
                        <SizeMoodControls />
                        <DimensionChoices />
                        <SampleBox opacity={value()} />
                        <PositionSettings />
                        <LayoutRow />
                        <TransparencyControl
                          value={value()}
                          onInput={adjustTransparency}
                          onCommit={commitTransparency}
                        />
                      </Card>
                    </>
                  }
                >
                  <View class="flex-row items-start gap-3.5">
                    <View class="flex-1">
                      <Card>
                        <PreviewHeader />
                        <SizeMoodControls />
                        <DimensionChoices />
                        <SampleBox opacity={value()} width={splitSampleWidth()} />
                      </Card>
                    </View>
                    <View class="flex-1 gap-3.5">
                      <CharacterRow />
                      <Card>
                        <ShowOnDesktop />
                        <PositionSettings />
                        <LayoutRow />
                        <TransparencyControl
                          value={value()}
                          onInput={adjustTransparency}
                          onCommit={commitTransparency}
                        />
                      </Card>
                    </View>
                  </View>
                </If>
              }
            >
              <Sizes />
              <RadioList variant="cards" accessibilityLabel={t(msg`Layout`)}>
                <Each of={widgetLayouts[state().size]} key={(id) => id}>
                  {(id) => (
                    <RadioCard
                      variant="tile"
                      checked={layout() === id()}
                      accessibilityLabel={layoutLabel(id())}
                      onSelect={() => save('layout-' + state().size, id())}
                    >
                      <View class="flex-row items-center gap-2 min-h-6">
                        <Text class="flex-1 text-base font-bold text-foreground group-checked:text-primary">
                          {layoutLabel(id())}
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
        <RadioList variant="cards" accessibilityLabel={t(msg`Character`)}>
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
