/** Shared limits for the MCP tools, the relay and the Android image adapter. */
export const agentPolicy = {
  maxPortraitBytes: 2 * 1024 * 1024,
  maxPreviewBytes: 1024 * 1024,
  minEdge: 64,
  maxEdge: 2048,
  storedEdge: 384,
  maxUploadsPerSession: 4,
  maxCharacters: 20,
  maxCharacterName: 40,
  pairingMs: 5 * 60_000,
  inactivityMs: 15 * 60_000,
  transferMs: 60_000,
  // Leave the phone time to finish decoding and acknowledge a complete transfer.
  acknowledgementMs: 5000,
} as const;

export const previewSample = {
  width: 360, height: 120,
  activity: {
    kind: 'ready', today: 12, newToday: 3, dueReviews: 0, streak: 5,
    queueCleared: true, dailyReviewed: 12, dailyLearned: 3,
  },
} as const;
