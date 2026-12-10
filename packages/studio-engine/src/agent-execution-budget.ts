export const STUDIO_AGENT_EXECUTION_LIMITS = {
  proposalOperations: 32,
  proposalSplitCalls: 1,
  splitPointsPerCall: 24,
  proposalFramingCalls: 1,
  framingUpdatesPerCall: 120,
  reviewsPerUnchangedMoment: 2,
} as const;
