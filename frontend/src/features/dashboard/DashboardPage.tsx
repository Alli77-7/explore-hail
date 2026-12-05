import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  AdminRequestError,
  createAdminProvider,
  createAdminService,
  deleteAdminProvider,
  getAdminProviders,
  syncAdminRatings,
  linkProviderToGoogle,
  updateAdminProvider,
  uploadProviderImage,
  type AdminProvider,
} from "../../services/admin";
import { signOut } from "../../services/auth";
import { useLanguage } from "../../hooks/useLanguage";
import ImagePicker, { validateImage } from "./ImagePicker";
import "./dashboard.css";

const categoryNames: Record<string, [string, string]> = {
  hotel: ["Hotel", "فندق"],
  restaurant: ["Restaurant", "مطعم"],
  cafe: ["Cafe", "مقهى"],
  tour: ["Tour", "جولة"],
  cars: ["Trip cars and gear", "سيارات وتجهيز رحلات"],
};

const emptyService = { businessName: "", nameAr: "", category: "tour", contact: "", location: "", price: "", googleMapsUrl: "", image: null as File | null };
const emptyAccount = { username: "", password: "", businessName: "", nameAr: "", category: "hotel", contact: "", location: "", price: "", googleMapsUrl: "", linkProviderId: "" };
type ServiceForm = typeof emptyService;
type AccountForm = typeof emptyAccount;
type Tab = "service" | "account";
type Notice = { kind: "error" | "success"; text: string } | null;

