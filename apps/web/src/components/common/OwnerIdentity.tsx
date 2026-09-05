import type { Account } from 'schemas';

// The one way an account is shown wherever it appears as a hotel's owner: the
// table's column and the form's picker alike. Two call sites agreeing by
// convention is the drift apps/api's own rule against a picked subset forbids
// one layer down — see spec 0021.
//
// Email leads because it is the only unique identifier an account has that a
// reader can read: `users_email_lower_unique` guarantees it, and nothing
// constrains `name`. Two accounts may share a name, and a picker keyed on one
// cannot tell them apart.
//
// The role is here because `filter[q]` matches it. A search that returns a row
// for a reason the row does not show is what spec 0020 withdrew 0008 over.
function OwnerIdentity({ owner }: { owner: Account }) {
  return (
    <div className="flex flex-col">
      <span>{owner.email}</span>
      <span className="text-muted-foreground text-xs">
        {owner.name} · {owner.role}
      </span>
    </div>
  );
}

export default OwnerIdentity;
