import {
  computed, host, mount, nativeComponent, Scroll, signal, Text, View, windowSize,
  type ScrollRef, type ViewStyle,
} from 'nsh';
import { Input, Slider, Switch } from 'nsh/base';

import { Icon, Laurels, ReviewStamp } from './art';
import { Medal } from './medal';
import type { Award, Button, Colors, Row, Section, ShellModel, UpdatePrompt, WidgetSample } from '../src/nsh/model';

const Portrait = nativeComponent<{ drawable: string }>('streak.portrait', { props: ['drawable'] });
const GoogleSignIn = nativeComponent<{ label: string; dark: boolean; disabled: boolean }, { tap: null }>(
  'streak.googleSignIn', { props: ['label', 'dark', 'disabled'], events: ['tap'] },
);
const Widget = nativeComponent<{ data: WidgetSample }>('streak.widget', { props: ['data'] });

function action(id: string, value?: string | number | boolean) {
  host.post('action', { id, value });
}

type Palette = () => Colors;
const pressStyle = { opacity: 0.78 };
function rowIs<K extends Row['kind']>(row: Row, kind: K): row is Extract<Row, { kind: K }> {
  return row.kind === kind;
}

const horizontal: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 8 };
const screenWidth = () => Math.min(windowSize().width, 640);
const display = { fontFamily: 'serif', fontWeight: '700' } as const;

