import { BrowserRouter } from 'react-router';
import { AuthProvider } from '@/lib/auth-context';
import { AppRoutes } from '@/AppRoutes';

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
