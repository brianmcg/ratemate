import { useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ERROR_CODES, NAME_MAX_LENGTH, type Hotel, type HotelBody } from 'schemas';
import { ApiError } from '@/lib/api';
import { useCreateHotel, useUpdateHotel } from '@/lib/admin-api';
import Translate from '@/components/common/Translate';
import OwnerPicker from './OwnerPicker';
import AuthFormField from '@/components/common/AuthFormField';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';

function makeHotelSchema(t: TFunction) {
  return z.object({
    name: z
      .string()
      .trim()
      .min(1, t('admin.hotels.form.validation.nameRequired'))
      .max(NAME_MAX_LENGTH),
    ownerId: z.string().min(1, t('admin.hotels.form.validation.ownerRequired')),
  });
}

type HotelFormValues = z.infer<ReturnType<typeof makeHotelSchema>>;

function errorMessageFor(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.code === ERROR_CODES.USER_NOT_FOUND)
      return t('admin.hotels.form.errors.ownerNotFound');
    if (error.code === ERROR_CODES.HOTEL_ALREADY_OWNED)
      return t('admin.hotels.form.errors.alreadyOwned');
    if (error.status === 400) return t('admin.common.errors.invalidRequest');
  }
  return t('admin.common.errors.generic');
}

type HotelFormProps = {
  hotel: Hotel | null;
  csrfToken: string;
  onDone: () => void;
};

// Remounted (via `key`, in HotelFormDialog below) each time it opens, so its
// state — form values and formError alike — starts fresh with no effect
// needed to reset it.
function HotelForm({ hotel, csrfToken, onDone }: HotelFormProps) {
  const { t } = useTranslation();
  const [formError, setFormError] = useState<string | null>(null);
  const hotelSchema = useMemo(() => makeHotelSchema(t), [t]);
  const createHotel = useCreateHotel(csrfToken);
  const updateHotel = useUpdateHotel(csrfToken);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<HotelFormValues>({
    resolver: zodResolver(hotelSchema),
    // The body names an owner by id, and so does the response, whether or not
    // it embedded the account — so this form never needs the embed.
    defaultValues: { name: hotel?.name ?? '', ownerId: hotel?.ownerId ?? '' },
  });

  const onSubmit = async (values: HotelFormValues) => {
    setFormError(null);
    const body: HotelBody = { name: values.name, ownerId: values.ownerId };

    try {
      if (hotel) {
        await updateHotel.mutateAsync({ id: hotel.id, body });
      } else {
        await createHotel.mutateAsync(body);
      }
      onDone();
    } catch (error) {
      setFormError(errorMessageFor(error, t));
    }
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => void handleSubmit(onSubmit)(event)}
      noValidate
    >
      {formError !== null && (
        <Alert variant="destructive">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
      <AuthFormField
        id="hotel-name"
        type="text"
        autoComplete="off"
        labelKey="admin.hotels.form.nameLabel"
        error={errors.name?.message}
        registration={register('name')}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="hotel-owner">
          <Translate i18nKey="admin.hotels.form.ownerLabel" />
        </Label>
        <Controller
          control={control}
          name="ownerId"
          render={({ field }) => (
            <OwnerPicker
              id="hotel-owner"
              value={field.value}
              onChange={field.onChange}
              currentOwner={hotel?.owner ?? null}
              invalid={errors.ownerId !== undefined}
            />
          )}
        />
        {errors.ownerId && <p className="text-sm text-destructive">{errors.ownerId.message}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          <Translate i18nKey="admin.common.cancel" />
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          <Translate i18nKey={isSubmitting ? 'admin.common.saving' : 'admin.common.save'} />
        </Button>
      </DialogFooter>
    </form>
  );
}

type HotelFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hotel: Hotel | null;
  csrfToken: string;
};

// One dialog for both create and edit: `hotel === null` is create.
function HotelFormDialog({ open, onOpenChange, hotel, csrfToken }: HotelFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Translate
              i18nKey={hotel ? 'admin.hotels.form.editTitle' : 'admin.hotels.form.createTitle'}
            />
          </DialogTitle>
        </DialogHeader>
        {open && (
          <HotelForm
            key={hotel?.id ?? 'new'}
            hotel={hotel}
            csrfToken={csrfToken}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export default HotelFormDialog;
