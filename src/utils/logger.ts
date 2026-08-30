import { pino } from 'pino';
import { env } from './env.js';

// Development only: pino-pretty is a devDependency and MUST NOT reach a build.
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
