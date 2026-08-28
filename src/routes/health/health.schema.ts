import { z } from 'zod';

export const dependencyStatusSchema = z.enum(['up', 'down']);

// Status values: 'ok' is everything reachable, 'degraded' is serving with
// something non-essential down, 'error' is cannot serve -- take this instance
// out of rotation.
export const readyResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  postgres: dependencyStatusSchema,
  redis: dependencyStatusSchema,
});

export const liveResponseSchema = z.object({
  status: z.literal('ok'),
});
