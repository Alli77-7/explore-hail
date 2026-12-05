// نقطة البداية: هنا يتركّب تطبيق React داخل <div id="root"> في index.html
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import Providers from './app/providers';
import { router } from './app/router';
import { registerServiceWorker } from './services/guestAlerts';

import './styles/variables.css';
import './styles/globals.css';
import './styles/animations.css';
import './styles/responsive.css';

// Shows "your turn" notifications from the waiting list, even when the site is closed.
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  </StrictMode>,
);
