import type { Account } from 'schemas';

// "Name (email)", or the raw id if the account isn't in the list yet (still
// loading, or the id is stale) — better than rendering nothing.
export function ownerLabel(id: string, users: Account[]): string {
  const user = users.find((candidate) => candidate.id === id);
  return user ? `${user.name} (${user.email})` : id;
}
