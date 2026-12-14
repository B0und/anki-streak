import { View, Text, nativeComponent, windowSize, type JSX } from 'nsh';
import { Icon } from './art';
import type { iconPaths } from './iconPaths';
import { colors as c, t } from './store';
export const Portrait = nativeComponent<{ drawable: string }>('streak.portrait', { props: ['drawable'] });
export const row = { flexDirection: 'row', alignItems: 'center', gap: 10 } as const;
export const display = { fontFamily: 'serif', fontWeight: '700' } as const;
export function Card(p: { children: JSX.Element; title?: string }) {
  return (
    <View
      style={{
        gap: 12,
        padding: 15,
        borderRadius: 16,
        backgroundColor: c().surface,
        borderWidth: 1,
        borderColor: c().line,
      }}
    >
      <If when={p.title}>
        <Text role="header" style={{ fontWeight: '700', fontSize: 18, color: c().text }}>
          {p.title}
        </Text>
      </If>
      {p.children}
    </View>
  );
}
export function Label(p: { value: string }) {
  return <Text style={{ fontSize: 14, lineHeight: 20, color: c().muted }}>{p.value}</Text>;
}
export function Button(p: {
  label: string;
  tap: () => void;
  primary?: boolean;
  disabled?: boolean;
  busyLabel?: string;
  minHeight?: number;
  singleLine?: boolean;
  icon?: keyof typeof iconPaths;
  trailingIcon?: keyof typeof iconPaths;
  detail?: string;
}) {
  const tint = () => (p.primary ? c().onAccent : c().accent);
  const disabled = () => !!p.disabled || !!p.busyLabel;
  const singleLine = () => !!p.singleLine || !!p.busyLabel;
  return (
    <View
      role="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: disabled(), busy: !!p.busyLabel }}
      onPress={() => {
        if (!disabled()) p.tap();
      }}
      activeStyle={{ opacity: 0.7 }}
      style={{
        ...row,
        minHeight: p.minHeight ?? 48,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: 12,
        opacity: p.disabled && !p.busyLabel ? 0.55 : 1,
        backgroundColor: p.primary ? c().accent : c().subtle,
      }}
    >
      <If when={p.icon}>{(name) => <Icon name={name()} size={20} color={tint()} />}</If>
      <Text
        adjustsFontSizeToFit={singleLine()}
        style={{ flex: 1, fontSize: 15, fontWeight: '700', color: tint(), numberOfLines: singleLine() ? 1 : undefined }}
      >
        {p.busyLabel || p.label}
      </Text>
      <If when={p.trailingIcon}>{(name) => <Icon name={name()} size={20} color={tint()} />}</If>
      <If when={p.detail}>
        <Text style={{ color: tint(), fontSize: 13 }}>{p.detail}</Text>
      </If>
    </View>
  );
}
export function Choices(p: { values: string[]; selected: string; select: (id: string) => void }) {
  return (
    <View role="radiogroup" style={{ ...row, gap: 4, padding: 4, borderRadius: 13, backgroundColor: c().subtle }}>
      <Each of={p.values} key={(v) => v}>
        {(v) => (
          <View
            role="radio"
            accessibilityLabel={v() === 'en' ? 'English' : v() === 'ru' ? 'Русский' : t(v())}
            accessibilityState={{ checked: p.selected === v() }}
            onPress={() => p.select(v())}
            style={{
              flex: 1,
              minHeight: 48,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 10,
              backgroundColor: p.selected === v() ? c().surface : 'transparent',
            }}
          >
            <Text
              style={{
                fontSize: windowSize().width < 350 ? 12 : 14,
                fontWeight: '700',
                textAlign: 'center',
                color: p.selected === v() ? c().accent : c().muted,
              }}
            >
              {v() === 'en' ? 'English' : v() === 'ru' ? 'Русский' : t(v())}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}
