// Every schema this module serves is declared in `packages/schemas`: apps/web
// posts these two bodies and reads that response, so all three are contract.
export {
  loginBodySchema,
  registerBodySchema,
  sessionResponseSchema,
  type LoginBody,
  type RegisterBody,
} from 'schemas';
