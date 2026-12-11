import {
  computed, host, mount, nativeComponent, Scroll, signal, Text, View,
  type ScrollRef, type ViewStyle,
} from 'nsh';
import { Input, Slider, Switch } from 'nsh/base';

import type { Button, Colors, Row, Section, ShellModel, WidgetSample } from '../src/nsh/model';

const Portrait = nativeComponent<{ drawable: string }>('streak.portrait', { props: ['drawable'] });
const Widget = nativeComponent<{ data: WidgetSample }>('streak.widget', { props: ['data'] });

function action(id: string, value?: string | number | boolean) {
  host.post('action', { id, value });
}

type Palette = () => Colors;
const pressStyle = { opacity: 0.78 };
function rowIs<K extends Row['kind']>(row: Row, kind: K): row is Extract<Row, { kind: K }> {
  return row.kind === kind;
}

function Action(props: { button: () => Button; colors: Palette; tab?: boolean }) {
  const button = () => props.button();
  const colors = () => props.colors();
  const tab = props.tab ?? false;
  const active = () => Boolean(button().selected);
  const primary = () => Boolean(button().primary);
  const fill = () => primary() ? colors().accent : active() ? colors().hero : colors().surface;
  return <View
    role={tab ? 'tab' : button().selected === undefined ? 'button' : 'radio'}
    accessibilityLabel={button().detail ? `${button().label}. ${button().detail}` : button().label}
    accessibilityState={{ disabled: Boolean(button().disabled), selected: active(),
      checked: !tab && button().selected !== undefined ? active() : undefined }}
    onPress={button().disabled ? undefined : () => action(button().id)}
    activeStyle={pressStyle}
    testID={button().id}
    style={{
      minHeight: 48, paddingVertical: tab ? 6 : 9, paddingHorizontal: tab ? 3 : 12,
      borderRadius: tab ? 8 : 12, borderWidth: tab || primary() ? 0 : 1,
      borderColor: active() ? colors().accent : colors().line, backgroundColor: fill(),
      alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 10,
      opacity: button().disabled ? 0.63 : 1, flexGrow: tab ? 1 : 0, flexBasis: tab ? 0 : 'auto',
    }}>
    <If when={button().portrait}>{(drawable) =>
      <Portrait drawable={drawable()} style={{ width: 48, height: 48 }} />
    }</If>
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={{ color: primary() ? colors().onAccent : tab && !active() ? colors().muted : colors().text,
        fontSize: tab ? 11 : 15, fontWeight: '700', textAlign: tab ? 'center' : 'left' }}>
        {button().label}
      </Text>
      <If when={button().detail}>{(detail) => <Text style={{ color: colors().muted, fontSize: 13 }}>{detail()}</Text>}</If>
    </View>
  </View>;
}

const horizontal: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 8 };

