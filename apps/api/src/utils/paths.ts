// The one place the version prefix is spelled. `app.ts` mounts every versioned
// route under it, and a resource's `self` link MUST name a path a client can GET
// back — so the two cannot be allowed to drift.
export const API_VERSION = 'v1';

// Relative, which JSON:API resolves against the document's own base URL. The id
// is always the resource's own uuid, never the alias a request addressed it by.
export const selfLink = (collection: string, id: string) => `/${API_VERSION}/${collection}/${id}`;
