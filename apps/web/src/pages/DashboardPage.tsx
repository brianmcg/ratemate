import { RoleLandingPage } from '@/components/RoleLandingPage';
import { Translate } from '@/i18n/Translate';

function DashboardPage() {
  return <RoleLandingPage title={<Translate i18nKey="dashboard.title" />} />;
}

export default DashboardPage;
