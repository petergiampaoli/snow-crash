export type Phase = 'idle' | 'breaking' | 'flood';

/** Seconds of uninterrupted hold before the canister breaches. */
export const HOLD_BREAK_SECONDS = 6.66;
