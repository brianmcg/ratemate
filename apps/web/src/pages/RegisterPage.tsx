import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  EMAIL_MAX_LENGTH,
  EMAIL_PATTERN,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from 'schemas';
import { Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useAuth } from '@/lib/auth-context';
import { dashboardPathForRole } from '@/components/common/RequireRole';
import LoadingScreen from '@/components/common/LoadingScreen';
import AuthFormField from '@/components/common/AuthFormField';
import Translate from '@/components/common/Translate';
import { ApiError } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';

function makeRegisterSchema(t: TFunction) {
  return z
    .object({
      name: z.string().trim().min(1, t('register.validation.nameRequired')).max(NAME_MAX_LENGTH),
      // apps/api's own pattern, not zod's opinion of a rule: `.email()` accepted
      // addresses the API answers 400 to. noValidate below leaves type="email"
      // a keyboard hint, so this is the only thing catching one before it posts.
      email: z
        .string()
        .trim()
        .min(1, t('register.validation.emailRequired'))
        .max(EMAIL_MAX_LENGTH)
        .regex(EMAIL_PATTERN, t('register.validation.emailInvalid')),
      password: z
        .string()
        .min(PASSWORD_MIN_LENGTH, t('register.validation.passwordTooShort'))
        .max(PASSWORD_MAX_LENGTH),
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
            <AuthFormField
              id="name"
              type="text"
              autoComplete="name"
              labelKey="register.nameLabel"
              error={errors.name?.message}
              registration={register('name')}
            />
            <AuthFormField
              id="email"
              type="email"
              autoComplete="email"
              labelKey="register.emailLabel"
              error={errors.email?.message}
              registration={register('email')}
            />
            <AuthFormField
              id="password"
              type="password"
              autoComplete="new-password"
              labelKey="register.passwordLabel"
              error={errors.password?.message}
              registration={register('password')}
            />
            <AuthFormField
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              labelKey="register.confirmPasswordLabel"
              error={errors.confirmPassword?.message}
              registration={register('confirmPassword')}
            />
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
