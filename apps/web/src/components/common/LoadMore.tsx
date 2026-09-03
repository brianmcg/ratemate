import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

type LoadMoreProps = {
  hasMore: boolean;
  isLoading: boolean;
  onLoadMore: () => void;
};

// A real button, not a bare sentinel div: scrolling to it loads the next page,
// and a keyboard user who never scrolls can still reach it. An
// IntersectionObserver rather than a scroll handler, which fires once per
// crossing instead of on every frame.
function LoadMore({ hasMore, isLoading, onLoadMore }: LoadMoreProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const node = ref.current;

    if (!node || !hasMore || isLoading) {
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onLoadMore();
      }
    });

    observer.observe(node);

    return () => observer.disconnect();
  }, [hasMore, isLoading, onLoadMore]);

  if (!hasMore) {
    return null;
  }

  return (
    <div className="flex justify-center pt-4">
      <Button ref={ref} variant="outline" onClick={onLoadMore} disabled={isLoading}>
        {isLoading ? t('common.loading') : t('common.loadMore')}
      </Button>
    </div>
  );
}

export default LoadMore;
