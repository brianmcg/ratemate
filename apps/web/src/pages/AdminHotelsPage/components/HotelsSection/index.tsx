import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HotelWithOwner } from 'schemas';
import { useDeleteHotel, useHotels, useUsers } from '@/lib/admin-api';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import ColumnFilter from '@/components/common/ColumnFilter';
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
import LoadMore from '@/components/common/LoadMore';

function HotelsSection({ csrfToken }: { csrfToken: string }) {
  const { t } = useTranslation();
  const [nameFilter, setNameFilter] = useState('');
  const name = useDebouncedValue(nameFilter);
  const filtered = name.trim() !== '';
  const hotels = useHotels(filtered ? { name: name.trim() } : {});
  // The owner picker reads its own list, unfiltered: it offers every account,
  // not only the ones a hotel filter happens to match.
  const users = useUsers();
  // The pages, flattened: a table renders rows, not the pages they arrived in.
  const rows = hotels.data?.pages.flatMap((page) => page.rows) ?? [];
  const owners = users.data?.pages.flatMap((page) => page.rows) ?? [];
  const deleteHotel = useDeleteHotel(csrfToken);
  const [editing, setEditing] = useState<HotelWithOwner | null | 'new'>(null);
  const [deleting, setDeleting] = useState<HotelWithOwner | null>(null);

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
        {!filtered && hotels.data && rows.length === 0 && (
          <p className="text-muted-foreground">
            <Translate i18nKey="admin.hotels.empty" />
          </p>
        )}
        {/* The table survives a filter that matches nothing: its box is the only
            way to clear one, so it MUST NOT disappear with the rows. */}
        {(filtered || rows.length > 0) && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <Translate i18nKey="admin.hotels.columns.name" />
                  <ColumnFilter
                    column={t('admin.hotels.columns.name')}
                    value={nameFilter}
                    onChange={setNameFilter}
                  />
                </TableHead>
                {/* No filter: the owner is a relationship, not a column of this
                    table, and /v1/hotels offers no filter for one. */}
                <TableHead>
                  <Translate i18nKey="admin.hotels.columns.owner" />
                </TableHead>
                <TableHead className="text-right">
                  <Translate i18nKey="admin.common.columns.actions" />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-muted-foreground">
                    <Translate i18nKey="admin.common.noMatches" />
                  </TableCell>
                </TableRow>
              )}
              {rows.map((hotel) => (
                <TableRow key={hotel.id}>
                  <TableCell>{hotel.name}</TableCell>
                  <TableCell>{hotel.owner.name}</TableCell>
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
        <LoadMore
          hasMore={hotels.hasNextPage}
          isLoading={hotels.isFetchingNextPage}
          onLoadMore={() => void hotels.fetchNextPage()}
        />
      </CardContent>

      <HotelFormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        hotel={editing === 'new' ? null : editing}
        users={owners}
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
