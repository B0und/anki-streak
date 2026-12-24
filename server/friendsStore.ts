import { createHash, randomBytes } from 'node:crypto';

import { Context, Effect, Layer, Schema } from 'effect';
import { sql } from 'kysely';

import type { friendsBoard, streakReport } from '../src/friendsProtocol';
import { FriendsAuth } from './friendsAuth';
import { FriendsDatabase } from './friendsDatabase';

type Report = typeof streakReport.Type;
type Board = typeof friendsBoard.Type;
type ProfileRow = { name: string; sharing: number; streak: number | null; observedAt: number | null };
type FriendRow = ProfileRow & { id: string };
type InviteRow = { issuer: string; redeemedBy: string | null; name: string };

export const hour = 3_600_000;

export class FriendsStoreError extends Schema.TaggedError<FriendsStoreError>()('FriendsStoreError', {
  cause: Schema.Defect(),
}) {}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function sharedReport(row: ProfileRow): Report | null {
  return row.sharing && row.streak !== null && row.observedAt !== null
    ? { streak: row.streak, observedAt: row.observedAt } : null;
}

function friendPair(first: string, second: string) {
  return first < second ? [first, second] : [second, first];
}

export class FriendsRepository extends Context.Service<FriendsRepository, {
  board(id: string, asOf: number): Effect.Effect<Board, FriendsStoreError>;
  profile(id: string, name: string, sharing: boolean, current?: Report): Effect.Effect<void, FriendsStoreError>;
  report(id: string, report: Report): Effect.Effect<void, FriendsStoreError>;
  invite(id: string, now: number): Effect.Effect<{ readonly code: string } | null, FriendsStoreError>;
  preview(id: string, code: string, now: number): Effect.Effect<{ name: string; accepted: boolean } | null, FriendsStoreError>;
  accept(id: string, code: string, now: number): Effect.Effect<
    'accepted' | 'profileRequired' | 'invalid',
    FriendsStoreError
  >;
  remove(id: string, friendId: string): Effect.Effect<void, FriendsStoreError>;
  issueNonce(now: number): Effect.Effect<string, FriendsStoreError>;
  consumeNonce(nonce: string, now: number): Effect.Effect<boolean, FriendsStoreError>;
}>()('anki-streak/FriendsRepository') {}

const attempt = <A>(run: () => Promise<A>) => Effect.tryPromise({
  try: run,
  catch: (cause) => new FriendsStoreError({ cause }),
});