function ScreenRow(props: { row: () => Row; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  const kind = computed(() => row().kind);
  return <>{(() => {
    switch (kind()) {
      case 'button': return <Action colors={colors} button={() => current('button').button} />;
      case 'choices': return <View style={{ ...horizontal, flexWrap: 'wrap' }}>
        <Each of={current('choices').options} key={(option) => option.id}>{(option) =>
          <View style={{ flexGrow: 1 }}><Action colors={colors} button={option} /></View>
        }</Each>
      </View>;
      case 'text': return <Text style={{ color: colors()[current('text').tone ?? 'text'], fontSize: 14, lineHeight: 20 }}>
        {current('text').text}
      </Text>;
      case 'switch': return <Switch
        checked={current('switch').checked}
        accessibilityLabel={current('switch').label}
        onChange={({ checked }) => action(row().id, checked)}
        style={{ ...horizontal, minHeight: 48 }}
        trackStyle={{ width: 42, height: 24, borderRadius: 12, backgroundColor: current('switch').checked ? colors().accent : colors().line }}
        thumbStyle={{ width: 18, height: 18, left: 3, top: 3, borderRadius: 9, backgroundColor: current('switch').checked ? colors().onAccent : colors().text }}
        thumbClass="absolute checked:translate-x-[18px]">
        <Text style={{ color: colors().text, fontSize: 15 }}>{current('switch').label}</Text>
      </Switch>;
      case 'input': return <View style={{ gap: 5 }}>
        <Text style={{ color: colors().text, fontSize: 14, fontWeight: '600' }}>{current('input').label}</Text>
        <Input accessibilityLabel={current('input').label} testID={row().id}
          value={current('input').value} readonly={current('input').disabled}
          keyboardType={current('input').numeric ? 'number-pad' : 'default'}
          maxLength={current('input').maxLength} autoCapitalize="none" autoCorrect={false}
          selectTextOnFocus={current('input').numeric}
          onChange={({ value }) => action(row().id, value)}
          onBlur={() => { const blur = current('input').blur; if (blur) action(blur); }}
          style={{ minHeight: 48, padding: 10, fontSize: 16, color: colors().text,
            backgroundColor: colors().background, borderColor: colors().line, borderWidth: 1, borderRadius: 10 }} />
      </View>;
      case 'slider': return <Transparency row={() => current('slider')} colors={colors} />;
      case 'hero': return <View style={{ ...horizontal, height: 200, borderRadius: 16,
        backgroundColor: colors().hero, overflow: 'hidden', justifyContent: 'center' }}>
        <If when={current('hero').value !== undefined}>
          <View style={{ flex: 1, paddingLeft: 12, alignItems: 'center', gap: 4 }}>
            <Text style={{ color: colors().text, fontSize: 52, fontWeight: '800', textAlign: 'center' }}>
              {current('hero').value}
            </Text>
            <Text style={{ color: colors().accent, fontSize: 14, fontWeight: '700', textAlign: 'center' }}>
              {current('hero').label}
            </Text>
          </View>
        </If>
        <Portrait drawable={current('hero').portrait}
          style={{ width: current('hero').value === undefined ? '90%' : '52%', height: '100%' }} />
      </View>;
      case 'metrics': return <View style={{ ...horizontal, alignItems: 'stretch' }}>
        <Each of={current('metrics').stats} key="index">{(stat) =>
          <View style={{ backgroundColor: colors().surface, borderRadius: 12, padding: 12, flex: 1, gap: 4 }}>
            <Text style={{ color: colors().text, fontSize: 14, fontWeight: '600' }}>{stat().label}</Text>
            <Text style={{ color: colors().text, fontSize: 28, fontWeight: '800' }}>{stat().value}</Text>
            <Text style={{ color: colors().muted, fontSize: 12 }}>{stat().detail}</Text>
          </View>
        }</Each>
      </View>;
      case 'heatmap': return <View style={{ gap: 3 }}>
        <Each of={current('heatmap').rows} key="index">{(day) =>
          <View style={{ ...horizontal, gap: 3 }}>
            <Text style={{ color: colors().muted, fontSize: 10, width: 30 }}>{day().label}</Text>
            <Each of={day().cells} key="index">{(cell) =>
              <View style={{ flex: 1, height: 12, borderRadius: 2, backgroundColor: cell().color,
                borderWidth: cell().today ? 1 : 0, borderColor: colors().accent }} />
            }</Each>
          </View>
        }</Each>
        <Text style={{ color: colors().muted, fontSize: 12, marginTop: 4 }}>{current('heatmap').weeks}</Text>
      </View>;
      case 'progress': return <View style={{ minHeight: 45, justifyContent: 'center', gap: 6 }}>
        <View style={horizontal}>
          <Text style={{ color: colors().text, fontSize: 15, flex: 1, fontWeight: '600' }}>
            {current('progress').label}
          </Text>
          <Text style={{ color: colors().muted, fontSize: 13 }}>{current('progress').detail}</Text>
        </View>
        <If when={current('progress').fraction !== undefined}>
          <View style={{ height: 5, borderRadius: 3, backgroundColor: colors().subtle }}>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: colors().accent,
              width: `${(current('progress').fraction ?? 0) * 100}%` }} />
          </View>
        </If>
      </View>;
      case 'widget': return <Widget data={current('widget').sample} style={{ width: '100%', height: current('widget').maxHeight,
        backgroundColor: colors().background, borderRadius: 12, overflow: 'hidden' }} />;
    }
  })()}</>;

  function current<K extends Row['kind']>(expected: K): Extract<Row, { kind: K }> {
    const value = row();
    if (!rowIs(value, expected)) throw new Error(`Expected ${expected} row`);
    return value;
  }
}

