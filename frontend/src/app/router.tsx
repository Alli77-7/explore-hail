// خريطة الصفحات: كل رابط (path) يعرض صفحة معيّنة داخل التصميم العام App
import { createBrowserRouter, Navigate } from 'react-router-dom';
import App from './App';
import HomePage from '../features/home/HomePage';
import AttractionsPage from '../features/attractions/AttractionsPage';
import BookingPage from '../features/booking/BookingPage';
import BookingStatusPage from '../features/bookingStatus/BookingStatusPage';
import TranslationPage from '../features/translation/TranslationPage';
import TripPlannerPage from '../features/tripPlanner/TripPlannerPage';
import LoginPage from '../features/auth/LoginPage';
import ProtectedRoute from '../features/auth/ProtectedRoute';
import AdminLayout from '../features/dashboard/AdminLayout';
import DashboardPage from '../features/dashboard/DashboardPage';
import AdminAccountsPage from '../features/dashboard/AdminAccountsPage';
import AdminAttractionsPage from '../features/dashboard/AdminAttractionsPage';
import AdminBookingsPage from '../features/dashboard/AdminBookingsPage';
import AdminLogPage from '../features/dashboard/AdminLogPage';
import AdminAiPage from '../features/dashboard/AdminAiPage';
import AdminVisitorsPage from '../features/dashboard/AdminVisitorsPage';
import RestaurantQueuePage from '../features/restaurant/RestaurantQueuePage';
import HotelDashboardPage, { BookingRequestsPage } from '../features/hotel/HotelDashboardPage';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <App />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'attractions', element: <AttractionsPage /> },
      { path: 'booking', element: <BookingPage /> },
      { path: 'booking-status', element: <BookingStatusPage /> },
      { path: 'translation', element: <TranslationPage /> },
      { path: 'trip-planner', element: <TripPlannerPage /> },
      { path: 'login', element: <LoginPage /> },
      {
        element: <ProtectedRoute role="admin" />,
        children: [
          {
            // لوحة الأدمن: AdminLayout يعرض شريط التبويبات، وكل تبويب رابط تحته
            path: 'dashboard',
            element: <AdminLayout />,
            children: [
              { index: true, element: <DashboardPage /> },
              { path: 'attractions', element: <AdminAttractionsPage /> },
              { path: 'bookings', element: <AdminBookingsPage /> },
              { path: 'ai', element: <AdminAiPage /> },
              { path: 'visitors', element: <AdminVisitorsPage /> },
              { path: 'log', element: <AdminLogPage /> },
              { path: 'admins', element: <AdminAccountsPage /> },
            ],
          },
        ],
      },
      {
        element: <ProtectedRoute role="restaurant" />,
        children: [{ path: 'restaurant-queue', element: <RestaurantQueuePage /> }],
      },
      {
        // Cafes, tours, reserves and trip cars: booking requests with a date, not a queue.
        element: <ProtectedRoute role="provider" />,
        children: [{ path: 'provider-bookings', element: <BookingRequestsPage kind="service" /> }],
      },
      {
        element: <ProtectedRoute role="hotel" />,
        children: [{ path: 'hotel-dashboard', element: <HotelDashboardPage /> }],
      },
      // أي رابط غير معروف يرجع للرئيسية
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
