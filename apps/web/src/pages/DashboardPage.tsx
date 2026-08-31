import { useTranslation } from 'react-i18next';
import { RoleLandingPage } from '@/components/RoleLandingPage';

function DashboardPage() {
  const { t } = useTranslation();
  return <RoleLandingPage title={t('dashboard.title')} />;
}

export default DashboardPage;
