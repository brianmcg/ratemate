import { useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { Account } from 'schemas';
import { ApiError } from '@/lib/api';
import {
  useCreateUser,
  useUpdateUser,
  type UserCreateInput,
  type UserUpdateInput,
} from '@/lib/admin-api';
import { Translate } from '@/i18n/Translate';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// A blank password on edit means "leave it unchanged" — only create requires
// one outright, matching apps/api's own PATCH-is-partial contract.
function makeUserSchema(t: TFunction, mode: 'create' | 'edit') {
  const passwordRule = z.string().max(200, t('admin.users.form.validation.passwordTooShort'));

  return z.object({
    email: z.string().trim().min(1, t('admin.users.form.validation.emailRequired')).max(256),
    name: z.string().trim().min(1, t('admin.users.form.validation.nameRequired')).max(256),
    role: z.enum(['user', 'admin']),
    password:
      mode === 'create'
        ? passwordRule.min(8, t('admin.users.form.validation.passwordTooShort'))
        : passwordRule.refine((value) => value.length === 0 || value.length >= 8, {
            message: t('admin.users.form.validation.passwordTooShort'),
          }),
  });
}

type UserFormValues = z.infer<ReturnType<typeof makeUserSchema>>;

function errorMessageFor(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return t('admin.users.form.errors.emailTaken');
    if (error.status === 400) return t('admin.common.errors.invalidRequest');
  }
  return t('admin.common.errors.generic');
}

type UserFormProps = {
  user: Account | null;
  csrfToken: string;
  onDone: () => void;
};

// Remounted (via `key`, in UserFormDialog below) each time it opens, same
// reasoning as HotelForm: fresh state with no reset effect needed.
function UserForm({ user, csrfToken, onDone }: UserFormProps) {
  const { t } = useTranslation();
  const mode = user ? 'edit' : 'create';
  const [formError, setFormError] = useState<string | null>(null);
  const userSchema = useMemo(() => makeUserSchema(t, mode), [t, mode]);
  const createUser = useCreateUser(csrfToken);
  const updateUser = useUpdateUser(csrfToken);
  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UserFormValues>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      email: user?.email ?? '',
      name: user?.name ?? '',
      role: user?.role ?? 'user',
      password: '',
    },
  });

  const onSubmit = async (values: UserFormValues) => {
    setFormError(null);

    try {
      if (user) {
        const body: UserUpdateInput = { email: values.email, name: values.name, role: values.role };
        if (values.password.length > 0) body.password = values.password;
        await updateUser.mutateAsync({ id: user.id, body });
      } else {
        const body: UserCreateInput = { ...values };
        await createUser.mutateAsync(body);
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
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="user-name">
          <Translate i18nKey="admin.users.form.nameLabel" />
        </Label>
        <Input
          id="user-name"
          type="text"
          aria-invalid={errors.name !== undefined}
          {...register('name')}
        />
        {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="user-email">
          <Translate i18nKey="admin.users.form.emailLabel" />
        </Label>
        <Input
          id="user-email"
          type="email"
          aria-invalid={errors.email !== undefined}
          {...register('email')}
        />
        {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="user-role">
          <Translate i18nKey="admin.users.form.roleLabel" />
        </Label>
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="user-role">
                {/* Same base-ui quirk as HotelFormDialog's owner picker: Select.Value
                    renders the raw value unless told how to format it. */}
                <SelectValue>
                  {(value: 'user' | 'admin') => t(`admin.users.roles.${value}`)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="user">{t('admin.users.roles.user')}</SelectItem>
                <SelectItem value="admin">{t('admin.users.roles.admin')}</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="user-password">
          <Translate
            i18nKey={
              mode === 'create'
                ? 'admin.users.form.passwordLabel'
                : 'admin.users.form.newPasswordLabel'
            }
          />
        </Label>
        <Input
          id="user-password"
          type="password"
          autoComplete="new-password"
          aria-invalid={errors.password !== undefined}
          {...register('password')}
        />
        {errors.password && <p className="text-sm text-destructive">{errors.password.message}</p>}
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

type UserFormDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: Account | null;
  csrfToken: string;
};

// One dialog for both create and edit: `user === null` is create.
function UserFormDialog({ open, onOpenChange, user, csrfToken }: UserFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Translate
              i18nKey={user ? 'admin.users.form.editTitle' : 'admin.users.form.createTitle'}
            />
          </DialogTitle>
        </DialogHeader>
        {open && (
          <UserForm
            key={user?.id ?? 'new'}
            user={user}
            csrfToken={csrfToken}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export { UserFormDialog };
