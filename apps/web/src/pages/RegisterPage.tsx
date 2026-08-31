import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useAuth } from '@/lib/auth-context';
import { dashboardPathForRole } from '@/components/ProtectedRoute';
import { LoadingScreen } from '@/components/LoadingScreen';
import { Translate } from '@/i18n/Translate';
import { ApiError } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

function makeRegisterSchema(t: TFunction) {
  return z
    .object({
      name: z.string().trim().min(1, t('register.validation.nameRequired')).max(256),
      // Matches apps/api's own registerBodySchema: format 'email', maxLength 256.
      email: z.string().trim().min(1, t('register.validation.emailRequired')).max(256),
      password: z.string().min(8, t('register.validation.passwordTooShort')).max(200),
      confirmPassword: z.string().min(1, t('register.validation.confirmPasswordRequired')),
    })
    .refine((values) => values.password === values.confirmPassword, {
      message: t('register.validation.passwordsDontMatch'),
      path: ['confirmPassword'],
    });
}

type RegisterFormValues = z.infer<ReturnType<typeof makeRegisterSchema>>;

function errorMessageFor(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.status === 400) return t('register.errors.invalidRequest');
    if (error.status === 409) return t('register.errors.emailTaken');
    if (error.status === 429) return t('register.errors.tooManyAttempts');
  }
  return t('register.errors.generic');
}

function RegisterPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const registerSchema = useMemo(() => makeRegisterSchema(t), [t]);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({ resolver: zodResolver(registerSchema) });

  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'authenticated') {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }

  const onSubmit = async (values: RegisterFormValues) => {
    setFormError(null);
    try {
      // Built field by field, not spread, so confirmPassword can never reach the API.
      await auth.register(values.email, values.name, values.password);
    } catch (error) {
      setFormError(errorMessageFor(error, t));
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <Translate i18nKey="register.title" />
          </CardTitle>
        </CardHeader>
        <CardContent>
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
              <Label htmlFor="name">
                <Translate i18nKey="register.nameLabel" />
              </Label>
              <Input
                id="name"
                type="text"
                autoComplete="name"
                aria-invalid={errors.name !== undefined}
                {...register('name')}
              />
              {errors.name && <p className="text-sm text-destructive">{errors.name.message}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="email">
                <Translate i18nKey="register.emailLabel" />
              </Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                aria-invalid={errors.email !== undefined}
                {...register('email')}
              />
              {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">
                <Translate i18nKey="register.passwordLabel" />
              </Label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                aria-invalid={errors.password !== undefined}
                {...register('password')}
              />
              {errors.password && (
                <p className="text-sm text-destructive">{errors.password.message}</p>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirmPassword">
                <Translate i18nKey="register.confirmPasswordLabel" />
              </Label>
              <Input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                aria-invalid={errors.confirmPassword !== undefined}
                {...register('confirmPassword')}
              />
              {errors.confirmPassword && (
                <p className="text-sm text-destructive">{errors.confirmPassword.message}</p>
              )}
            </div>
            <Button type="submit" disabled={isSubmitting}>
              <Translate i18nKey={isSubmitting ? 'register.submitting' : 'register.submit'} />
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default RegisterPage;
