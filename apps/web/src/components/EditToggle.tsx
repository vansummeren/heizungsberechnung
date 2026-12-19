import { useTranslation } from 'react-i18next';
import { Button } from './ui';
import { Icon } from './graphics';

/** D-30 edit mode switch as an icon: pencil to start, check to finish (D-43). The name stays for screen readers and as tooltip. */
export function EditToggle({ editing, onToggle }: { editing: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const label = editing ? t('house.editDone') : t('house.edit');
  return (
    <Button variant={editing ? 'primary' : 'secondary'} className="w-11 shrink-0 px-0" aria-label={label} title={label} onClick={onToggle}>
      <Icon name={editing ? 'perfect' : 'edit'} className="h-5 w-5" />
    </Button>
  );
}