const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="field admin-field">
      <span>
        {label}
        {required && <b aria-hidden="true"> *</b>}
        {hint && <small> {hint}</small>}
      </span>
      {children}
    </label>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const { lang, pick } = useLanguage();
  const categoryName = (key: string) => (categoryNames[key] ? pick(categoryNames[key][0], categoryNames[key][1]) : key);
  const categoryOptions = Object.keys(categoryNames).map((value) => (
    <option key={value} value={value}>
      {categoryName(value)}
    </option>
  ));
  // The establishment's name in the page language.
  const nameOf = (provider: AdminProvider) => pick(provider.business_name, provider.name_ar || "");
  const editorRef = useRef<HTMLElement>(null);
  const [providers, setProviders] = useState<AdminProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("service");
  const [serviceForm, setServiceForm] = useState<ServiceForm>(emptyService);
  const [accountForm, setAccountForm] = useState<AccountForm>(emptyAccount);
  const [editing, setEditing] = useState<AdminProvider | null>(null);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingId, setUploadingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [syncingRatings, setSyncingRatings] = useState(false);
  const [linkingId, setLinkingId] = useState<number | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const logout = useCallback(() => {
    signOut();
    navigate("/login", { replace: true });
  }, [navigate]);

  const load = useCallback(async () => {
    try {
      setProviders(await getAdminProviders());
    } catch (loadError) {
      // An expired or invalid session can't load anything: send the admin back to sign in.
      if (loadError instanceof AdminRequestError && (loadError.status === 401 || loadError.status === 403)) {
        logout();
        return;
      }
      setNotice({ kind: "error", text: pick("Could not load the establishments", "تعذر تحميل المنشآت") });
    } finally {
      setLoading(false);
    }
  }, [logout, pick]);

  useEffect(() => {
    load();
  }, [load]);

  // Success messages fade on their own; errors stay until the next action.
  useEffect(() => {
    if (notice?.kind !== "success") return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const fail = (text: string) => setNotice({ kind: "error", text });
  const succeed = (text: string) => setNotice({ kind: "success", text });

  const updateService = <K extends keyof ServiceForm>(key: K, value: ServiceForm[K]) => setServiceForm((current) => ({ ...current, [key]: value }));
  const updateAccount = <K extends keyof AccountForm>(key: K, value: AccountForm[K]) => setAccountForm((current) => ({ ...current, [key]: value }));

  const resetAccount = () => {
    setAccountForm(emptyAccount);
    setEditing(null);
    setShowPassword(false);
  };

  const switchTab = (next: Tab) => {
    if (editing) resetAccount();
    setTab(next);
    setNotice(null);
  };

  const editProvider = (provider: AdminProvider) => {
    setEditing(provider);
    setTab("account");
    setNotice(null);
    setShowPassword(false);
    setAccountForm({
      username: provider.username || "",
      password: "",
      businessName: provider.business_name,
      nameAr: provider.name_ar || provider.business_name,
      category: provider.category,
      contact: provider.contact_info || "",
      location: provider.location || "",
      price: provider.price_range || "",
      googleMapsUrl: provider.google_maps_url || "",
      linkProviderId: "",
    });
    editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const addService = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);
    const { image, ...payload } = serviceForm;
    if (!image) {
      fail(pick("Choose a picture for the establishment first", "اختر صورة للمنشأة قبل الإضافة"));
      return;
    }
    setBusy(true);
    try {
      const created = await createAdminService(payload);
      try {
        await uploadProviderImage(created.id, image);
      } catch (uploadError) {
        // Don't leave an establishment without its picture in the public catalog.
        await deleteAdminProvider(created.id).catch(() => undefined);
        throw uploadError;
      }
      setServiceForm(emptyService);
      succeed(pick(`"${payload.businessName}" was added to the services page.`, `تمت إضافة «${payload.nameAr}» إلى صفحة الخدمات.`));
      await load();
    } catch (submitError) {
      fail(errorText(submitError, pick("Could not add the establishment", "تعذر إضافة المنشأة")));
    } finally {
      setBusy(false);
    }
  };

  const saveAccount = async (event: FormEvent) => {
    event.preventDefault();
    setNotice(null);
    const { linkProviderId, username, password, ...details } = accountForm;
    setBusy(true);
    try {
      if (editing) {
        await updateAdminProvider(editing.id, {
          ...details,
          fullName: details.businessName,
          ...(editing.username && password ? { password } : {}),
        });
        succeed(pick("Changes saved.", "تم حفظ التعديلات."));
      } else {
        await createAdminProvider({
          ...details,
          username,
          password,
          fullName: details.businessName,
          ...(linkProviderId ? { linkProviderId } : {}),
        });
        succeed(linkProviderId ? pick("Account created and linked. The establishment now receives bookings.", "تم إنشاء الحساب وربطه بالمنشأة، وستصلها الحجوزات الآن.") : pick("Account created. The establishment can sign in now.", "تم إنشاء حساب المنشأة، ويمكنها تسجيل الدخول الآن."));
      }
      resetAccount();
      await load();
    } catch (submitError) {
      fail(errorText(submitError, pick("Could not save the account", "تعذر حفظ حساب المنشأة")));
    } finally {
      setBusy(false);
    }
  };

  const syncRatings = async () => {
    setNotice(null);
    setSyncingRatings(true);
    try {
      const result = await syncAdminRatings();
      if (result.skipped) fail(pick("Could not update the ratings: the service is not set up on the server.", "تعذر تحديث التقييمات: الخدمة غير مهيأة على السيرفر."));
      else succeed(pick(`Updated ${result.synced} ratings from Google.`, `تم تحديث ${result.synced} تقييم من Google.`));
      await load();
    } catch (syncError) {
      fail(errorText(syncError, pick("Could not update the ratings", "تعذر تحديث التقييمات")));
    } finally {
      setSyncingRatings(false);
    }
  };

  const linkGoogle = async (provider: AdminProvider) => {
    setNotice(null);
    setLinkingId(provider.id);
    try {
      const result = await linkProviderToGoogle(provider.id);
      succeed(pick(
        `"${provider.business_name}" is linked to Google Maps${result.rating ? ` (rating ${result.rating} ★ from ${result.count ?? 0} reviews)` : ""}.`,
        `تم ربط «${provider.name_ar || provider.business_name}» بقوقل ماب${result.rating ? ` — التقييم ${result.rating} ★ من ${result.count ?? 0} مراجعة` : ""}.`,
      ));
      await load();
    } catch (linkError) {
      fail(errorText(linkError, pick("Could not link to Google Maps", "تعذر الربط بقوقل ماب")));
    } finally {
      setLinkingId(null);
    }
  };

  const uploadImage = async (providerId: number, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = validateImage(file);
    if (problem) {
      fail(problem);
      return;
    }
    setNotice(null);
    setUploadingId(providerId);
    try {
      await uploadProviderImage(providerId, file);
      succeed(pick("Picture updated.", "تم تحديث صورة المنشأة."));
      await load();
    } catch (uploadError) {
      fail(errorText(uploadError, pick("Could not upload the picture", "تعذر رفع الصورة")));
    } finally {
      setUploadingId(null);
    }
  };

  const removeProvider = async (provider: AdminProvider) => {
    const name = nameOf(provider);
    const warning = provider.username
      ? pick(`"${name}", the sign-in account @${provider.username} and all its bookings will be deleted for good.\nAre you sure?`, `سيتم حذف «${name}» وحساب الدخول @${provider.username} وجميع حجوزاتها نهائيًا.\nهل أنت متأكد؟`)
      : pick(`"${name}" and all its bookings will be deleted for good.\nAre you sure?`, `سيتم حذف «${name}» وجميع حجوزاتها نهائيًا.\nهل أنت متأكد؟`);
    if (!window.confirm(warning)) return;
    setNotice(null);
    setDeletingId(provider.id);
    try {
      await deleteAdminProvider(provider.id);
      if (editing?.id === provider.id) resetAccount();
      succeed(pick(`"${name}" was deleted.`, `تم حذف «${name}».`));
      await load();
    } catch (deleteError) {
      fail(errorText(deleteError, pick("Could not delete the establishment", "تعذر حذف المنشأة")));
    } finally {
      setDeletingId(null);
    }
  };

  const term = search.trim().toLowerCase();
  const filtered = providers.filter(
    (item) =>
      (categoryFilter === "all" || item.category === categoryFilter) &&
      [item.business_name, item.name_ar, item.username, ...(categoryNames[item.category] || [])].filter(Boolean).join(" ").toLowerCase().includes(term),
  );
  const isEditing = editing !== null;
  const linking = !isEditing && accountForm.linkProviderId !== "";
  const publicProviders = providers.filter((item) => !item.username);
  const countBy = (...categories: string[]) => providers.filter((item) => categories.includes(item.category)).length;
  const usedCategories = Object.keys(categoryNames).filter((key) => providers.some((item) => item.category === key));

  return (
    <section className="dashboard-page page-container" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      <div className="dashboard-container">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">Explore Hail · {pick("Admin", "لوحة الإدارة")}</p>
            <h1>{pick("Establishments", "إدارة المنشآت")}</h1>
            <p>{pick("Add places for visitors, create sign-in accounts, and update pictures and details in one place.", "أضف المنشآت للزوار، وأنشئ حسابات الدخول، وحدّث الصور والبيانات من مكان واحد.")}</p>
          </div>
          <div className="dashboard-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={syncRatings} disabled={syncingRatings}>
              {syncingRatings ? <span className="admin-spinner" aria-hidden="true" /> : "★"} {syncingRatings ? pick("Updating...", "جارٍ التحديث...") : pick("Update Google ratings", "تحديث تقييمات Google")}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
              {pick("Sign out", "تسجيل الخروج")}
            </button>
          </div>
        </header>

        <div className="dashboard-grid">
          <article className="dashboard-card dashboard-card-primary">
            <span>{pick("All establishments", "إجمالي المنشآت")}</span>
            <strong>{providers.length}</strong>
            <small>{pick("Shown on the services page", "ظاهرة في صفحة الخدمات")}</small>
          </article>
          <article className="dashboard-card">
            <span>{pick("With a sign-in account", "لها حساب دخول")}</span>
            <strong>{providers.length - publicProviders.length}</strong>
            <small>{pick("Receive bookings directly", "تستقبل الحجوزات مباشرة")}</small>
          </article>
          <article className="dashboard-card">
            <span>{pick("Hotels", "الفنادق")}</span>
            <strong>{countBy("hotel")}</strong>
            <small>{pick("Places to stay", "منشآت فندقية")}</small>
          </article>
          <article className="dashboard-card">
            <span>{pick("Restaurants and cafes", "المطاعم والمقاهي")}</span>
            <strong>{countBy("restaurant", "cafe")}</strong>
            <small>{pick("Food and drink", "منشآت ضيافة")}</small>
          </article>
        </div>

        {notice && (
          <div className={`admin-notice is-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            <span aria-hidden="true">{notice.kind === "error" ? "!" : "✓"}</span>
            <p>{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} aria-label={pick("Close", "إغلاق")}>
              ×
            </button>
          </div>
        )}

        <section className="dashboard-panel admin-editor" ref={editorRef}>
          {isEditing ? (
            <div className="admin-editor-heading">
              <img className="admin-editor-thumb" src={editing.image_url || "/uploads/services/default.svg"} alt="" />
              <div>
                <p className="dashboard-eyebrow">{pick("Edit establishment", "تعديل منشأة")}</p>
                <h2>{nameOf(editing)}</h2>
                <p>{editing.username ? `${pick("Sign-in account", "حساب الدخول")}: @${editing.username}` : pick("Public establishment without a sign-in account", "منشأة عامة بدون حساب دخول")}</p>
              </div>
            </div>
          ) : (
            <div className="admin-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "service"} className={tab === "service" ? "is-active" : ""} onClick={() => switchTab("service")}>
                <strong>{pick("Add a place for visitors", "إضافة منشأة للزوار")}</strong>
                <small>{pick("Shown on the services page, no sign-in account", "تظهر في صفحة الخدمات بدون حساب دخول")}</small>
              </button>
              <button type="button" role="tab" aria-selected={tab === "account"} className={tab === "account" ? "is-active" : ""} onClick={() => switchTab("account")}>
                <strong>{pick("Sign-in account for a place", "حساب دخول لمنشأة")}</strong>
                <small>{pick("So the place can receive and manage bookings", "لتستقبل المنشأة الحجوزات وتديرها")}</small>
              </button>
            </div>
          )}

          {tab === "service" && !isEditing ? (
            <form onSubmit={addService} className="admin-provider-form admin-service-form">
              <ImagePicker value={serviceForm.image} onChange={(file) => updateService("image", file)} onError={fail} required disabled={busy} />
              <div className="admin-form-grid">
                <Field label={pick("Arabic name", "اسم المنشأة بالعربية")} required>
                  <input className="input" placeholder={pick("e.g. فندق أجا", "مثال: فندق أجا")} value={serviceForm.nameAr} onChange={(e) => updateService("nameAr", e.target.value)} required />
                </Field>
                <Field label={pick("English name", "اسم المنشأة بالإنجليزية")} required>
                  <input className="input" dir="ltr" placeholder="Aja Hotel" value={serviceForm.businessName} onChange={(e) => updateService("businessName", e.target.value)} required />
                </Field>
                <Field label={pick("Type", "نوع المنشأة")} required>
                  <select className="input" value={serviceForm.category} onChange={(e) => updateService("category", e.target.value)}>
                    {categoryOptions}
                  </select>
                </Field>
                {/* Only hotels show a contact number to visitors. */}
                {serviceForm.category === "hotel" && (
                  <Field label={pick("Contact number", "رقم التواصل")} hint={pick("(optional, shown to visitors)", "(اختياري، يظهر للزوار)")}>
                    <input className="input" type="tel" dir="ltr" placeholder="05xxxxxxxx" value={serviceForm.contact} onChange={(e) => updateService("contact", e.target.value)} />
                  </Field>
                )}
                <Field label={pick("Location", "الموقع")} hint={pick("(optional)", "(اختياري)")}>
                  <input className="input" placeholder={pick("e.g. Hail, Al Naqrah", "مثال: حائل، حي النقرة")} value={serviceForm.location} onChange={(e) => updateService("location", e.target.value)} />
                </Field>
                <Field label={pick("Price or price range", "السعر أو النطاق السعري")} hint={pick("(optional)", "(اختياري)")}>
                  <input className="input" placeholder={pick("e.g. 250 - 400 SAR", "مثال: 250 - 400 ريال")} value={serviceForm.price} onChange={(e) => updateService("price", e.target.value)} />
                </Field>
                <Field label={pick("Google Maps link", "رابط قوقل ماب")} hint={pick("(optional, links the rating automatically)", "(اختياري، يربط التقييم تلقائيًا)")}>
                  <input className="input" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/..." value={serviceForm.googleMapsUrl} onChange={(e) => updateService("googleMapsUrl", e.target.value)} />
                </Field>
              </div>
              <div className="admin-form-footer">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy && <span className="admin-spinner" aria-hidden="true" />}
                  {busy ? pick("Adding...", "جارٍ الإضافة...") : pick("Add establishment", "إضافة المنشأة")}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={saveAccount} className="admin-provider-form">
              {!isEditing && publicProviders.length > 0 && (
                <Field label={pick("Link the account to an existing place", "ربط الحساب بمنشأة موجودة")} hint={pick("(optional)", "(اختياري)")}>
                  <select
                    className="input"
                    value={accountForm.linkProviderId}
                    onChange={(e) => {
                      const selected = publicProviders.find((item) => String(item.id) === e.target.value);
                      setAccountForm((current) => ({
                        ...current,
                        linkProviderId: e.target.value,
                        businessName: selected?.business_name ?? "",
                        nameAr: selected?.name_ar ?? "",
                        category: selected?.category ?? current.category,
                      }));
                    }}
                  >
                    <option value="">— {pick("New establishment", "منشأة جديدة")} —</option>
                    {publicProviders.map((item) => (
                      <option key={item.id} value={item.id}>
                        {nameOf(item)} · {categoryName(item.category)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <div className="admin-form-grid">
                {(!isEditing || editing.username) && (
                  <>
                    <Field label={pick("Username", "اسم المستخدم")} required={!isEditing} hint={isEditing ? pick("(can't be changed)", "(لا يمكن تغييره)") : undefined}>
                      <input
                        className="input"
                        dir="ltr"
                        autoComplete="off"
                        placeholder="aja-hotel"
                        value={accountForm.username}
                        onChange={(e) => updateAccount("username", e.target.value.replace(/\s+/g, ""))}
                        required={!isEditing}
                        disabled={isEditing}
                      />
                    </Field>
                    <Field label={isEditing ? pick("New password", "كلمة مرور جديدة") : pick("Password", "كلمة المرور")} required={!isEditing} hint={isEditing ? pick("(leave empty to keep the current one)", "(اتركها فارغة للإبقاء على الحالية)") : pick("(at least 8 characters)", "(8 أحرف على الأقل)")}>
                      <div className="admin-password">
                        <input
                          className="input"
                          dir="ltr"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={8}
                          value={accountForm.password}
                          onChange={(e) => updateAccount("password", e.target.value)}
                          required={!isEditing}
                        />
                        <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? pick("Hide password", "إخفاء كلمة المرور") : pick("Show password", "إظهار كلمة المرور")}>
                          {showPassword ? pick("Hide", "إخفاء") : pick("Show", "إظهار")}
                        </button>
                      </div>
                    </Field>
                  </>
                )}
                {!linking && (
                  <>
                    <Field label={pick("Arabic name", "اسم المنشأة بالعربية")} required>
                      <input className="input" value={accountForm.nameAr} onChange={(e) => updateAccount("nameAr", e.target.value)} required />
                    </Field>
                    <Field label={pick("English name", "اسم المنشأة بالإنجليزية")} required>
                      <input className="input" dir="ltr" value={accountForm.businessName} onChange={(e) => updateAccount("businessName", e.target.value)} required />
                    </Field>
                    <Field label={pick("Type", "نوع المنشأة")} required>
                      <select className="input" value={accountForm.category} onChange={(e) => updateAccount("category", e.target.value)}>
                        {categoryOptions}
                      </select>
                    </Field>
                    {accountForm.category === "hotel" && (
                      <Field label={pick("Contact number", "رقم التواصل")} hint={pick("(optional, shown to visitors)", "(اختياري، يظهر للزوار)")}>
                        <input className="input" type="tel" dir="ltr" value={accountForm.contact} onChange={(e) => updateAccount("contact", e.target.value)} />
                      </Field>
                    )}
                    <Field label={pick("Location", "الموقع")} hint={pick("(optional)", "(اختياري)")}>
                      <input className="input" value={accountForm.location} onChange={(e) => updateAccount("location", e.target.value)} />
                    </Field>
                    <Field label={pick("Price or price range", "السعر أو النطاق السعري")} hint={pick("(optional)", "(اختياري)")}>
                      <input className="input" value={accountForm.price} onChange={(e) => updateAccount("price", e.target.value)} />
                    </Field>
                    <Field label={pick("Google Maps link", "رابط قوقل ماب")} hint={pick("(optional, links the rating automatically)", "(اختياري، يربط التقييم تلقائيًا)")}>
                      <input className="input" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/..." value={accountForm.googleMapsUrl} onChange={(e) => updateAccount("googleMapsUrl", e.target.value)} />
                    </Field>
                  </>
                )}
              </div>
              <div className="admin-form-footer">
                {isEditing && (
                  <button className="btn btn-ghost" type="button" onClick={resetAccount} disabled={busy}>
                    {pick("Cancel", "إلغاء")}
                  </button>
                )}
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy && <span className="admin-spinner" aria-hidden="true" />}
                  {busy ? pick("Saving...", "جارٍ الحفظ...") : isEditing ? pick("Save changes", "حفظ التعديلات") : linking ? pick("Create and link account", "إنشاء الحساب وربطه") : pick("Create account", "إنشاء الحساب")}
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="dashboard-panel admin-provider-list">
          <div className="admin-list-heading">
            <div>
              <p className="dashboard-eyebrow">{pick("Published", "المنشآت المنشورة")}</p>
              <h2>
                {pick("Establishments and services", "المنشآت والخدمات")} <span className="admin-count">{filtered.length}</span>
              </h2>
            </div>
            <input className="input admin-search" type="search" placeholder={pick("Search by name or username...", "ابحث بالاسم أو اسم المستخدم...")} value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {usedCategories.length > 1 && (
            <div className="admin-chips" role="group" aria-label={pick("Filter by type", "تصفية حسب النوع")}>
              {["all", ...usedCategories].map((key) => (
                <button key={key} type="button" className={categoryFilter === key ? "is-active" : ""} onClick={() => setCategoryFilter(key)}>
                  {key === "all" ? pick("All", "الكل") : categoryName(key)}
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div className="admin-skeletons" aria-label={pick("Loading", "جارٍ التحميل")}>
              {[0, 1, 2].map((key) => (
                <div key={key} className="admin-skeleton" />
              ))}
            </div>
          )}
          {!loading && filtered.length === 0 && (
            <div className="admin-empty">
              <strong>{providers.length ? pick("No matching results", "لا توجد نتائج مطابقة") : pick("No establishments yet", "لا توجد منشآت بعد")}</strong>
              <p>{providers.length ? pick("Try another search or type.", "جرّب كلمة بحث أخرى أو نوعًا آخر.") : pick("Start by adding the first one with the form above.", "ابدأ بإضافة أول منشأة من النموذج أعلاه.")}</p>
            </div>
          )}

          <div className="admin-rows">
            {filtered.map((item) => (
              <article className={`admin-provider-row${editing?.id === item.id ? " is-editing" : ""}`} key={item.id}>
                <label className={`admin-thumb${uploadingId === item.id ? " is-uploading" : ""}`} title={pick("Change picture", "تغيير الصورة")}>
                  <img src={item.image_url || "/uploads/services/default.svg"} alt={nameOf(item)} loading="lazy" />
                  <span>{uploadingId === item.id ? <span className="admin-spinner" aria-hidden="true" /> : pick("Change", "تغيير")}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadImage(item.id, event)} disabled={uploadingId !== null} />
                </label>
                <div className="admin-provider-info">
                  <strong>{nameOf(item)}</strong>
                  <span>{lang === "ar" ? item.business_name : item.name_ar}</span>
                  <div className="admin-badges">
                    <span className="admin-badge">{categoryName(item.category)}</span>
                    {item.username ? <span className="admin-badge is-account">@{item.username}</span> : <span className="admin-badge is-muted">{pick("No sign-in account", "بدون حساب دخول")}</span>}
                    {item.google_place_id
                      ? <span className="admin-badge is-google" title={pick("Linked to Google Maps: the rating updates on its own", "مربوطة بقوقل ماب: التقييم يتحدث تلقائيًا")}>{pick("Google Maps", "قوقل ماب")} ✓{item.google_rating_count ? ` · ${item.google_rating_count} ${pick("reviews", "مراجعة")}` : ""}</span>
                      : <span className="admin-badge is-muted">{pick("Not linked to Google Maps", "غير مربوطة بقوقل ماب")}</span>}
                  </div>
                </div>
                <div className="admin-provider-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => editProvider(item)}>
                    {pick("Edit", "تعديل")}
                  </button>
                  {!item.google_place_id && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => linkGoogle(item)} disabled={linkingId !== null}>
                      {linkingId === item.id ? pick("Linking...", "جارٍ الربط...") : pick("Link to Google Maps", "اربط بقوقل ماب")}
                    </button>
                  )}
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => removeProvider(item)} disabled={deletingId === item.id}>
                    {deletingId === item.id ? pick("Deleting...", "جارٍ الحذف...") : pick("Delete", "حذف")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}
