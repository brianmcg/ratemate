import { useNavigate } from 'react-router';
import { useAuth } from '@/lib/auth-context';
import Translate from '@/components/common/Translate';
import { buttonVariants } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// Unreachable outside AppShell, which RequireAuth already guarantees authenticated.
function Header() {
  const auth = useAuth();
  const navigate = useNavigate();

  if (auth.status !== 'authenticated') return null;

  const handleLogout = async () => {
    await auth.logout();
    void navigate('/login');
  };

  return (
    <header className="flex items-center justify-between border-b px-4 py-3">
      <span className="font-semibold">
        <Translate i18nKey="common.appName" />
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger className={buttonVariants({ variant: 'ghost' })}>
          {auth.session.name}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => void handleLogout()}>
            <Translate i18nKey="common.logOut" />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

export default Header;
