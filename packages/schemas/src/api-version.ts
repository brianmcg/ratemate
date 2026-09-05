// The one place the version prefix is spelled. `apps/api`'s `app.ts` mounts
// every versioned route under it and a resource's `self` link is built from
// it, so a client reading that link back needs the same value `apps/web`
// used to ask for it in the first place — one constant, not two apps agreeing
// on a string by coincidence.
export const API_VERSION = 'v1';
