import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';

type ColumnFilterProps = {
  column: string;
  value: string;
  onChange: (value: string) => void;
};

// Sits under a column heading. The heading is the visible label, so the box
// carries its own accessible name rather than leaving a screen reader with an
// unlabelled field.
function ColumnFilter({ column, value, onChange }: ColumnFilterProps) {
  const { t } = useTranslation();

  return (
    <Input
      aria-label={t('admin.common.filterBy', { column })}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="mt-1 h-8"
    />
  );
}

export default ColumnFilter;
