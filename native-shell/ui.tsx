import {
  View, Text, nativeComponent, windowSize, token, safeAreaInsets, host,
  type JSX, type StyleProp, type ViewRef, type ViewStyle,
} from 'nsh';
import {
  Button as BaseButton, Checkbox, Dialog, Input as BaseInput, Radio, RadioGroup, Sheet,
  Slider as BaseSlider, Switch, Tab, Tabs,
  type InputProps,
} from 'nsh/base';
import { Icon } from './art';
import type { iconPaths } from './iconPaths';

export const desktop = host.params.desktop === true;
export const railWidth = 68;
export const contentWidth = () => Math.min(Math.max(320, windowSize().width - (desktop ? railWidth : 0)), desktop ? 1000 : 640);
export const Portrait = nativeComponent<{ drawable: string }>('streak.portrait', { props: ['drawable'] });
export const row = { flexDirection: 'row', alignItems: 'center', gap: 10 } as const;
export const display = { fontFamily: 'serif', fontWeight: '700' } as const;

export type BadgeTone = 'primary' | 'accent' | 'muted' | 'purple' | 'blue' | 'rose' | 'amber' | 'teal';

function badgeToneClass(tone: BadgeTone) {
  switch (tone) {
    case 'primary': return 'bg-primary text-primary-foreground';
    case 'accent': return 'bg-muted text-primary';
    case 'muted': return 'bg-muted text-muted-foreground';
    case 'purple': return 'bg-category-purple/10 text-category-purple';
    case 'blue': return 'bg-category-blue/10 text-category-blue';
    case 'rose': return 'bg-category-rose/10 text-category-rose';
    case 'amber': return 'bg-category-amber/10 text-category-amber';
    case 'teal': return 'bg-category-teal/10 text-category-teal';
  }
}

function badgeToneColor(tone: BadgeTone) {
  switch (tone) {
    case 'primary': return token('primary-foreground');
    case 'accent': return token('primary');
    case 'muted': return token('muted-foreground');
    case 'purple': return token('category-purple');
    case 'blue': return token('category-blue');
    case 'rose': return token('category-rose');
    case 'amber': return token('category-amber');
    case 'teal': return token('category-teal');
  }
}

export function IconBadge(p: {
  icon: keyof typeof iconPaths;
  tone?: BadgeTone;
  shape?: 'circle' | 'rounded';
  size?: 'sm' | 'md' | 'lg';
  iconSize?: number;
}) {
  const tone = () => p.tone ?? 'accent';
  const box = () => p.size === 'sm' ? 'size-9' : p.size === 'md' ? 'size-10' : 'size-11';
  const shape = () => p.shape === 'rounded' ? 'rounded-(--radius)' : 'rounded-full';
  const iconSize = () => p.iconSize ?? (p.size === 'sm' ? 19 : p.size === 'md' ? 20 : 22);
  return (
    <View class={`items-center justify-center ${box()} ${shape()} ${badgeToneClass(tone())}`}>
      <Icon name={p.icon} size={iconSize()} color={badgeToneColor(tone())} />
    </View>
  );
}

export function Card(p: { children: JSX.Element; title?: string }) {
  return (
    <View class="gap-3 rounded-(--radius-card) border border-border bg-card p-4">
      <If when={p.title}>
        <Text role="header" class="text-lg font-bold text-card-foreground">
          {p.title}
        </Text>
      </If>
      {p.children}
    </View>
  );
}

export function Label(p: { value: string }) {
  return <Text class="text-sm leading-5 text-muted-foreground">{p.value}</Text>;
}

type ButtonVariant = 'default' | 'primary' | 'ghost' | 'destructive';

