import { useTranslation } from 'react-i18next';
import type { ParseKeys, TOptions } from 'i18next';

type TranslateProps = {
  i18nKey: ParseKeys;
  values?: TOptions;
};

// Wraps t() for the common case of rendering a translated string as JSX, so most call sites
// don't need their own `useTranslation()` + `t()` pair. A string value required outside JSX
// (a zod validation message, a state value) still needs the hook directly — see LoginPage.
function Translate({ i18nKey, values }: TranslateProps) {
  const { t } = useTranslation();
  return t(i18nKey, values);
}

export default Translate;
