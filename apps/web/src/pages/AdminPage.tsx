import { useTranslation } from 'react-i18next';
import { RoleLandingPage } from '@/components/RoleLandingPage';

function AdminPage() {
  const { t } = useTranslation();
  return <RoleLandingPage title={t('admin.title')} />;
}

export default AdminPage;
