import type { UseFormRegisterReturn } from 'react-hook-form';
import type { ParseKeys } from 'i18next';
import Translate from '@/components/common/Translate';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// Shared label+input+error layout for a single form field, used by the auth
// pages and the admin dialogs alike.
function AuthFormField({
  id,
  type,
  autoComplete,
  labelKey,
  error,
  registration,
}: {
  id: string;
  type: string;
  autoComplete: string;
  labelKey: ParseKeys;
  error?: string;
  registration: UseFormRegisterReturn;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        <Translate i18nKey={labelKey} />
      </Label>
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        aria-invalid={error !== undefined}
        {...registration}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export default AuthFormField;
