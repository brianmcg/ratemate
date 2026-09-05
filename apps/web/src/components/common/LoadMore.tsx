import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useOnVisible } from '@/lib/use-on-visible';
import { Button } from '@/components/ui/button';

type LoadMoreProps = {
  hasMore: boolean;
  isLoading: boolean;
  onLoadMore: () => void;
};

// A real button, not a bare sentinel div: scrolling to it loads the next page,
// and a keyboard user who never scrolls can still reach it.
function LoadMore({ hasMore, isLoading, onLoadMore }: LoadMoreProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLButtonElement>(null);

  useOnVisible(ref, hasMore && !isLoading, onLoadMore);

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