function Action(props: { button: () => Button; colors: Palette; tab?: boolean; segment?: boolean }) {
  const button = () => props.button();
  const colors = () => props.colors();
  const selected = () => Boolean(button().selected);
  const primary = () => Boolean(button().primary);
  const tab = props.tab ?? false;
  const segment = props.segment ?? false;
  const appearance = () => button().appearance;
  const glyph = () => button().icon;
  const hue = () => primary() ? colors().onAccent : colors().accent;
  const tint = () => selected() ? colors().accent : colors().muted;

  const frame = computed((): ViewStyle => {
    if (tab) return { minHeight: 49, flex: 1, justifyContent: 'center', alignItems: 'center', gap: 2 };
    if (segment) {
      return { minHeight: 48, flex: 1, justifyContent: 'center', alignItems: 'center',
        paddingHorizontal: 3, borderRadius: 10, backgroundColor: selected() ? colors().surface : 'transparent' };
    }
    switch (appearance()) {
      case 'review': return { ...horizontal, minHeight: 60, borderRadius: 14, paddingHorizontal: 16,
        paddingVertical: 6, backgroundColor: primary() ? colors().accent : colors().subtle, gap: 12 };
      case 'character': return { ...horizontal, minHeight: 64, gap: 12, paddingVertical: 8, paddingHorizontal: 15,
        borderRadius: 16, borderWidth: 1, borderColor: colors().line, backgroundColor: colors().surface };
      case 'theme': return { ...horizontal, minHeight: 127, gap: 0, borderRadius: 18, borderWidth: 1.5,
        borderColor: selected() ? colors().accent : colors().line, backgroundColor: colors().surface, overflow: 'hidden' };
      case 'link': return { ...horizontal, minHeight: 48, borderTopWidth: 1, borderTopColor: colors().line };
      case 'option': return { ...horizontal, minHeight: 48, paddingVertical: 8, paddingHorizontal: 8,
        marginHorizontal: -8, gap: 10, borderRadius: 8, backgroundColor: selected() ? colors().subtle : 'transparent' };
      case 'award': return { ...horizontal, minHeight: 62, paddingVertical: 9, paddingLeft: 12, paddingRight: 15,
        gap: 9, borderTopWidth: button().id === 'award.firstReview' ? 0 : 1, borderTopColor: colors().line };
      case 'add': return { ...horizontal, minHeight: 48, minWidth: 48, paddingHorizontal: 11,
        justifyContent: 'center', gap: 5, borderRadius: 12, backgroundColor: colors().accent };
      case 'icon': return { width: 48, height: 48, justifyContent: 'center', alignItems: 'center',
        borderRadius: 12, backgroundColor: colors().subtle, flexShrink: 0 };
      case 'quiet': return { minHeight: 48, justifyContent: 'center', alignItems: 'center' };
      case 'google': return { alignSelf: 'flex-start', width: 230, height: 48 };
      case undefined: return { minHeight: 48, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10,
        justifyContent: 'center', alignItems: 'center', backgroundColor: primary() ? colors().accent : colors().subtle };
    }
  });

  function content() {
    if (tab) {
      return <>
      <If when={glyph()}>{(name) => <Icon name={name()} color={tint()} size={25} />}</If>
      <Text style={{ color: tint(), fontSize: button().id === 'nav.leaderboards'
        ? windowSize().width < 360 ? 9 : 10 : windowSize().width < 360 ? 10 : 12, fontWeight: '600', textAlign: 'center' }}>
        {button().label}
      </Text>
      <If when={button().badge}><View style={{ position: 'absolute', right: 12, top: 4, width: 18, height: 18,
        borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors().accent }}>
        <Text style={{ fontSize: 10, color: colors().onAccent }}>1</Text>
      </View></If>
      </>;
    }
    if (segment) return <Text style={{ color: tint(), fontWeight: '700', textAlign: 'center' }}>{button().label}</Text>;
    switch (appearance()) {
      case 'review': return <>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: primary() ? colors().onAccent : colors().text }}>{button().label}</Text>
        <If when={button().stampInk}>{(ink) => <ReviewStamp ink={ink()} />}</If>
        <If when={glyph()}>{(name) => <Icon name={name()} color={hue()} size={22} />}</If>
      </>;
      case 'character': return <>
        <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: colors().hero,
          justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}>
          <If when={button().portrait}>{(drawable) => <Portrait drawable={drawable()} style={{ width: 36, height: 36 }} />}</If>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors().muted, fontSize: 12 }}>{button().label}</Text>
          <Text style={{ color: colors().text, fontSize: 17, fontWeight: '700' }}>{button().detail}</Text>
        </View>
        <Icon name="chevron-right" color={colors().muted} size={20} />
      </>;
      case 'theme': return <>
        <View style={{ width: '43%', height: 126, padding: 5, backgroundColor: button().portraitBackground }}>
          <If when={button().portrait}>{(drawable) => <Portrait drawable={drawable()} style={{ width: '100%', height: '100%' }} />}</If>
        </View>
        <View style={{ flex: 1, alignSelf: 'stretch', paddingTop: 36, paddingBottom: 8, paddingHorizontal: 12 }}>
          <Text style={{ ...display, color: colors().text, fontSize: 23 }}>{button().label}</Text>
          <Text style={{ marginTop: 3, color: colors().muted }}>{button().detail}</Text>
          <If when={button().selected}><Text style={{ marginTop: 7, color: colors().accent, fontWeight: '700' }}>{button().selectedLabel}</Text></If>
        </View>
      </>;
      case 'link': return <>
        <If when={glyph()}>{(name) => <Icon name={name()} color={colors().accent} size={20} />}</If>
        <Text style={{ flex: 1, fontSize: glyph() ? 17 : 14, fontWeight: '700', color: colors().text }}>{button().label}</Text>
        <If when={button().detail}>{(detail) => <Text style={{ flexShrink: 1, maxWidth: '60%', color: colors().muted }}>{detail()}</Text>}</If>
        <Icon name="chevron-right" color={colors().muted} size={20} />
      </>;
      case 'option': return <>
        <Icon name={selected() ? 'circle-check' : 'circle'} color={tint()} size={18} />
        <Text style={{ flex: 1, color: colors().text }}>{button().label}</Text>
      </>;
      case 'award': return <>
        <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: button().disabled ? colors().subtle : colors().hero,
          alignItems: 'center', justifyContent: 'center' }}>
          <If when={glyph()}>{(name) => <Icon name={name()} color={button().disabled ? colors().muted : colors().accent} size={21} />}</If>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors().text }}>{button().label}</Text>
          <Text style={{ fontSize: 13, color: colors().muted }}>{button().detail}</Text>
        </View>
        <Icon name={button().disabled ? 'lock' : 'play'} color={button().disabled ? colors().muted : colors().accent} size={16} />
      </>;
      case 'add': return <>
        <Icon name="plus" color={hue()} size={18} />
        <Text style={{ fontWeight: '700', color: hue() }}>{button().label}</Text>
      </>;
      case 'icon': return <If when={glyph()}>{(name) => <Icon name={name()} color={hue()} size={22} />}</If>;
      case 'google': return <GoogleSignIn label={button().label} dark={button().mode === 'dark'}
        disabled={Boolean(button().disabled)} onTap={() => action(button().id)} style={{ width: '100%', height: '100%' }} />;
      case 'quiet':
      case undefined: return <Text style={{ color: appearance() === 'quiet' ? colors().muted : primary() ? colors().onAccent : colors().text,
        fontWeight: '600', textAlign: 'center' }}>{button().label}</Text>;
    }
  }

  return <View role={appearance() === 'google' ? undefined : tab ? 'tab' : button().selected === undefined ? 'button' : 'radio'}
    accessibilityLabel={appearance() === 'google' ? undefined : button().accessibilityLabel ?? button().label}
    accessibilityHint={button().accessibilityHint}
    accessibilityState={{ disabled: Boolean(button().disabled), selected: selected(),
      checked: !tab && button().selected !== undefined ? selected() : undefined }}
    onPress={button().disabled || appearance() === 'google' ? undefined : () => action(button().id)}
    activeStyle={pressStyle} testID={button().id}
    style={{ ...frame(), opacity: button().disabled && !['review', 'award'].includes(appearance() ?? '') ? .55 : 1 }}>
    {content()}
  </View>;
}

