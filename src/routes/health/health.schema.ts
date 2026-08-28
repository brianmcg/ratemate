import { z } from 'zod';

export const dependencyStatusSchema = z.enum(['up', 'down']);

// 'degraded' serves with a non-essential dependency down; 'error' cannot
// serve.
export const readyResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  postgres: dependencyStatusSchema,
  redis: dependencyStatusSchema,
});

export const liveResponseSchema = z.object({
  status: z.literal('ok'),
});
