import { createHash, randomBytes } from 'node:crypto';

import { sql, type Kysely } from 'kysely';

import type { friendsBoard, streakReport } from '../src/friendsProtocol';

type Report = typeof streakReport.Type;
type Board = typeof friendsBoard.Type;
type ProfileRow = { name: string; sharing: number; streak: number | null; observedAt: number | null };
type FriendRow = ProfileRow & { id: string };
type InviteRow = { issuer: string; redeemedBy: string | null; name: string };

export const hour = 3_600_000;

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

export async function makeFriendsStore(db: Kysely<unknown>) {
  await sql`PRAGMA foreign_keys = ON`.execute(db);
  await sql`CREATE TABLE IF NOT EXISTS profile (
    id TEXT PRIMARY KEY NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    name TEXT NOT NULL, sharing INTEGER NOT NULL CHECK (sharing IN (0, 1)),
    streak INTEGER, observedAt INTEGER
  )`.execute(db);
  await sql`CREATE TABLE IF NOT EXISTS friendship (
    firstId TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
    secondId TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
    PRIMARY KEY (firstId, secondId), CHECK (firstId < secondId)
  )`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS friendship_second ON friendship(secondId)`.execute(db);
  await sql`CREATE TABLE IF NOT EXISTS friend_invite (
    codeHash TEXT PRIMARY KEY NOT NULL, expiresAt INTEGER NOT NULL,
    issuer TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,
    redeemedBy TEXT REFERENCES profile(id) ON DELETE CASCADE
  )`.execute(db);
  await sql`CREATE TABLE IF NOT EXISTS google_challenge (
    nonceHash TEXT PRIMARY KEY NOT NULL, expiresAt INTEGER NOT NULL
  )`.execute(db);

  async function board(id: string, asOf: number): Promise<Board> {
    const { rows } = await sql<FriendRow>`
      SELECT id, name, sharing, streak, observedAt FROM profile WHERE id = ${id}
      UNION ALL
      SELECT p.id, p.name, p.sharing, p.streak, p.observedAt
      FROM friendship f JOIN profile p ON p.id = f.secondId WHERE f.firstId = ${id}
      UNION ALL
      SELECT p.id, p.name, p.sharing, p.streak, p.observedAt
      FROM friendship f JOIN profile p ON p.id = f.firstId WHERE f.secondId = ${id}
    `.execute(db);
    const mine = rows.find((row) => row.id === id);
    return {
      asOf,
      me: mine ? { name: mine.name, sharing: Boolean(mine.sharing), report: sharedReport(mine) } : null,
      friends: rows.filter((row) => row.id !== id).map((row) => ({ id: row.id, name: row.name, report: sharedReport(row) })),
    };
  }

  return {
    board,
    async profile(id: string, name: string, sharing: boolean) {
      await sql`
        INSERT INTO profile (id, name, sharing) VALUES (${id}, ${name}, ${Number(sharing)})
        ON CONFLICT (id) DO UPDATE SET name = excluded.name, sharing = excluded.sharing,
          streak = CASE WHEN excluded.sharing = 1 THEN profile.streak END,
          observedAt = CASE WHEN excluded.sharing = 1 THEN profile.observedAt END
      `.execute(db);
    },
    async report(id: string, { streak, observedAt }: Report) {
      await sql`UPDATE profile SET streak = ${streak}, observedAt = ${observedAt}
        WHERE id = ${id} AND sharing = 1 AND (observedAt IS NULL OR observedAt < ${observedAt})`.execute(db);
    },
    async invite(id: string, now: number) {
      const code = randomBytes(16).toString('base64url');
      return db.transaction().execute(async (transaction) => {
        await sql`DELETE FROM friend_invite WHERE expiresAt <= ${now}`.execute(transaction);
        const { rows } = await sql`
          INSERT INTO friend_invite (codeHash, expiresAt, issuer)
          SELECT ${hash(code)}, ${now + 24 * hour}, id FROM profile WHERE id = ${id} RETURNING issuer
        `.execute(transaction);
        return rows.length ? { code } : null;
      });
    },
    async preview(id: string, code: string, now: number) {
      const { rows } = await sql<Pick<InviteRow, 'name'>>`
        SELECT p.name FROM friend_invite i JOIN profile p ON p.id = i.issuer
        WHERE codeHash = ${hash(code)} AND expiresAt > ${now} AND issuer <> ${id} AND redeemedBy IS NULL
      `.execute(db);
      return rows[0] ?? null;
    },
    async accept(id: string, code: string, now: number) {
      return db.transaction().execute(async (transaction) => {
        const { rows: profiles } = await sql`SELECT id FROM profile WHERE id = ${id}`.execute(transaction);
        if (!profiles.length) return 'profileRequired';
        const codeHash = hash(code);
        const { rows } = await sql<Pick<InviteRow, 'issuer' | 'redeemedBy'>>`
          SELECT issuer, redeemedBy FROM friend_invite
          WHERE codeHash = ${codeHash} AND expiresAt > ${now} AND issuer <> ${id}
        `.execute(transaction);
        const invite = rows[0];
        if (!invite) return 'invalid';
        const [first, second] = friendPair(id, invite.issuer);
        if (invite.redeemedBy) {
          if (invite.redeemedBy !== id) return 'invalid';
          const { rows: existing } = await sql`
            SELECT firstId FROM friendship WHERE firstId = ${first} AND secondId = ${second}
          `.execute(transaction);
          return existing.length ? 'accepted' : 'invalid';
        }
        await sql`UPDATE friend_invite SET redeemedBy = ${id} WHERE codeHash = ${codeHash}`.execute(transaction);
        await sql`INSERT INTO friendship (firstId, secondId) VALUES (${first}, ${second})
          ON CONFLICT (firstId, secondId) DO NOTHING`.execute(transaction);
        return 'accepted';
      });
    },
    async remove(id: string, friendId: string) {
      const [first, second] = friendPair(id, friendId);
      await sql`DELETE FROM friendship WHERE firstId = ${first} AND secondId = ${second}`.execute(db);
    },
    async issueNonce(now: number) {
      const nonce = randomBytes(32).toString('base64url');
      return db.transaction().execute(async (transaction) => {
        await sql`DELETE FROM google_challenge WHERE expiresAt <= ${now}`.execute(transaction);
        await sql`INSERT INTO google_challenge (nonceHash, expiresAt) VALUES (${hash(nonce)}, ${now + 5 * 60_000})`.execute(transaction);
        return nonce;
      });
    },
    async consumeNonce(nonce: string, now: number) {
      const { rows } = await sql`DELETE FROM google_challenge
        WHERE nonceHash = ${hash(nonce)} AND expiresAt > ${now} RETURNING nonceHash`.execute(db);
      return rows.length === 1;
    },
  };
}
