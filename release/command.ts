// @effect-diagnostics unstableApiUsage:off -- Pinned Effect process API for scoped release commands.
import { fileURLToPath } from 'node:url';
import { Effect, Schedule, Schema, Stream } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';

const cwd = fileURLToPath(new URL('../', import.meta.url));

export class ReleaseError extends Schema.TaggedError<ReleaseError>()('ReleaseError', {
  message: Schema.String,
}) {}

class CommandFailed extends Schema.TaggedError<CommandFailed>()('CommandFailed', {
  executable: Schema.String,
  status: Schema.Number,
}) {
  override get message() {
    return `${this.executable} exited with status ${this.status}`;
  }
}

export const run = Effect.fn('Release.run')(function*(command: string[], env: NodeJS.ProcessEnv = process.env) {
  const [executable, ...args] = command;
  if (!executable) return yield* new CommandFailed({ executable: 'Empty command', status: -1 });
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const status = yield* spawner.exitCode(ChildProcess.make(executable, args, {
    cwd, env, stdout: 'inherit', stderr: 'inherit',
  }));
  if (status !== 0) return yield* new CommandFailed({ executable, status });
});

export const download = (url: string, file: string, timeoutSeconds = 60) =>
  run(['curl', '--fail', '--location', '--connect-timeout', '15', '--max-time', String(timeoutSeconds),
    '--silent', '--show-error', url, '-o', file]).pipe(
    Effect.retry({ times: 3, schedule: Schedule.exponential('1 second'), while: (error) =>
      error._tag === 'CommandFailed' && [6, 7, 18, 22, 28, 52, 56].includes(error.status) }),
  );

export const capture = Effect.fn('Release.capture')(function*(command: string[], env: NodeJS.ProcessEnv = process.env) {
  const [executable, ...args] = command;
  if (!executable) return yield* new ReleaseError({ message: 'Expected a command.' });
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const child = yield* spawner.spawn(ChildProcess.make(executable, args, { cwd, env, stderr: 'inherit' }));
  const output = yield* Stream.mkString(Stream.decodeText(child.stdout));
  const status = yield* child.exitCode;
  if (status !== 0) return yield* new CommandFailed({ executable, status });
  return output.trim();
}, Effect.scoped, Effect.timeout('2 minutes'));
