import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { TableHead } from '@/components/ui/table';

type FilterableHeadProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

// The whole cell, not just the box: `TableHead` is `h-10 whitespace-nowrap`, so
// a box added beside it would sit on the heading's line and spill over the
// column to its right. The height and the wrapping are overridden here, once,
// rather than at every call site that could get it half right.
function FilterableHead({ label, value, onChange }: FilterableHeadProps) {
  const { t } = useTranslation();

  return (
    <TableHead className="h-auto py-2 align-top whitespace-normal">
      <div className="flex flex-col gap-1">
        <span>{label}</span>
        {/* The heading above is not a `label` element, so the box carries its
            own accessible name rather than leaving a screen reader an
            unlabelled field. */}
        <Input
          aria-label={t('admin.common.filterBy', { column: label })}
          placeholder={t('admin.common.searchPlaceholder')}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-8 w-full"
        />
      </div>
    </TableHead>
  );
}

export default FilterableHead;
