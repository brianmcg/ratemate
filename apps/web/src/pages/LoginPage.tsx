import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, Navigate } from 'react-router';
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

function makeLoginSchema(t: TFunction) {
  return z.object({
    // Matches apps/api's own loginBodySchema: maxLength only, no format check —
    // login MUST NOT reject a credential that register would have accepted.
    email: z.string().trim().min(1, t('login.validation.emailRequired')).max(256),
    password: z.string().min(1, t('login.validation.passwordRequired')).max(200),
  });
}

type LoginFormValues = z.infer<ReturnType<typeof makeLoginSchema>>;

function errorMessageFor(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return t('login.errors.invalidCredentials');
    if (error.status === 429) return t('login.errors.tooManyAttempts');
  }
  return t('login.errors.generic');
}

function LoginPage() {
  const { t } = useTranslation();
  const auth = useAuth();
  const [formError, setFormError] = useState<string | null>(null);
  const loginSchema = useMemo(() => makeLoginSchema(t), [t]);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });

  if (auth.status === 'loading') return <LoadingScreen />;
  if (auth.status === 'authenticated') {
    return <Navigate to={dashboardPathForRole(auth.session.role)} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setFormError(null);
    try {
      await auth.login(values.email, values.password);
    } catch (error) {
      setFormError(errorMessageFor(error, t));
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <Translate i18nKey="login.title" />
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
              <Label htmlFor="email">
                <Translate i18nKey="login.emailLabel" />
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
                <Translate i18nKey="login.passwordLabel" />
              </Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                aria-invalid={errors.password !== undefined}
                {...register('password')}
              />
              {errors.password && (
                <p className="text-sm text-destructive">{errors.password.message}</p>
              )}
            </div>
            <Button type="submit" disabled={isSubmitting}>
              <Translate i18nKey={isSubmitting ? 'login.submitting' : 'login.submit'} />
            </Button>
          </form>
          <p className="mt-4 text-center text-sm">
            <Link to="/register" className="underline">
              <Translate i18nKey="login.createAccountPrompt" />
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default LoginPage;
