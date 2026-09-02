import Translate from '@/components/common/Translate';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center">
      <p className="text-muted-foreground text-sm">
        <Translate i18nKey="common.loading" />
      </p>
    </div>
  );
}

export default LoadingScreen;
