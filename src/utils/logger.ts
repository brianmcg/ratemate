import { pino } from 'pino';
import { env } from './env.js';

// One instance, shared by the server and the migration script.
//
// pino-pretty is a devDependency and MUST NOT be reachable in a production
// build, hence the conditional.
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