export function Button(p: {
  label: string;
  tap: () => void;
  primary?: boolean;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  busyLabel?: string;
  size?: 'default' | 'large';
  singleLine?: boolean;
  icon?: keyof typeof iconPaths;
  trailingIcon?: keyof typeof iconPaths;
  detail?: string;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const variant = () => p.variant ?? (p.primary ? 'primary' : 'default');
  const disabled = () => !!p.disabled || !!p.busy || !!p.busyLabel;
  const singleLine = () => !!p.singleLine || !!p.busyLabel;
  const height = () => desktop ? 'min-h-9' : (p.size === 'large' ? 'min-h-14' : 'min-h-12');
  const tint = () => {
    switch (variant()) {
      case 'primary': return token('primary-foreground');
      case 'destructive': return token('destructive-foreground');
      case 'ghost': return token('primary');
      case 'default': return token('primary');
    }
  };
  const surface = () => {
    switch (variant()) {
      case 'primary': return 'bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80';
      case 'destructive': return 'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/80';
      case 'ghost': return 'px-2.5 bg-transparent text-primary hover:bg-muted active:bg-muted/80';
      case 'default': return 'bg-muted text-primary hover:bg-muted/80 active:bg-muted/60';
    }
  };
  return (
    <BaseButton
      disabled={disabled()}
      busy={!!p.busyLabel || !!p.busy}
      onPress={() => {
        if (!disabled()) p.tap();
      }}
      accessibilityLabel={p.accessibilityLabel ?? p.label}
      testID={p.testID}
      class={`${height()} flex-row items-center gap-2.5 rounded-(--radius) px-3.5 py-2 transition duration-150 ease-out active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:scale-100 ${p.busyLabel || p.busy ? 'opacity-80' : 'disabled:opacity-50'} ${surface()}`}
    >
      <If when={p.icon}>{(name) => <Icon name={name()} size={20} color={tint()} />}</If>
      <Text
        adjustsFontSizeToFit={singleLine()}
        class="flex-1 text-base font-bold"
        style={{ numberOfLines: singleLine() ? 1 : undefined }}
      >
        {p.busyLabel || p.label}
      </Text>
      <If when={p.trailingIcon}>{(name) => <Icon name={name()} size={20} color={tint()} />}</If>
      <If when={p.detail}>
        <Text class="text-sm">{p.detail}</Text>
      </If>
    </BaseButton>
  );
}

export function IconButton(p: {
  label: string;
  icon: keyof typeof iconPaths;
  tap: () => void;
  disabled?: boolean;
  variant?: 'default' | 'ghost' | 'primary';
  selected?: boolean;
  testID?: string;
}) {
  const tint = () => p.variant === 'primary' ? token('primary-foreground') : token('primary');
  const surface = () => {
    switch (p.variant ?? 'default') {
      case 'primary': return 'bg-primary hover:bg-primary/90 active:bg-primary/80';
      case 'ghost': return 'bg-transparent hover:bg-muted active:bg-muted/80';
      case 'default': return 'bg-muted hover:bg-muted/80 active:bg-muted/60';
    }
  };
  return (
    <BaseButton
      disabled={p.disabled}
      selected={p.selected}
      onPress={() => p.tap()}
      accessibilityLabel={p.label}
      testID={p.testID}
      class={`${desktop ? 'size-10' : 'size-12'} shrink-0 items-center justify-center rounded-(--radius) transition duration-150 ease-out active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:scale-100 disabled:opacity-50 ${surface()}`}
    >
      <Icon name={p.icon} size={22} color={tint()} />
    </BaseButton>
  );
}

type PressableVariant = 'plain' | 'row' | 'card' | 'quiet';

export function Pressable(p: {
  children?: JSX.Element;
  onPress: () => void;
  variant?: PressableVariant;
  accessibilityLabel?: string;
  selected?: boolean;
  disabled?: boolean;
  hitSlop?: number;
  insetFocus?: boolean;
  class?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const variant = () => p.variant ?? 'plain';
  const surface = () => {
    switch (variant()) {
      case 'row':
        return 'min-h-12 flex-row items-center gap-3 rounded-(--radius-card) bg-muted px-4 py-2.5 text-foreground hover:bg-muted/80 active:bg-muted/70';
      case 'card':
        return 'min-h-16 flex-row items-center gap-3 rounded-(--radius-card) border border-border bg-card p-4 text-foreground hover:bg-muted/40 active:bg-muted/60';
      case 'quiet':
        return 'min-h-12 flex-row items-center gap-2 rounded-(--radius) px-2 text-primary hover:bg-muted/60 active:bg-muted/80';
      case 'plain':
        return 'hover:bg-muted/40 active:bg-muted/60';
    }
  };
  const focus = () =>
    p.insetFocus
      ? 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring'
      : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
  return (
    <BaseButton
      onPress={() => p.onPress()}
      accessibilityLabel={p.accessibilityLabel}
      selected={p.selected}
      disabled={p.disabled}
      hitSlop={p.hitSlop}
      testID={p.testID}
      class={`transition duration-150 ease-out motion-reduce:transition-none ${focus()} disabled:opacity-50 ${surface()} ${p.class ?? ''}`}
      style={p.style}
    >
      {p.children}
    </BaseButton>
  );
}

export function NavigationRow(p: {
  label: string;
  summary?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  icon?: keyof typeof iconPaths;
  tone?: BadgeTone;
  leading?: JSX.Element;
  chevron?: boolean;
  divided?: boolean;
  stack?: boolean;
}) {
  const stacked = () => !!p.stack;
  const showChevron = () => p.chevron !== false;
  return (
    <BaseButton
      onPress={() => p.onPress()}
      accessibilityLabel={p.accessibilityLabel ?? p.label}
      class="min-h-12 flex-row items-center gap-3 rounded-none bg-transparent px-3.5 text-foreground transition-colors duration-150 ease-out hover:bg-muted/50 active:bg-muted/70 motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      <If when={p.leading}>{(leading) => leading()}</If>
      <If when={p.icon}>{(icon) => <IconBadge icon={icon()} tone={p.tone} shape="rounded" size="sm" />}</If>
      <View
        class={`${desktop ? 'min-h-11' : 'min-h-15'} flex-1 flex-row items-center gap-3 py-2 ${p.divided ? 'border-t border-border' : ''}`}
      >
        <View class={stacked() ? 'flex-1 flex-col items-start gap-1' : 'flex-1 flex-row items-center gap-1'}>
          <Text class="text-base font-semibold text-foreground">{p.label}</Text>
          <If when={p.summary}>
            <Text
              class="shrink text-sm text-muted-foreground"
              style={stacked() ? undefined : { marginLeft: 'auto', textAlign: 'right' }}
            >
              {p.summary}
            </Text>
          </If>
        </View>
        <If when={showChevron()}>
          <Icon name="chevron-right" size={16} color={token('muted-foreground')} />
        </If>
      </View>
    </BaseButton>
  );
}

export function TabBar(p: {
  children: JSX.Element;
  accessibilityLabel: string;
  class?: string;
}) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={p.accessibilityLabel}
      class={`flex-row gap-0 ${p.class ?? ''}`}
    >
      {p.children}
    </Tabs>
  );
}

