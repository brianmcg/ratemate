import { pino } from 'pino';
import { env } from './env.js';

// One instance, shared by the server and by the standalone migration script.
// Fastify takes it as `loggerInstance`, so `fastify.log` and the per-request
// `request.log` children all derive from this and inherit its level and
// destination; `src/db/migrate.ts` runs outside Fastify and uses it directly.
//
// Production writes newline-delimited JSON to stdout, which is what a log
// collector parses. Development pipes through pino-pretty for readable
// coloured output -- a devDependency, so it must not be reachable in a
// production build, hence the conditional.
export const logger = pino({
  level: env.LOG_LEVEL,
  ...(env.NODE_ENV !== 'production' && {
    transport: {
      target: 'pino-pretty',
      options: {
        translateTime: 'HH:MM:ss.l',
        ignore: 'pid,hostname',
      },
    },
  }),
});