function Segments(props: { row: () => Extract<Row, { kind: 'choices' }>; colors: Palette }) {
  return <View style={horizontal}>
    <View role="radiogroup" style={{ ...horizontal, flex: 1, gap: 4, padding: 4, borderRadius: 13,
      backgroundColor: props.colors().subtle }}>
      <Each of={props.row().options} key={(option) => option.id}>{(option) =>
        <Action colors={props.colors} button={option} segment />
      }</Each>
    </View>
    <If when={props.row().trailing}>{(button) => <Action colors={props.colors} button={button} />}</If>
  </View>;
}

function ScreenRow(props: { row: () => Row; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  const kind = computed(() => row().kind);
  return <>{(() => {
    switch (kind()) {
      case 'button': return <Action colors={colors} button={() => current('button').button} />;
      case 'choices': return <Segments row={() => current('choices')} colors={colors} />;
      case 'text': return <View style={horizontal}>
        <If when={current('text').icon}>{(name) => <Icon name={name()} color={colors().accent} size={22} />}</If>
        <Text style={{ flex: 1, color: colors()[current('text').tone ?? 'text'],
          fontSize: current('text').emphasis === 'intro' ? 16 : 14,
          lineHeight: current('text').emphasis === 'intro' ? 23 : 20 }}>{current('text').text}</Text>
      </View>;
      case 'switch': return <View style={{ ...horizontal, minHeight: 48, gap: 10 }}>
        <If when={current('switch').icon}>{(name) => <Icon name={name()} color={colors().muted} size={18} />}</If>
        <Text style={{ color: colors().text, flex: 1 }}>{current('switch').label}</Text>
        <Switch checked={current('switch').checked} accessibilityLabel={current('switch').label}
          onChange={({ checked }) => action(row().id, checked)} hitSlop={8}
          trackStyle={{ width: 42, height: 24, borderRadius: 12, backgroundColor: current('switch').checked ? colors().accent : colors().line }}
          thumbStyle={{ width: 18, height: 18, left: 3, top: 3, borderRadius: 9, backgroundColor: current('switch').checked ? colors().onAccent : colors().surface }}
          thumbClass="absolute checked:translate-x-[18px]" />
      </View>;
      case 'input': return <View style={current('input').numeric ? { ...horizontal, gap: 12 } : { gap: 5 }}>
        <Text style={{ color: colors().text, fontSize: 14, flex: current('input').numeric ? 1 : undefined }}>{current('input').label}</Text>
        <Input accessibilityLabel={current('input').label} testID={row().id}
          value={current('input').value} readonly={current('input').disabled}
          keyboardType={current('input').numeric ? 'number-pad' : 'default'}
          maxLength={current('input').maxLength} autoCapitalize="none" autoCorrect={false}
          selectTextOnFocus={current('input').numeric}
          onChange={({ value }) => action(row().id, value)}
          onBlur={() => { const blur = current('input').blur; if (blur) action(blur); }}
          style={{ minHeight: current('input').numeric ? 44 : 48, minWidth: current('input').numeric ? 66 : undefined,
            textAlign: current('input').numeric ? 'center' : 'left', padding: 9, fontSize: 16, color: colors().text,
            backgroundColor: colors().background, borderColor: colors().line, borderWidth: 1, borderRadius: 10 }} />
      </View>;
      case 'slider': return <Transparency row={() => current('slider')} colors={colors} />;
      case 'hero': return <Hero row={() => current('hero')} colors={colors} />;
      case 'metrics': return <View style={{ ...horizontal, alignItems: 'stretch', gap: 0,
        minHeight: 110, borderWidth: 1, borderColor: colors().line, borderRadius: 16, backgroundColor: colors().surface }}>
        <Each of={current('metrics').stats} key="index">{(stat, index) =>
          <View style={{ paddingVertical: 14, paddingHorizontal: 15, flex: 1, gap: 4, justifyContent: 'center',
            borderLeftWidth: index() > 0 ? 1 : 0, borderLeftColor: colors().line }}>
            <Text style={{ color: colors().text, fontSize: 13, fontWeight: '600' }}>{stat().label}</Text>
            <Text adjustsFontSizeToFit style={{ color: colors().text, fontSize: 32, fontWeight: '700',
              fontVariant: ['tabular-nums'], numberOfLines: 1 }}>{stat().value}</Text>
            <Text style={{ color: colors().muted, fontSize: 12 }}>{stat().detail}</Text>
          </View>
        }</Each>
      </View>;
      case 'heatmap': return <View style={{ gap: 12 }}>
        <View style={{ gap: 3 }}>
          <Each of={current('heatmap').rows} key="index">{(day) =>
            <View style={{ ...horizontal, minHeight: 12, gap: 3 }}>
              <Text style={{ color: colors().muted, fontSize: 9, lineHeight: 12, width: 27 }}>{day().label}</Text>
              <Each of={day().cells} key="index">{(cell) =>
                <View style={{ flex: 1, height: Math.max(2, (screenWidth() - 99 - day().cells.length * 3) / day().cells.length / 1.12),
                  borderRadius: 3, backgroundColor: cell().color,
                  borderWidth: cell().today ? 1.4 : 0, borderColor: colors().accent }} />
              }</Each>
            </View>
          }</Each>
        </View>
        <View style={{ ...horizontal, justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
          <Text style={{ color: colors().muted, fontSize: 12, lineHeight: 17 }}>{current('heatmap').weeks}</Text>
          <View style={{ ...horizontal, gap: 3 }}>
            <Text style={{ color: colors().muted, fontSize: 12, lineHeight: 17 }}>{current('heatmap').legend.less}</Text>
            <Each of={current('heatmap').legend.colors} key="index">{(color) =>
              <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color() }} />
            }</Each>
            <Text style={{ color: colors().muted, fontSize: 12, lineHeight: 17 }}>{current('heatmap').legend.more}</Text>
          </View>
        </View>
      </View>;
      case 'progress': return <ProgressRow row={() => current('progress')} colors={colors} />;
      case 'score': return <View style={{ ...horizontal, minHeight: 58, gap: 12, paddingVertical: 8,
        borderTopWidth: 1, borderTopColor: colors().line }}>
        <If when={current('score').rank}>{(rank) =>
          <Text accessibilityLabel={current('score').rankLabel} style={{ minWidth: 26, textAlign: 'center',
            color: rank() === 1 ? colors().accent : colors().muted, fontWeight: '700' }}>{rank()}</Text>
        }</If>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: current('score').mine ? colors().accent : colors().text, fontWeight: '700',
            numberOfLines: 2 }}>{current('score').name}</Text>
          <If when={current('score').updated}>{(label) =>
            <Text style={{ color: colors().muted, fontSize: 12 }}>{label()}</Text>
          }</If>
        </View>
        <If when={current('score').streak}>{(label) =>
          <Text style={{ color: colors().text, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{label()}</Text>
        }</If>
      </View>;
      case 'labeledAction': return <View style={{ ...horizontal, gap: 12 }}>
        <Text style={{ flex: 1, color: colors().text, numberOfLines: 2 }}>{current('labeledAction').label}</Text>
        <Action button={() => current('labeledAction').control} colors={colors} />
      </View>;
      case 'update': return <View style={{ ...horizontal, gap: 12, minHeight: 58 }}>
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: colors().muted, fontSize: 13, numberOfLines: 2 }}>
          {current('update').status}
        </Text>
        <View role="button" style={{ width: '43%', minHeight: 58, justifyContent: 'center' }}
          accessibilityState={{ disabled: current('update').control.disabled }} testID={current('update').control.id}
          onPress={current('update').control.disabled ? undefined : () => action(current('update').control.id)}>
          <Text style={{ color: colors().accent, fontSize: 13, fontWeight: '700', numberOfLines: 2, textAlign: 'right' }}>
            {current('update').control.label}
          </Text>
        </View>
      </View>;
      case 'decks': return <View style={{ gap: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors().line }}>
        <Text role="header" style={{ color: colors().text, fontWeight: '700' }}>{current('decks').title}</Text>
        <Text style={{ color: colors().muted, fontSize: 13 }}>{current('decks').detail}</Text>
        <Scroll style={{ height: 136, marginHorizontal: -8 }}>
          <Each of={current('decks').options} key={(option) => option.id}>{(option) =>
            <View role="checkbox" accessibilityState={{ checked: option().selected, disabled: option().disabled }}
              onPress={option().disabled ? undefined : () => action(option().id)} testID={option().id} activeStyle={pressStyle}
              style={{ ...horizontal, minHeight: 48, padding: 8, gap: 10, borderRadius: 9,
                backgroundColor: option().selected ? colors().subtle : colors().surface }}>
              <Icon name={option().selected ? 'square-check' : 'square'} size={18}
                color={option().selected ? colors().accent : colors().muted} />
              <Text style={{ color: colors().text }}>{option().label}</Text>
            </View>
          }</Each>
          <If when={current('decks').status}>{(status) =>
            <Text accessibilityLiveRegion="polite" style={{ color: colors().muted, paddingHorizontal: 8 }}>{status()}</Text>
          }</If>
        </Scroll>
        <Action button={() => current('decks').reload} colors={colors} />
      </View>;
      case 'widget': return <WidgetArtwork row={() => current('widget')} colors={colors} />;
    }
  })()}</>;

  function current<K extends Row['kind']>(expected: K): Extract<Row, { kind: K }> {
    const value = row();
    if (!rowIs(value, expected)) throw new Error(`Expected ${expected} row`);
    return value;
  }
}