export function TabItem(p: {
  label: string;
  selected: boolean;
  onPress: () => void;
  children: JSX.Element;
  class?: string;
  ref?: (node: ViewRef) => void;
}) {
  return (
    <Tab
      ref={p.ref}
      selected={p.selected}
      onPress={p.onPress}
      accessibilityLabel={p.label}
      class={`group relative min-h-14 flex-1 flex-col items-center justify-center gap-1 transition-colors duration-150 ease-out hover:bg-muted/40 active:bg-muted/60 motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${p.class ?? ''}`}
    >
      {p.children}
    </Tab>
  );
}

type ChoiceVariant = 'segmented' | 'filled' | 'tiles';

export function Choices(p: {
  values: string[];
  selected: string;
  select: (id: string) => void;
  accessibilityLabel: string;
  label?: (value: string) => string;
  accessibleLabel?: (value: string) => string;
  variant?: ChoiceVariant;
  disabled?: boolean;
  class?: string;
}) {
  const variant = () => p.variant ?? 'segmented';
  const displayLabel = (value: string) => p.label ? p.label(value) : value;
  const accessible = (value: string) => p.accessibleLabel ? p.accessibleLabel(value) : displayLabel(value);
  const group = () => {
    switch (variant()) {
      case 'filled': return 'flex-row gap-1.5';
      case 'tiles': return 'flex-row gap-2.5';
      case 'segmented': return 'flex-row gap-1 rounded-(--radius) bg-muted p-1';
    }
  };
  const item = () => {
    switch (variant()) {
      case 'filled':
        return 'min-h-12 flex-1 flex-row items-center justify-center rounded-(--radius) bg-muted px-2 py-2 text-primary checked:bg-primary checked:text-primary-foreground hover:bg-muted/80 disabled:opacity-50';
      case 'tiles':
        return 'min-h-12 flex-1 flex-row items-center justify-center rounded-(--radius-small) bg-muted px-2 py-2 text-foreground checked:bg-hero hover:bg-muted/80 disabled:opacity-50';
      case 'segmented':
        return 'min-h-12 flex-1 flex-row items-center justify-center rounded-(--radius-small) px-2 py-2 text-muted-foreground checked:bg-card checked:text-primary hover:bg-card/50 disabled:opacity-50';
    }
  };
  return (
    <RadioGroup
      axis="horizontal"
      accessibilityLabel={p.accessibilityLabel}
      class={`${group()} ${p.class ?? ''}`}
    >
      <Each of={p.values} key={(value) => value}>
        {(value) => (
          <Radio
            checked={p.selected === value()}
            disabled={p.disabled}
            onChange={() => p.select(value())}
            accessibilityLabel={accessible(value())}
            class={`group ${item()} transition-colors duration-150 ease-out motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
          >
            <Text
              class="text-sm text-center font-bold"
              style={variant() === 'segmented' ? { fontSize: windowSize().width < 350 ? 12 : 14 } : undefined}
            >
              {displayLabel(value())}
            </Text>
          </Radio>
        )}
      </Each>
    </RadioGroup>
  );
}

export function RadioList(p: {
  children: JSX.Element;
  variant?: 'rows' | 'cards' | 'grouped';
  accessibilityLabel: string;
  axis?: 'horizontal' | 'vertical';
  class?: string;
}) {
  const variant = () => p.variant ?? 'rows';
  const surface = () => {
    switch (variant()) {
      case 'grouped': return 'flex-col overflow-hidden rounded-(--radius-panel) bg-card';
      case 'cards': return 'flex-col gap-3.5';
      case 'rows': return 'flex-col';
    }
  };
  return (
    <RadioGroup
      axis={p.axis ?? 'vertical'}
      accessibilityLabel={p.accessibilityLabel}
      class={`${surface()} ${p.class ?? ''}`}
    >
      {p.children}
    </RadioGroup>
  );
}

export function RadioRow(p: {
  label: string;
  checked: boolean;
  onSelect: () => void;
  accessibilityLabel?: string;
  variant?: 'standalone' | 'grouped';
}) {
  const grouped = () => p.variant === 'grouped';
  return (
    <Radio
      checked={p.checked}
      onChange={() => p.onSelect()}
      accessibilityLabel={p.accessibilityLabel ?? p.label}
      class={`group min-h-14 flex-row items-center gap-3 bg-card px-3.5 py-2.5 transition-colors duration-150 ease-out active:bg-muted/70 motion-reduce:transition-none checked:bg-muted ${p.checked ? '' : 'hover:bg-muted/50'} focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${grouped() ? '' : 'rounded-(--radius)'}`}
    >
      <Text class="flex-1 text-base text-foreground group-checked:text-primary">{p.label}</Text>
      <Icon
        name={p.checked ? 'circle-check' : 'circle'}
        size={19}
        color={p.checked ? token('primary') : token('muted-foreground')}
      />
    </Radio>
  );
}

export function RadioCard(p: {
  checked: boolean;
  onSelect: () => void;
  accessibilityLabel?: string;
  variant?: 'tile' | 'media';
  children: JSX.Element;
}) {
  const media = () => p.variant === 'media';
  return (
    <Radio
      checked={p.checked}
      onChange={() => p.onSelect()}
      accessibilityLabel={p.accessibilityLabel}
      class={`group border-2 border-border bg-card transition-colors duration-150 ease-out hover:bg-muted/40 active:bg-muted/60 motion-reduce:transition-none checked:border-primary focus-visible:outline-2 focus-visible:outline-ring ${media() ? 'flex-row items-center gap-2.5 overflow-hidden rounded-(--radius-card) focus-visible:-outline-offset-2' : 'flex-col gap-2 rounded-(--radius-card) p-3.5 focus-visible:outline-offset-2'}`}
    >
      {p.children}
    </Radio>
  );
}

export function CheckRow(p: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Checkbox
      checked={p.checked}
      onChange={({ checked }) => p.onChange(checked)}
      accessibilityLabel={p.label}
      class="group min-h-14 flex-row-reverse items-center justify-between gap-3 bg-card px-3.5 py-2.5 text-foreground transition-colors duration-150 ease-out hover:bg-muted/50 active:bg-muted/70 motion-reduce:transition-none checked:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      indicatorClass="size-5 items-center justify-center"
      indicator={
        <Icon
          name={p.checked ? 'square-check' : 'square'}
          size={20}
          color={token('primary')}
        />
      }
    >
      <Text class="flex-1 text-base">{p.label}</Text>
    </Checkbox>
  );
}

export function SwitchRow(p: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  accessibilityLabel?: string;
}) {
  return (
    <Switch
      checked={p.checked}
      onChange={({ checked }) => p.onChange(checked)}
      accessibilityLabel={p.accessibilityLabel ?? p.label}
      class="min-h-12 flex-row-reverse items-center justify-between gap-3 rounded-(--radius) transition-colors duration-150 ease-out hover:bg-muted/50 active:bg-muted/70 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      trackClass="h-6 w-11 shrink-0 rounded-full bg-border p-0.5 transition-colors duration-150 checked:bg-primary motion-reduce:transition-none"
      thumbClass="size-5 rounded-full bg-card shadow-sm transition-transform duration-150 checked:translate-x-5 motion-reduce:transition-none"
    >
      <Text class="flex-1 text-sm text-foreground">{p.label}</Text>
    </Switch>
  );
}

export function Input(p: {
  value: string;
  onChange: (value: string) => void;
  accessibilityLabel: string;
  placeholder?: string;
  keyboardType?: InputProps['keyboardType'];
  maxLength?: number;
  selectTextOnFocus?: boolean;
  onBlur?: () => void;
  variant?: 'field' | 'metric';
  center?: boolean;
  class?: string;
  testID?: string;
}) {
  const metric = () => p.variant === 'metric';
  return (
    <BaseInput
      accessibilityLabel={p.accessibilityLabel}
      value={p.value}
      onChange={({ value }) => p.onChange(value)}
      placeholder={p.placeholder}
      keyboardType={p.keyboardType}
      maxLength={p.maxLength}
      selectTextOnFocus={p.selectTextOnFocus}
      onBlur={p.onBlur}
      testID={p.testID}
      class={`w-full rounded-(--radius) border border-input bg-muted text-foreground placeholder:text-muted-foreground transition-colors duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none ${
        metric() ? 'min-h-13 px-3.5 py-2 text-center text-2xl font-bold' : 'min-h-12 px-3.5 py-2.5 text-base'
      } ${metric() || p.center ? 'text-center' : ''} ${p.class ?? ''}`}
    />
  );
}

export function Slider(p: {
  accessibilityLabel: string;
  min?: number;
  max?: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  onChangeEnd: (value: number) => void;
}) {
  return (
    <BaseSlider
      accessibilityLabel={p.accessibilityLabel}
      min={p.min ?? 0}
      max={p.max ?? 100}
      step={p.step ?? 1}
      value={p.value}
      trackClass="h-12 justify-center"
      indicatorClass="h-1.5 rounded-full bg-muted"
      rangeClass="rounded-full bg-primary"
      thumbClass="size-5 rounded-full bg-primary shadow-sm transition-transform duration-150 hover:scale-105 active:scale-110 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      onChange={({ value }) => {
        if (typeof value === 'number') p.onChange(value);
      }}
      onChangeEnd={({ value }) => {
        if (typeof value === 'number') p.onChangeEnd(value);
      }}
    />
  );
}

export function StatusCard(p: {
  icon: keyof typeof iconPaths;
  tone?: 'primary' | 'accent' | 'muted';
  title: string;
  detail: string;
  active?: boolean;
  children?: JSX.Element;
}) {
  return (
    <View
      class="flex-row items-center gap-3 rounded-(--radius-card) border bg-card p-4"
      classList={{ 'border-primary': !!p.active, 'border-border': !p.active }}
    >
      <IconBadge icon={p.icon} tone={p.tone ?? 'accent'} size="lg" />
      <View class="flex-1 gap-1">
        <Text role="header" class="text-lg font-bold text-card-foreground">{p.title}</Text>
        <Label value={p.detail} />
        {p.children}
      </View>
    </View>
  );
}

export function BottomSheet(p: {
  open: boolean;
  title: string;
  children: JSX.Element;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Sheet
      open={p.open}
      closeOnSwipe
      accessibilityLabel={p.title}
      onOpenChange={({ open }) => p.onOpenChange(open)}
      backdropClass="bg-scrim"
      popupClass="gap-3.5 rounded-t-(--radius-sheet) bg-card p-5"
      popupStyle={{ paddingBottom: safeAreaInsets()().bottom + 16 }}
    >
      <Text role="header" class="text-2xl font-bold text-card-foreground">{p.title}</Text>
      {p.children}
    </Sheet>
  );
}

export function ModalDialog(p: {
  title: string;
  description?: string;
  children: JSX.Element;
  onDismiss: () => void;
}) {
  return (
    <Dialog
      open
      role="alertdialog"
      accessibilityLabel={p.title}
      accessibilityDescription={p.description}
      onOpenChange={({ open }) => {
        if (!open) p.onDismiss();
      }}
      backdropClass="bg-scrim"
      class="flex-1 items-center justify-center p-6"
      style={{ pointerEvents: 'box-none' }}
    >
      <View class="w-full max-w-md gap-3.5 rounded-(--radius-sheet) bg-card p-5">
        <Text role="header" class="text-2xl font-bold text-card-foreground">{p.title}</Text>
        <If when={p.description}>
          <Label value={p.description ?? ''} />
        </If>
        {p.children}
      </View>
    </Dialog>
  );
}
