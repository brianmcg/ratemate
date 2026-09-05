import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from 'schemas';
import { useDeleteUser, useUsers } from '@/lib/admin-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import { Input } from '@/components/ui/input';
import Translate from '@/components/common/Translate';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import UserFormDialog from './components/UserFormDialog';
import ConfirmDeleteDialog from '@/components/common/ConfirmDeleteDialog';
import LoadMore from '@/components/common/LoadMore';

function UsersSection({ csrfToken }: { csrfToken: string }) {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState('');
  const q = useDebouncedValue(searchInput).trim();

  const users = useUsers(q === '' ? {} : { q });
  // The pages, flattened: a table renders rows, not the pages they arrived in.
  const rows = users.data?.pages.flatMap((page) => page.rows) ?? [];
  const filtered = q !== '';
  const deleteUser = useDeleteUser(csrfToken);
  const [editing, setEditing] = useState<Account | null | 'new'>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>
          <Translate i18nKey="admin.users.title" />
        </CardTitle>
        <Button onClick={() => setEditing('new')}>
          <Translate i18nKey="admin.users.create" />
        </Button>
      </CardHeader>
      <CardContent>
        {/* One box over every column the table shows: the server matches a row
            on its name, its address or its role, whichever hits first. */}
        <Input
          aria-label={t('admin.users.searchAll')}
          placeholder={t('admin.users.searchAll')}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          className="mb-4 h-9 max-w-sm"
        />
        {users.isPending && <p>{t('common.loading')}</p>}
        {users.isError && <p className="text-destructive">{t('admin.common.errors.loadFailed')}</p>}
        {!filtered && users.data && rows.length === 0 && (
          <p className="text-muted-foreground">
            <Translate i18nKey="admin.users.empty" />
          </p>
        )}
        {/* The table survives a filter that matches nothing: its boxes are the
            only way to clear one, so they MUST NOT disappear with the rows. */}
        {(filtered || rows.length > 0) && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Translate i18nKey="admin.users.columns.name" />
                </TableHead>
                <TableHead>
                  <Translate i18nKey="admin.users.columns.email" />
                </TableHead>
                <TableHead>
                  <Translate i18nKey="admin.users.columns.role" />
                </TableHead>
                <TableHead className="text-right">
                  <Translate i18nKey="admin.common.columns.actions" />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    <Translate i18nKey="admin.common.noMatches" />
                  </TableCell>
                </TableRow>
              )}
              {rows.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>{user.role}</TableCell>
                  <TableCell className="flex justify-end gap-2 text-right">
                    <Button variant="outline" size="sm" onClick={() => setEditing(user)}>
                      <Translate i18nKey="admin.common.edit" />
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => setDeleting(user)}>
                      <Translate i18nKey="admin.common.delete" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <LoadMore
          hasMore={users.hasNextPage}
          isLoading={users.isFetchingNextPage}
          onLoadMore={() => void users.fetchNextPage()}
        />
      </CardContent>

      <UserFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        user={editing === 'new' ? null : editing}
        csrfToken={csrfToken}
      />

      <ConfirmDeleteDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={<Translate i18nKey="admin.users.deleteTitle" />}
        description={t('admin.users.deleteDescription', { name: deleting?.name ?? '' })}
        pending={deleteUser.isPending}
        onConfirm={() => {
          if (!deleting) return;
          deleteUser.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
        }}
      />
    </Card>
  );
}

export default UsersSection;