export const makeFriendsRepositoryLayer = Layer.effect(
  FriendsRepository,
  Effect.gen(function*() {
    const { db } = yield* FriendsDatabase;
    // Better Auth migrations create the user table referenced by profile.
    yield* FriendsAuth;

    yield* attempt(() => sql`PRAGMA foreign_keys = ON`.execute(db));
    yield* attempt(() => sql`CREATE TABLE IF NOT EXISTS profile (
      id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      name TEXT NOT NULL, sharing INTEGER NOT NULL CHECK (sharing IN (0, 1)),
      streak INTEGER, observedAt INTEGER
    )`.execute(db));
    yield* attempt(() => sql`CREATE TABLE IF NOT EXISTS friendship (
      firstId TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      secondId TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      PRIMARY KEY (firstId, secondId), CHECK (firstId < secondId)
    )`.execute(db));
    yield* attempt(() => sql`CREATE INDEX IF NOT EXISTS friendship_second ON friendship(secondId)`.execute(db));
    yield* attempt(() => sql`CREATE TABLE IF NOT EXISTS friend_invite (
      codeHash TEXT PRIMARY KEY NOT NULL, expiresAt INTEGER NOT NULL,
      issuer TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
      redeemedBy TEXT REFERENCES profile(id) ON DELETE CASCADE
    )`.execute(db));
    yield* attempt(() => sql`CREATE TABLE IF NOT EXISTS google_challenge (
      nonceHash TEXT PRIMARY KEY NOT NULL, expiresAt INTEGER NOT NULL
    )`.execute(db));

    const board = Effect.fnUntraced(function*(id: string, asOf: number) {
      const { rows } = yield* attempt(() => sql<FriendRow>`
        SELECT id, name, sharing, streak, observedAt FROM profile WHERE id = ${id}
        UNION ALL
        SELECT p.id, p.name, p.sharing, p.streak, p.observedAt
        FROM friendship f JOIN profile p ON p.id = f.secondId WHERE f.firstId = ${id}
        UNION ALL
        SELECT p.id, p.name, p.sharing, p.streak, p.observedAt
        FROM friendship f JOIN profile p ON p.id = f.firstId WHERE f.secondId = ${id}
      `.execute(db));
      const mine = rows.find((row) => row.id === id);
      return {
        asOf,
        me: mine ? { name: mine.name, sharing: Boolean(mine.sharing), report: sharedReport(mine) } : null,
        friends: rows.filter((row) => row.id !== id).map((row) => ({
          id: row.id, name: row.name, report: sharedReport(row),
        })),
      };
    });

    const profile = Effect.fnUntraced(function*(id: string, name: string, sharing: boolean, current?: Report) {
      yield* attempt(() => sql`
        INSERT INTO profile (id, name, sharing, streak, observedAt)
        VALUES (${id}, ${name}, ${Number(sharing)}, ${current?.streak ?? null}, ${current?.observedAt ?? null})
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, sharing = excluded.sharing,
          streak = CASE WHEN excluded.sharing = 0 THEN NULL
            WHEN excluded.observedAt > COALESCE(profile.observedAt, -1) THEN excluded.streak ELSE profile.streak END,
          observedAt = CASE WHEN excluded.sharing = 0 THEN NULL
            WHEN excluded.observedAt > COALESCE(profile.observedAt, -1) THEN excluded.observedAt ELSE profile.observedAt END
      `.execute(db));
    });

    const report = Effect.fnUntraced(function*(id: string, { streak, observedAt }: Report) {
      yield* attempt(() => sql`UPDATE profile SET streak = ${streak}, observedAt = ${observedAt}
        WHERE id = ${id} AND sharing = 1 AND (observedAt IS NULL OR observedAt < ${observedAt})`.execute(db));
    });

    const invite = Effect.fnUntraced(function*(id: string, now: number) {
      const code = yield* Effect.sync(() => randomBytes(16).toString('base64url'));
      return yield* attempt(() => db.transaction().execute(async (transaction) => {
        await sql`DELETE FROM friend_invite WHERE expiresAt <= ${now}`.execute(transaction);
        const { rows } = await sql`
          INSERT INTO friend_invite (codeHash, expiresAt, issuer)
          SELECT ${hash(code)}, ${now + 24 * hour}, id FROM profile WHERE id = ${id} RETURNING issuer
        `.execute(transaction);
        return rows.length ? { code } : null;
      }));
    });

    const preview = Effect.fnUntraced(function*(id: string, code: string, now: number) {
      const { rows } = yield* attempt(() => sql<Pick<InviteRow, 'name' | 'redeemedBy'>>`
        SELECT p.name, i.redeemedBy FROM friend_invite i JOIN profile p ON p.id = i.issuer
        WHERE codeHash = ${hash(code)} AND expiresAt > ${now} AND issuer <> ${id}
          AND (i.redeemedBy IS NULL OR (i.redeemedBy = ${id} AND EXISTS (
            SELECT 1 FROM friendship WHERE firstId = min(i.issuer, i.redeemedBy) AND secondId = max(i.issuer, i.redeemedBy)
          )))
      `.execute(db));
      const match = rows[0];
      return match ? { name: match.name, accepted: match.redeemedBy === id } : null;
    });

    const accept = Effect.fnUntraced(function*(id: string, code: string, now: number) {
      return yield* attempt(() => db.transaction().execute(async (transaction) => {
        const { rows: profiles } = await sql`SELECT id FROM profile WHERE id = ${id}`.execute(transaction);
        if (!profiles.length) return 'profileRequired';
        const codeHash = hash(code);
        const { rows } = await sql<Pick<InviteRow, 'issuer' | 'redeemedBy'>>`
          SELECT issuer, redeemedBy FROM friend_invite
          WHERE codeHash = ${codeHash} AND expiresAt > ${now} AND issuer <> ${id}
        `.execute(transaction);
        const inviteRow = rows[0];
        if (!inviteRow) return 'invalid';
        const [first, second] = friendPair(id, inviteRow.issuer);
        if (inviteRow.redeemedBy) {
          if (inviteRow.redeemedBy !== id) return 'invalid';
          const { rows: existing } = await sql`
            SELECT firstId FROM friendship WHERE firstId = ${first} AND secondId = ${second}
          `.execute(transaction);
          return existing.length ? 'accepted' : 'invalid';
        }
        await sql`UPDATE friend_invite SET redeemedBy = ${id} WHERE codeHash = ${codeHash}`.execute(transaction);
        await sql`INSERT INTO friendship (firstId, secondId) VALUES (${first}, ${second})
          ON CONFLICT (firstId, secondId) DO NOTHING`.execute(transaction);
        return 'accepted';
      }));
    });

    const remove = Effect.fnUntraced(function*(id: string, friendId: string) {
      const [first, second] = friendPair(id, friendId);
      yield* attempt(() => sql`
        DELETE FROM friendship WHERE firstId = ${first} AND secondId = ${second}
      `.execute(db));
    });

    const issueNonce = Effect.fnUntraced(function*(now: number) {
      const nonce = yield* Effect.sync(() => randomBytes(32).toString('base64url'));
      return yield* attempt(() => db.transaction().execute(async (transaction) => {
        await sql`DELETE FROM google_challenge WHERE expiresAt <= ${now}`.execute(transaction);
        await sql`
          INSERT INTO google_challenge (nonceHash, expiresAt) VALUES (${hash(nonce)}, ${now + 5 * 60_000})
        `.execute(transaction);
        return nonce;
      }));
    });

    const consumeNonce = Effect.fnUntraced(function*(nonce: string, now: number) {
      const { rows } = yield* attempt(() => sql`DELETE FROM google_challenge
        WHERE nonceHash = ${hash(nonce)} AND expiresAt > ${now} RETURNING nonceHash`.execute(db));
      return rows.length === 1;
    });

    return FriendsRepository.of({
      board, profile, report, invite, preview, accept, remove, issueNonce, consumeNonce,
    });
  }),
);
