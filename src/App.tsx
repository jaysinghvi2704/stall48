import { useEffect, useState } from 'react';
import { CustomerOrderingView } from './components/CustomerOrderingView.tsx';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';

function getRouteFromLocation(): 'customer' | 'admin' {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path.startsWith('/admin') || hash.startsWith('#/admin')) {
    return 'admin';
  }
  return 'customer';
}

export default function App() {
  const [route, setRoute] = useState<'customer' | 'admin'>(() => getRouteFromLocation());

  useEffect(() => {
    const syncRoute = () => setRoute(getRouteFromLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  function navigateTo(next: 'customer' | 'admin') {
    const targetPath = next === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(next);
    window.scrollTo({ top: 0 });
  }

  if (route === 'admin') {
    return <AdminDashboardView onBackToCustomer={() => navigateTo('customer')} />;
  }

  return <CustomerOrderingView onOpenAdmin={() => navigateTo('admin')} />;
}
