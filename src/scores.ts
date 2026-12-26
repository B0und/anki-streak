import type { friendsBoard } from './friendsProtocol';
type Board = typeof friendsBoard.Type;
type Friend = Board['friends'][number];
type Score = { friend: Friend; rank?: number; heading?: string };
export function scores(board: Board | undefined, you: string) {
  if (!board) return [];
  const rows = [...board.friends];
  if (board.me?.report) rows.push({ ...board.me, id: 'me', name: you });
  const fresh: Friend[] = [],
    stale: Friend[] = [],
    missing: Friend[] = [];
  for (const friend of rows) {
    if (!friend.report) missing.push(friend);
    else if (board.asOf - friend.report.observedAt >= 48 * 60 * 60_000) stale.push(friend);
    else fresh.push(friend);
  }
  fresh.sort((a, b) => (b.report?.streak ?? 0) - (a.report?.streak ?? 0));
  const result: Score[] = [];
  for (const [index, friend] of fresh.entries()) {
    const previous = result.at(-1);
    const rank = previous && previous.friend.report?.streak === friend.report?.streak ? previous.rank : index + 1;
    result.push({ friend, rank });
  }
  for (const [index, friend] of stale.entries()) result.push({ friend, heading: index ? '' : 'staleScores' });
  for (const [index, friend] of missing.entries()) result.push({ friend, heading: index ? '' : 'missingScores' });
  return result;
}
