// تخطيط لوحة الأدمن: شريط التبويبات تحت الناف بار الأصلي، وتحته صفحة التبويب المختار (Outlet)
// لإضافة تبويب جديد: أضف سطراً في tabs هنا، وأضف رابطه في app/router.tsx
import { NavLink, Outlet } from 'react-router-dom';
import { useLanguage } from '../../hooks/useLanguage';
import { useAdminSignOut } from './adminUi';
import './dashboard.css';

const tabs: { path: string; en: string; ar: string }[] = [
  { path: '/dashboard', en: 'Places', ar: 'المنشآت' },
  { path: '/dashboard/attractions', en: 'Attractions', ar: 'المعالم' },
  { path: '/dashboard/bookings', en: 'Bookings', ar: 'الحجوزات' },
  { path: '/dashboard/ai', en: 'AI', ar: 'الذكاء الاصطناعي' },
  { path: '/dashboard/visitors', en: 'Visitors', ar: 'الزوار' },
  { path: '/dashboard/log', en: 'Activity log', ar: 'سجل المنصة' },
  { path: '/dashboard/admins', en: 'Admin accounts', ar: 'حسابات الإدارة' },
];

export default function AdminLayout() {
  const { lang, pick } = useLanguage();
  const logout = useAdminSignOut();

  return (
    <section className="dashboard-page page-container" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}>
      {/* الشريط خارج الحاوية حتى يأخذ نفس عرض الناف بار الأصلي */}
      <nav className="admin-nav" aria-label={pick('Admin sections', 'أقسام لوحة الإدارة')}>
        <img className="admin-nav-mark" src="/brand/logo-mark-white.svg" alt="" />
        <div className="admin-nav-links">
          {tabs.map((tab) => (
            // end: تبويب المنشآت لا يبقى مظللاً وأنت في تبويب آخر
            <NavLink key={tab.path} to={tab.path} end className={({ isActive }) => (isActive ? 'is-active' : '')}>
              {pick(tab.en, tab.ar)}
            </NavLink>
          ))}
        </div>
        <button type="button" className="admin-nav-signout" onClick={logout}>
          {pick('Sign out', 'تسجيل الخروج')}
        </button>
      </nav>

      <div className="dashboard-container">
        <Outlet />
      </div>
    </section>
  );
}
