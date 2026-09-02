import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Hotel } from 'schemas';
import { useDeleteHotel, useHotels, useUsers } from '@/lib/admin-api';
import { ownerLabel } from '@/lib/admin-format';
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
import HotelFormDialog from './components/HotelFormDialog';
import ConfirmDeleteDialog from '@/components/common/ConfirmDeleteDialog';

function HotelsSection({ csrfToken }: { csrfToken: string }) {
  const { t } = useTranslation();
  const hotels = useHotels();
  const users = useUsers();
  const deleteHotel = useDeleteHotel(csrfToken);
  const [editing, setEditing] = useState<Hotel | null | 'new'>(null);
  const [deleting, setDeleting] = useState<Hotel | null>(null);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>
          <Translate i18nKey="admin.hotels.title" />
        </CardTitle>
        <Button onClick={() => setEditing('new')}>
          <Translate i18nKey="admin.hotels.create" />
        </Button>
      </CardHeader>
      <CardContent>
        {hotels.isPending && <p>{t('common.loading')}</p>}
        {hotels.isError && (
          <p className="text-destructive">{t('admin.common.errors.loadFailed')}</p>
        )}
        {hotels.data && hotels.data.items.length === 0 && (
          <p className="text-muted-foreground">
            <Translate i18nKey="admin.hotels.empty" />
          </p>
        )}
        {hotels.data && hotels.data.items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Translate i18nKey="admin.hotels.columns.name" />
                </TableHead>
                <TableHead>
                  <Translate i18nKey="admin.hotels.columns.owner" />
                </TableHead>
                <TableHead className="text-right">
                  <Translate i18nKey="admin.common.columns.actions" />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {hotels.data.items.map((hotel) => (
                <TableRow key={hotel.id}>
                  <TableCell>{hotel.name}</TableCell>
                  <TableCell>{ownerLabel(hotel.ownerId, users.data?.items ?? [])}</TableCell>
                  <TableCell className="flex justify-end gap-2 text-right">
                    <Button variant="outline" size="sm" onClick={() => setEditing(hotel)}>
                      <Translate i18nKey="admin.common.edit" />
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => setDeleting(hotel)}>
                      <Translate i18nKey="admin.common.delete" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <HotelFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        hotel={editing === 'new' ? null : editing}
        users={users.data?.items ?? []}
        csrfToken={csrfToken}
      />

      <ConfirmDeleteDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={<Translate i18nKey="admin.hotels.deleteTitle" />}
        description={t('admin.hotels.deleteDescription', { name: deleting?.name ?? '' })}
        pending={deleteHotel.isPending}
        onConfirm={() => {
          if (!deleting) return;
          deleteHotel.mutate(deleting.id, { onSuccess: () => setDeleting(null) });
        }}
      />
    </Card>
  );
}

export default HotelsSection;
