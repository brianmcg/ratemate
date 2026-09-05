// `apps/web` builds its own request paths from the same value, so this is a
// re-export rather than a second declaration — see `schemas`' own comment.
import { API_VERSION } from 'schemas';

export { API_VERSION };

// Relative, which JSON:API resolves against the document's own base URL. The id
// is always the resource's own uuid, never the alias a request addressed it by.
export const selfLink = (collection: string, id: string) => `/${API_VERSION}/${collection}/${id}`;