function Transparency(props: { row: () => Extract<Row, { kind: 'slider' }>; colors: Palette }) {
  const row = () => props.row();
  const colors = () => props.colors();
  const dragged = signal<number | null>(null);
  const value = () => dragged() ?? row().value;
  return <View style={{ gap: 4 }}>
    <Text style={{ color: colors().text, fontSize: 14, fontWeight: '600' }}>{row().label} · {value()}%</Text>
    <Slider accessibilityLabel={row().label} min={0} max={100} step={1} value={value()}
      trackStyle={{ height: 48, justifyContent: 'center', marginHorizontal: 11 }}
      indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: colors().line }}
      rangeStyle={{ height: 5, borderRadius: 3, backgroundColor: colors().accent }}
      thumbStyle={{ width: 22, height: 22, borderRadius: 11, backgroundColor: colors().accent }}
      onChange={({ value }) => { if (typeof value === 'number') dragged.set(value); }}
      onChangeEnd={({ value }) => { if (typeof value === 'number') action(row().id, value); dragged.set(null); }} />
  </View>;
}

function Group(props: { section: () => Section; colors: Palette }) {
  const section = () => props.section();
  const colors = () => props.colors();
  return <View style={{ gap: 9, padding: section().card ? 12 : 0, borderRadius: 14,
    backgroundColor: section().card ? colors().surface : colors().background }}>
    <If when={section().title}>{(title) => <Text role="header" style={{ fontSize: 18, fontWeight: '700',
      color: colors().text }}>{title()}</Text>}</If>
    <If when={section().detail}>{(detail) => <Text style={{ fontSize: 13, color: colors().muted }}>{detail()}</Text>}</If>
    <Each of={section().rows} key={(row) => row.id}>{(row) => <ScreenRow row={row} colors={colors} />}</Each>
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
    return <View style={{ flex: 1, backgroundColor: colors().background }}>
      <View style={{ ...horizontal, minHeight: 56, paddingHorizontal: 16 }}>
        <If when={data().page.back}>{(back) => <Action button={back} colors={colors} />}</If>
        <Text role="header" style={{ fontSize: 23, fontWeight: '800', color: colors().text, flex: 1 }}>
          {data().page.title}
        </Text>
      </View>
      <Scroll style={{ flex: 1 }} ref={(view) => { scroll.set(view); }}>
        <View style={{ width: '100%', maxWidth: 620, alignSelf: 'center', paddingHorizontal: 16,
          paddingTop: 8, paddingBottom: 20, gap: 17 }}>
          <Each of={data().page.sections} key={(section) => `${data().page.id}/${section.id}`}>
            {(section) => <Group section={section} colors={colors} />}
          </Each>
        </View>
      </Scroll>
      <If when={data().notice}>{(notice) =>
        <Text accessibilityLiveRegion="polite" style={{ backgroundColor: colors().hero, color: colors().text,
          padding: 10, fontSize: 14, textAlign: 'center' }}>{notice()}</Text>
      }</If>
      <If when={data().tabs.length > 0}>
        <View role="tablist" style={{ ...horizontal, gap: 3, paddingHorizontal: 6, paddingVertical: 5,
          backgroundColor: colors().surface, borderTopColor: colors().line, borderTopWidth: 1 }}>
          <Each of={data().tabs} key={(tab) => tab.id}>{(tab) => <Action button={tab} colors={colors} tab />}</Each>
        </View>
      </If>
    </View>;
  }}</If>;
}

mount(App);
