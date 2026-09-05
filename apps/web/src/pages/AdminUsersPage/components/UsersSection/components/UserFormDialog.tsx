import { useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  EMAIL_MAX_LENGTH,
  EMAIL_PATTERN,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  ROLES,
  type Account,
  type UserCreateBody,
  type UserUpdateBody,
} from 'schemas';
import { ApiError } from '@/lib/api';
import { useCreateUser, useUpdateUser } from '@/lib/admin-api';
import Translate from '@/components/common/Translate';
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
  const passwordRule = z
    .string()
    .max(PASSWORD_MAX_LENGTH, t('admin.users.form.validation.passwordTooShort'));

  return z.object({
    // apps/api's own pattern, so the dialog refuses exactly what the route would
    // rather than posting it and showing the 400 as a banner.
    email: z
      .string()
      .trim()
      .min(1, t('admin.users.form.validation.emailRequired'))
      .max(EMAIL_MAX_LENGTH)
      .regex(EMAIL_PATTERN, t('admin.users.form.validation.emailInvalid')),
    name: z
      .string()
      .trim()
      .min(1, t('admin.users.form.validation.nameRequired'))
      .max(NAME_MAX_LENGTH),
    role: z.enum(ROLES),
    password:
      mode === 'create'
        ? passwordRule.min(PASSWORD_MIN_LENGTH, t('admin.users.form.validation.passwordTooShort'))
        : passwordRule.refine(
            (value) => value.length === 0 || value.length >= PASSWORD_MIN_LENGTH,
            { message: t('admin.users.form.validation.passwordTooShort') },
          ),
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
        const body: UserUpdateBody = { email: values.email, name: values.name, role: values.role };
        if (values.password.length > 0) body.password = values.password;
        await updateUser.mutateAsync({ id: user.id, body });
      } else {
        const body: UserCreateBody = { ...values };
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
      <AuthFormField
        id="user-name"
        type="text"
        autoComplete="name"
        labelKey="admin.users.form.nameLabel"
        error={errors.name?.message}
        registration={register('name')}
      />
      <AuthFormField
        id="user-email"
        type="email"
        autoComplete="email"
        labelKey="admin.users.form.emailLabel"
        error={errors.email?.message}
        registration={register('email')}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="user-role">
          <Translate i18nKey="admin.users.form.roleLabel" />
        </Label>
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="user-role" className="w-full">
                {/* The stored value, as the table shows it: a role read on one
                    screen and picked on another MUST read the same. */}
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
      <AuthFormField
        id="user-password"
        type="password"
        autoComplete="new-password"
        labelKey={
          mode === 'create' ? 'admin.users.form.passwordLabel' : 'admin.users.form.newPasswordLabel'
        }
        error={errors.password?.message}
        registration={register('password')}
      />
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

export default UserFormDialog;
