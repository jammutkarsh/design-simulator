/**
 * Rates that are not in the generated pricing.ts.
 *
 * EFS general-purpose storage is region-granular in the Price List, so it is
 * hand-pinned here rather than hand-edited into the generated file — the
 * generator asserts its own prices and would silently fight a manual edit.
 * check-catalog pins this value, so a silent change is a build failure, not a
 * billing drift.
 */
export const MANUAL_PRICES = {
  efs: {
    /** General Purpose EFS storage, us-east-1, $ per GB-month. */
    storageGBMonth: 0.3,
  },
} as const;
