import { Type } from 'typebox';

export const dependencyStatusSchema = Type.Enum(['up', 'down']);

// 'degraded' serves with a non-essential dependency down; 'error' cannot serve.
export const readyResponseSchema = Type.Object(
  {
    status: Type.Enum(['ok', 'degraded', 'error']),
    postgres: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  },
  { description: 'The state of each dependency. Postgres alone sets the status code.' },
);

export const liveResponseSchema = Type.Object(
  {
    status: Type.Literal('ok'),
  },
  { description: 'The process is running. No dependency is consulted.' },
);
