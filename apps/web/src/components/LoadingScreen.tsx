import { useTranslation } from 'react-i18next';

function LoadingScreen() {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <p className="text-muted-foreground text-sm">{t('common.loading')}</p>
    </div>
  );
}

export { LoadingScreen };
