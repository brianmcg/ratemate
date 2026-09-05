import { ClientIdUnsupported, ResourceIdMismatch, ResourceTypeMismatch } from './errors.js';

// The identity rules a write document MUST satisfy. None of them is a validation
// failure — the schema accepts the document, and the endpoint it was sent to is
// what makes it wrong, which is why each answers its own status rather than 400.

// The server assigns ids, so a create naming one is refused rather than
// honoured. 403, not 409: the specification separates "unsupported" from
// "conflicts with what is here".
export const assertCreateDocument = (data: { type: string; id?: string }, type: string) => {
  if (data.type !== type) {
    throw new ResourceTypeMismatch(type);
  }

  if (data.id !== undefined) {
    throw new ClientIdUnsupported();
  }
};

// `id` is compared against the resource the path resolved to, not the path
// segment: `/v1/hotels/me` addresses a uuid, and a document naming that uuid
// addresses the same hotel.
export const assertUpdateDocument = (
  data: { type: string; id: string },
  type: string,
  id: string,
) => {
  if (data.type !== type) {
    throw new ResourceTypeMismatch(type);
  }

  if (data.id !== id) {
    throw new ResourceIdMismatch();
  }
};
