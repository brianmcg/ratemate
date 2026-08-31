import { RoleLandingPage } from '@/components/RoleLandingPage';
import { Translate } from '@/i18n/Translate';

function AdminPage() {
  return <RoleLandingPage title={<Translate i18nKey="admin.title" />} />;
}

export default AdminPage;
