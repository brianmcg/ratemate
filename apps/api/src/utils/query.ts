import { Type } from 'typebox';

// A route taking no query parameters MUST still declare that. Dropping the
// `querystring` schema does not make the route strict, it makes it unchecked:
// Fastify validates nothing, and a caller still sending `?limit=` or
// `?cursor=` from a contract this API no longer has is answered 200 as though
// it had been honoured.
export const noQueryParametersSchema = Type.Object({}, { additionalProperties: false });
