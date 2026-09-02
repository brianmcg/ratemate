import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from 'schemas';
import { useDeleteUser, useHotels, useUsers } from '@/lib/admin-api';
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

function UsersSection({ csrfToken }: { csrfToken: string }) {
  const { t } = useTranslation();
  const users = useUsers();
  const hotels = useHotels();
  const deleteUser = useDeleteUser(csrfToken);
  const [editing, setEditing] = useState<Account | null | 'new'>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  const hotelName = (hotelId: string | null) => {
    if (hotelId === null) return '—';
    const hotel = hotels.data?.items.find((candidate) => candidate.id === hotelId);
    return hotel?.name ?? hotelId;
  };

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
        {users.isPending && <p>{t('common.loading')}</p>}
        {users.isError && <p className="text-destructive">{t('admin.common.errors.loadFailed')}</p>}
        {users.data && users.data.items.length === 0 && (
          <p className="text-muted-foreground">
            <Translate i18nKey="admin.users.empty" />
          </p>
        )}
        {users.data && users.data.items.length > 0 && (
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
                <TableHead>
                  <Translate i18nKey="admin.users.columns.hotel" />
                </TableHead>
                <TableHead className="text-right">
                  <Translate i18nKey="admin.common.columns.actions" />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.data.items.map((user) => (
                <TableRow key={user.id}>
                  <TableCell>{user.name}</TableCell>
                  <TableCell>{user.email}</TableCell>
                  <TableCell>{t(`admin.users.roles.${user.role}`)}</TableCell>
                  <TableCell>{hotelName(user.hotelId)}</TableCell>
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
