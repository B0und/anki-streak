import type { Button, Row, Section } from './model';

export function screenActions() {
  const handlers = new Map<string, (value: unknown) => void>();
  return {
    button(id: string, label: string, run: () => void, options?: Omit<Button, 'id' | 'label'>): Button {
      if (!options?.disabled) handlers.set(id, run);
      return { id, label, ...options };
    },
    field<T extends string | number | boolean>(id: string, parse: (value: unknown) => T | undefined, run: (value: T) => void) {
      handlers.set(id, (wire) => {
        const value = parse(wire);
        if (value !== undefined) run(value);
      });
      return id;
    },
    dispatch(event: { id: string; value?: unknown }) { handlers.get(event.id)?.(event.value); },
  };
}

export type Actions = ReturnType<typeof screenActions>;
export function buttonRow(button: Button): Row { return { id: button.id, kind: 'button', button }; }
export function text(id: string, value: string, tone: 'muted' | 'accent' = 'muted'): Extract<Row, { kind: 'text' }> {
  return { id, kind: 'text', text: value, tone };
}
export function section(id: string, rows: Row[], title?: string, detail?: string): Section {
  return { id, title, detail, card: !!title, rows };
}
export function stringValue(value: unknown) { return typeof value === 'string' ? value : undefined; }
export function booleanValue(value: unknown) { return typeof value === 'boolean' ? value : undefined; }
export function percentValue(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? value : undefined;
}