function Hero(props: { row: () => Extract<Row, { kind: 'hero' }>; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  const height = () => Math.min(198, Math.min(windowSize().width * .47, 240) / (row().aspect ?? 1));
  return <If when={row().value !== undefined} else={
    <View style={{ height: Math.min(windowSize().height * .30, 238), borderRadius: 18,
      backgroundColor: colors().hero, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      <If when={row().icon} else={<Portrait drawable={row().portrait} style={{ width: '100%', height: '100%' }} />}>
        {(name) => <View style={{ width: 104, height: 104, borderRadius: 52, borderWidth: 1,
          borderColor: colors().line, backgroundColor: colors().surface, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={name()} color={colors().accent} size={46} />
        </View>}
      </If>
    </View>
  }>
    <View style={{ minHeight: 208, borderRadius: 22, backgroundColor: colors().hero, overflow: 'hidden', justifyContent: 'center' }}>
      <Portrait drawable={row().portrait} style={{ position: 'absolute', bottom: 0, right: 0, height: height(),
        width: height() * (row().aspect ?? 1) }} />
      <View style={{ width: '53%', paddingHorizontal: 10, paddingVertical: 20, alignItems: 'center' }}>
        <View style={{ width: '100%', maxWidth: 192, minHeight: 112, alignItems: 'center', justifyContent: 'center' }}>
          <Laurels color={colors().accent} />
          <Text adjustsFontSizeToFit style={{ ...display, color: colors().text, fontSize: 60, letterSpacing: -1,
            width: '58%', textAlign: 'center', fontVariant: ['tabular-nums'], numberOfLines: 1 }}>{row().value}</Text>
          <Text style={{ color: colors().accent, fontSize: 14, fontWeight: '700', textAlign: 'center', marginTop: -4 }}>
            {row().label}
          </Text>
        </View>
      </View>
    </View>
  </If>;
}

function WidgetArtwork(props: { row: () => Extract<Row, { kind: 'widget' }>; colors: Palette }) {
  const row = () => props.row();
  const width = () => Math.max(1, Math.min(Math.min(windowSize().width, 640) - 72,
    row().sample.width, row().maxHeight * row().sample.width / row().sample.height));
  const height = () => width() * row().sample.height / row().sample.width;
  return <View style={{ height: row().framed ? row().maxHeight : height(), alignItems: 'center', justifyContent: 'center',
    borderRadius: 12, backgroundColor: row().framed ? props.colors().background : 'transparent' }}>
    <View style={{ width: width(), height: height(), borderRadius: row().square ? 0 : 16, overflow: 'hidden' }}>
      <Widget data={row().sample} style={{ width: '100%', height: '100%', pointerEvents: 'none' }} />
    </View>
  </View>;
}

function ProgressRow(props: { row: () => Extract<Row, { kind: 'progress' }>; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  return <View style={{ ...horizontal, minHeight: row().icon ? 64 : 45, paddingHorizontal: row().icon ? 14 : 0, gap: 12 }}>
    <If when={row().icon}>{(name) => <View style={{ width: 34, height: 34, borderRadius: 10,
      backgroundColor: colors().subtle, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={name()} color={row().done ? colors().accent : colors().muted} size={19} />
    </View>}</If>
    <View style={{ flex: 1, gap: 6 }}>
      <View style={horizontal}>
        <Text style={{ color: colors().text, fontSize: 15, flex: 1, fontWeight: '600' }}>{row().label}</Text>
        <Text style={{ color: row().done ? colors().accent : colors().muted, fontSize: 13, fontWeight: '600' }}>{row().detail}</Text>
      </View>
      <If when={row().fraction !== undefined}>
        <View style={{ height: 4, marginRight: row().icon ? 46 : 0, borderRadius: 2, backgroundColor: colors().subtle }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: colors().accent, width: `${(row().fraction ?? 0) * 100}%` }} />
        </View>
      </If>
    </View>
  </View>;
}

function Transparency(props: { row: () => Extract<Row, { kind: 'slider' }>; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  const dragged = signal<number | null>(null);
  const value = () => dragged() ?? row().value;
  return <View style={{ gap: 4 }}>
    <View style={horizontal}>
      <Text style={{ color: colors().text, flex: 1, fontSize: 14, fontWeight: '600' }}>{row().label}</Text>
      <Text style={{ color: colors().accent, fontSize: 14, fontVariant: ['tabular-nums'] }}>{value()}%</Text>
    </View>
    <Slider accessibilityLabel={row().label} min={0} max={100} step={1} value={value()}
      style={{ marginTop: 4 }} trackStyle={{ height: 48, justifyContent: 'center', marginHorizontal: 5 }}
      indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: colors().line }}
      rangeStyle={{ height: 5, borderRadius: 3, backgroundColor: colors().accent }}
      thumbStyle={{ width: 20, height: 20, borderRadius: 10, backgroundColor: colors().accent }}
      onChange={({ value }) => { if (typeof value === 'number') dragged.set(value); }}
      onChangeEnd={({ value }) => { if (typeof value === 'number') action(row().id, value); dragged.set(null); }} />
  </View>;
}

function Group(props: { section: () => Section; colors: Palette }) {
  const section = () => props.section();
  const colors = () => props.colors();
  const style = () => section().style;
  const rows = () => <Each of={section().rows} key={(row) => row.id}>{(row, index) =>
    <View style={{ borderTopWidth: style() === 'quests' && index() > 0 ? 1 : 0, borderTopColor: colors().line }}>
      <ScreenRow row={row} colors={colors} />
    </View>
  }</Each>;

  const actionButton = () => section().action;
  return <>{(() => {
    switch (style()) {
      case 'layout': return <If when={actionButton()}>{(option) =>
        <View role="radio" accessibilityLabel={option().label} accessibilityState={{ checked: option().selected }}
          onPress={() => action(option().id)} testID={option().id} activeStyle={pressStyle}
          style={{ padding: 14, gap: 8, borderRadius: 16, borderWidth: 2,
            borderColor: option().selected ? colors().accent : colors().line, backgroundColor: colors().surface }}>
          <View style={{ ...horizontal, minHeight: 24 }}>
            <Text style={{ flex: 1, fontWeight: '700', fontSize: 15, color: option().selected ? colors().accent : colors().text }}>
              {option().label}
            </Text>
            <Icon name={option().selected ? 'check' : 'circle'} color={option().selected ? colors().accent : colors().muted} size={18} />
          </View>
          {rows()}
        </View>
      }</If>;
      case 'quests':
      case 'awards': return <View style={{ gap: style() === 'quests' ? 8 : 3, marginTop: style() === 'awards' ? 6 : 0 }}>
        <View style={{ ...horizontal, flexWrap: 'wrap', paddingRight: 15, gap: 10 }}>
          <Text role="header" style={{ ...display, fontSize: 23, lineHeight: 32, color: colors().text, flex: 1 }}>{section().title}</Text>
          <Text style={{ color: style() === 'quests' ? colors().accent : colors().muted, fontSize: 13, fontWeight: '700' }}>
            {section().detail}
          </Text>
        </View>
        <View style={{ backgroundColor: style() === 'quests' ? colors().surface : 'transparent',
          borderWidth: style() === 'quests' ? 1 : 0, borderColor: colors().line, borderRadius: 16, overflow: 'hidden' }}>
          {rows()}
        </View>
      </View>;
      case 'settings': return <View style={{ gap: 10, paddingTop: 14, paddingBottom: 10, borderTopWidth: 1, borderTopColor: colors().line }}>
        <View style={{ ...horizontal, gap: 10 }}>
          <If when={section().icon}>{(name) => <Icon name={name()} color={colors().accent} size={20} />}</If>
          <Text role="header" style={{ color: colors().text, fontSize: 17, lineHeight: 24, fontWeight: '700' }}>{section().title}</Text>
        </View>
        {rows()}
      </View>;
      case 'onboarding': return <View style={{ gap: 14 }}>
        <Each of={section().rows} key={(row) => row.id}>{(row, index) => <>
          <ScreenRow row={row} colors={colors} />
          <If when={index() === 0}><Text role="header" style={{ ...display, color: colors().text, fontSize: 36 }}>{section().title}</Text></If>
        </>}</Each>
      </View>;
      case 'sign-in': return <View style={{ gap: 14, paddingTop: 8 }}>{rows()}</View>;
      case undefined: return <View style={{ gap: section().card ? 12 : 14, padding: section().card ? 15 : 0,
        borderRadius: 16, borderWidth: section().card ? 1 : 0, borderColor: colors().line,
        backgroundColor: section().card ? colors().surface : 'transparent' }}>
        <If when={section().title}>{(title) => <View style={{ ...horizontal, gap: 10 }}>
          <Text role="header" style={{ flex: 1, fontSize: 18, lineHeight: 25, fontWeight: '700', color: colors().text }}>{title()}</Text>
          <If when={actionButton()}>{(button) => <Action button={button} colors={colors} />}</If>
        </View>}</If>
        <If when={section().detail}>{(detail) => <Text style={{ fontSize: 13, color: colors().muted }}>{detail()}</Text>}</If>
        {rows()}
      </View>;
    }
  })()}</>;
}

function AwardScreen(props: { award: () => Award; colors: Palette }) {
  const award = () => props.award();
  return <Scroll style={{ flex: 1, backgroundColor: '#231713' }}>
    <View style={{ minHeight: windowSize().height, alignItems: 'center', justifyContent: 'center' }}>
      <Medal award={award().id} accent={props.colors().accent} />
      <View style={{ width: '100%', maxWidth: 440, paddingHorizontal: 26, paddingBottom: 20,
        marginTop: -7, gap: 10, alignItems: 'center' }}>
        <Text role="header" style={{ ...display, fontSize: 37, color: '#FFF3CE', textAlign: 'center' }}>{award().name}</Text>
        <Text accessibilityLiveRegion="polite" style={{ color: '#E4B777', fontSize: 14, fontWeight: '700', textAlign: 'center' }}>{award().label}</Text>
        <Text style={{ color: '#E0C9B4', fontSize: 16, textAlign: 'center' }}>{award().detail}</Text>
        <If when={award().additional}>{(label) =>
          <Text style={{ color: '#E4B777', fontSize: 14, textAlign: 'center' }}>{label()}</Text>
        }</If>
        <View style={{ width: '100%', marginTop: 13 }}><Action button={() => award().dismiss} colors={props.colors} /></View>
      </View>
    </View>
  </Scroll>;
}

function UpdateDialog(props: { prompt: () => UpdatePrompt; colors: Palette }) {
  const prompt = () => props.prompt();
  return <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
    <Scroll style={{ width: '100%', maxWidth: 380, flexGrow: 0 }}>
      <View style={{ width: '100%', padding: 24, gap: 16, borderRadius: 24, backgroundColor: props.colors().surface }}>
        <Text role="header" style={{ fontSize: 22, fontWeight: '700', color: props.colors().text }}>{prompt().title}</Text>
        <Each of={prompt().rows} key={(row) => row.id}>{(row) => <ScreenRow row={row} colors={props.colors} />}</Each>
        <Action button={() => prompt().dismiss} colors={props.colors} />
      </View>
    </Scroll>
  </View>;
}

function App() {
  const model = signal<ShellModel | null>(null);
  const scroll = signal<ScrollRef | null>(null);
  let received = false;
  function update(next: ShellModel | null) {
    if (!next) return;
    if (model()?.page.id !== next.page.id) scroll()?.scrollTo({ y: 0, animated: false });
    model.set(next);
  }
  host.on<ShellModel>('model', (next) => { received = true; update(next); });
  void host.call<ShellModel | null>('connect').then((next) => { if (!received) update(next); });

  return <If when={model()}>{(data) => {
    const colors = () => data().colors;
    return <If when={data().award} else={<View style={{ flex: 1, backgroundColor: colors().background }}>
      <If when={!data().page.onboarding}>
        <View style={{ ...horizontal, width: '100%', maxWidth: 640, alignSelf: 'center', minHeight: 62,
          paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
          <If when={data().page.back}>{(back) => <View role="button" accessibilityLabel={back().label}
            testID={back().id} onPress={() => action(back().id)} activeStyle={pressStyle}
            style={{ width: 48, height: 48, marginLeft: -10, paddingLeft: 7, justifyContent: 'center' }}>
            <Icon name="arrow-left" size={22} color={colors().accent} />
          </View>}</If>
          <Text role="header" style={{ ...display, fontSize: 28, color: colors().text, flex: 1 }}>
            {data().page.title}
          </Text>
        </View>
      </If>
      <If when={data().page.toolbar}>{(toolbar) =>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 20, paddingBottom: 12 }}>
          <Segments row={toolbar} colors={colors} />
        </View>
      }</If>
      <Scroll style={{ flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' }}
        refreshing={data().page.refresh?.disabled ?? false}
        onRefresh={data().page.refresh ? () => { const refresh = data().page.refresh; if (refresh) action(refresh.id); } : undefined}
        ref={(view) => { scroll.set(view); }}>
        <View style={{ width: '100%', maxWidth: data().page.onboarding ? 500 : 640, alignSelf: 'center',
          paddingHorizontal: data().page.onboarding ? 24 : 20,
          paddingTop: data().page.onboarding ? Math.min(44, windowSize().height * .06) + 12 : 0, paddingBottom: 22, gap: 14 }}>
          <If when={data().page.onboarding}>{(onboarding) =>
            <View style={{ ...horizontal, justifyContent: 'space-between', marginBottom: 8 }}>
              <View accessible accessibilityLabel={onboarding().label} style={{ ...horizontal, gap: 5 }}>
                <Each of={[1, 2, 3]}>{(step) => <View style={{ width: step() === onboarding().step ? 24 : 8, height: 5,
                  borderRadius: 3, backgroundColor: step() === onboarding().step ? colors().accent : colors().line }} />}</Each>
              </View>
              <Action button={() => onboarding().skip} colors={colors} />
            </View>
          }</If>
          <Each of={data().page.sections} key={(section) => `${data().page.id}/${section.id}`}>
            {(section) => <Group section={section} colors={colors} />}
          </Each>
        </View>
      </Scroll>
      <If when={data().notice}>{(notice) =>
        <Text accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 16, right: 16, bottom: 82, borderRadius: 10,
          backgroundColor: colors().subtle, color: colors().text, padding: 10, fontSize: 14, textAlign: 'center' }}>{notice()}</Text>
      }</If>
      <If when={data().tabs.length > 0}>
        <View style={{ backgroundColor: colors().surface, borderTopColor: colors().line, borderTopWidth: 1 }}>
          <View role="tablist" style={{ ...horizontal, gap: 0, maxWidth: 640, width: '100%', alignSelf: 'center' }}>
            <Each of={data().tabs} key={(tab) => tab.id}>{(tab) => <Action button={tab} colors={colors} tab />}</Each>
          </View>
        </View>
      </If>
      <If when={data().updatePrompt}>{(prompt) => <UpdateDialog prompt={prompt} colors={colors} />}</If>
    </View>}>{(award) => <AwardScreen award={award} colors={colors} />}</If>;
  }}</If>;
}

mount(App);
