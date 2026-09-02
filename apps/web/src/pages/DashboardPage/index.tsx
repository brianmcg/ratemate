import RoleLandingPage from './components/RoleLandingPage';
import Translate from '@/components/common/Translate';

function DashboardPage() {
  return <RoleLandingPage title={<Translate i18nKey="dashboard.title" />} />;
}

export default DashboardPage;
