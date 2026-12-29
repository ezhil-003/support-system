import { createRoot } from 'react-dom/client';
import { RouterProvider } from '@tanstack/react-router';
import { getRouter } from './router';

const router = getRouter();

// Fetch the first page's code now, next to the session check. The router would
// only ask for it after the check has finished.
const [matchedRoutes] = router.getMatchedRoutes(router.latestLocation.pathname);
for (const route of matchedRoutes) {
  router.loadRouteChunk(route)?.catch(() => undefined);
}

createRoot(document.getElementById('app')!).render(
  <RouterProvider router={router} />,
);
