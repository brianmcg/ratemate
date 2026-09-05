import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from 'schemas';
import { useUsers } from '@/lib/admin-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import OwnerIdentity from '@/components/common/OwnerIdentity';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox';

type OwnerPickerProps = {
  id: string;
  value: string;
  onChange: (ownerId: string) => void;
  // The hotel being edited already carries its owner, from `?include=owner`.
  // Null when creating, where there is no owner yet.
  currentOwner: Account | null;
  invalid: boolean;
};

// Mirrors the server's `filter[q]`: case-insensitive contains over name, email
// or role. It decides whether one already-held account belongs in the results,
// and MUST NOT grow into a second search — every other row is matched by the
// query. If `filter[q]` ever covers different columns, this is where the two
// drift apart. See spec 0021.
const matchesLocally = (account: Account, term: string): boolean => {
  const needle = term.toLowerCase();

  return [account.email, account.name, account.role].some((field) =>
    field.toLowerCase().includes(needle),
  );
};

// The current owner is the one account `filter[unassigned]=true` will never
// answer with — it owns this hotel. Merged in here rather than by teaching
// /v1/users a hotel id, and matched against the typed term so that typing the
// owner's name finds them and typing something else does not.
const withCurrentOwner = (
  accounts: Account[],
  currentOwner: Account | null,
  term: string,
): Account[] => {
  if (!currentOwner || (term !== '' && !matchesLocally(currentOwner, term))) {
    return accounts;
  }

  return [currentOwner, ...accounts.filter((account) => account.id !== currentOwner.id)];
};

function OwnerPicker({ id, value, onChange, currentOwner, invalid }: OwnerPickerProps) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState('');
  const term = useDebouncedValue(typed).trim();
  const owners = useUsers(term === '' ? { unassigned: true } : { q: term, unassigned: true });
  const options = withCurrentOwner(
    owners.data?.pages.flatMap((page) => page.rows) ?? [],
    currentOwner,
    term,
  );
  const selected = options.find((account) => account.id === value) ?? null;

  return (
    <Combobox
      items={options}
      value={selected}
      // The server filtered this page already. Left on, the primitive would
      // filter it again against the raw input and hide rows that matched.
      filter={null}
      onValueChange={(account: Account | null) => onChange(account?.id ?? '')}
      onInputValueChange={setTyped}
      itemToStringLabel={(account: Account) => account.email}
    >
      <div className="relative">
        <ComboboxInput
          id={id}
          aria-invalid={invalid}
          placeholder={t('admin.hotels.form.ownerPlaceholder')}
        />
        <ComboboxTrigger aria-label={t('admin.hotels.form.ownerOpen')} />
      </div>
      <ComboboxContent>
        <ComboboxEmpty>
          {owners.isPending
            ? t('common.loading')
            : t(term === '' ? 'admin.hotels.form.ownerEmpty' : 'admin.common.noMatches')}
        </ComboboxEmpty>
        <ComboboxList>
          {(account: Account) => (
            <ComboboxItem key={account.id} value={account}>
              <OwnerIdentity owner={account} />
            </ComboboxItem>
          )}
        </ComboboxList>
        <LoadMoreOptions
          hasMore={owners.hasNextPage}
          isLoading={owners.isFetchingNextPage}
          onLoadMore={() => void owners.fetchNextPage()}
        />
      </ComboboxContent>
    </Combobox>
  );
}

// The popup's own end-of-list sentinel. `LoadMore` renders a Button, which
// inside a combobox list would take the focus the input has to keep — so this
// is a plain observed element, and the keyboard reaches later pages by typing
// rather than by tabbing to a control it cannot use.
function LoadMoreOptions({
  hasMore,
  isLoading,
  onLoadMore,
}: {
  hasMore: boolean;
  isLoading: boolean;
  onLoadMore: () => void;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = ref.current;

    if (!node || !hasMore || isLoading) {
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onLoadMore();
      }
    });

    observer.observe(node);

    return () => observer.disconnect();
  }, [hasMore, isLoading, onLoadMore]);

  if (!hasMore) {
    return null;
  }

  return (
    <div ref={ref} className="px-2 py-1.5 text-xs text-muted-foreground">
      {t('common.loading')}
    </div>
  );
}

export default OwnerPicker;
