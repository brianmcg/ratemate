import { Type } from 'typebox';

export const dependencyStatusSchema = Type.Union([Type.Literal('up'), Type.Literal('down')]);

// 'degraded' serves with a non-essential dependency down; 'error' cannot
// serve.
export const readyResponseSchema = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degraded'), Type.Literal('error')]),
  postgres: dependencyStatusSchema,
  redis: dependencyStatusSchema,
});

export const liveResponseSchema = Type.Object({
  status: Type.Literal('ok'),
});
