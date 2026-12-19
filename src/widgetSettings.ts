import { Effect, Schema } from 'effect';
import { themeOrder } from './themes';

const theme = Schema.Literals(themeOrder);
const transparency = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));
const patch = Schema.Struct({
  theme: Schema.optionalKey(theme),
  transparency: Schema.optionalKey(transparency),
}).check(Schema.makeFilter((value) => value.theme !== undefined || value.transparency !== undefined));
const saved = Schema.Struct({ theme, transparency });

export const saveWidgetSettings = Effect.fnUntraced(function*(
  input: unknown,
  write: (settings: typeof patch.Type) => Promise<typeof saved.Type>,
) {
  const validated = yield* Schema.decodeUnknownEffect(patch, { onExcessProperty: 'error' })(input);
  const result = yield* Effect.tryPromise(() => write(validated));
  return yield* Schema.decodeUnknownEffect(saved)(result);
});

export function updateWidgetSettings(input: unknown, write: (settings: typeof patch.Type) => Promise<typeof saved.Type>) {
  return Effect.runPromise(saveWidgetSettings(input, write));
}
