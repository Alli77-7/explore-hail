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
import ImagePicker, { validateImage } from "./ImagePicker";
import "./dashboard.css";

const categoryNames: Record<string, string> = {
  hotel: "فندق",
  restaurant: "مطعم",
  cafe: "مقهى",
  tour: "جولة",
  cars: "سيارات وتجهيز رحلات",
};
const categoryOptions = Object.entries(categoryNames).map(([value, label]) => (
  <option key={value} value={value}>
    {label}
  </option>
));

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
      setNotice({ kind: "error", text: "تعذر تحميل المنشآت" });
    } finally {
      setLoading(false);
    }
  }, [logout]);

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
      fail("اختر صورة للمنشأة قبل الإضافة");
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
      succeed(`تمت إضافة «${payload.nameAr}» إلى صفحة الخدمات.`);
      await load();
    } catch (submitError) {
      fail(errorText(submitError, "تعذر إضافة المنشأة"));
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
        succeed("تم حفظ التعديلات.");
      } else {
        await createAdminProvider({
          ...details,
          username,
          password,
          fullName: details.businessName,
          ...(linkProviderId ? { linkProviderId } : {}),
        });
        succeed(linkProviderId ? "تم إنشاء الحساب وربطه بالمنشأة، وستصلها الحجوزات الآن." : "تم إنشاء حساب المنشأة، ويمكنها تسجيل الدخول الآن.");
      }
      resetAccount();
      await load();
    } catch (submitError) {
      fail(errorText(submitError, "تعذر حفظ حساب المنشأة"));
    } finally {
      setBusy(false);
    }
  };

  const syncRatings = async () => {
    setNotice(null);
    setSyncingRatings(true);
    try {
      const result = await syncAdminRatings();
      if (result.skipped) fail("تعذر تحديث التقييمات: الخدمة غير مهيأة على السيرفر.");
      else succeed(`تم تحديث ${result.synced} تقييم من Google.`);
      await load();
    } catch (syncError) {
      fail(errorText(syncError, "تعذر تحديث التقييمات"));
    } finally {
      setSyncingRatings(false);
    }
  };

  const linkGoogle = async (provider: AdminProvider) => {
    setNotice(null);
    setLinkingId(provider.id);
    try {
      const result = await linkProviderToGoogle(provider.id);
      succeed(`تم ربط «${provider.name_ar || provider.business_name}» بقوقل ماب${result.rating ? ` — التقييم ${result.rating} ★ من ${result.count ?? 0} مراجعة` : ""}.`);
      await load();
    } catch (linkError) {
      fail(errorText(linkError, "تعذر الربط بقوقل ماب"));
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
      succeed("تم تحديث صورة المنشأة.");
      await load();
    } catch (uploadError) {
      fail(errorText(uploadError, "تعذر رفع الصورة"));
    } finally {
      setUploadingId(null);
    }
  };

  const removeProvider = async (provider: AdminProvider) => {
    const name = provider.name_ar || provider.business_name;
    const warning = provider.username
      ? `سيتم حذف «${name}» وحساب الدخول @${provider.username} وجميع حجوزاتها نهائيًا.\nهل أنت متأكد؟`
      : `سيتم حذف «${name}» وجميع حجوزاتها نهائيًا.\nهل أنت متأكد؟`;
    if (!window.confirm(warning)) return;
    setNotice(null);
    setDeletingId(provider.id);
    try {
      await deleteAdminProvider(provider.id);
      if (editing?.id === provider.id) resetAccount();
      succeed(`تم حذف «${name}».`);
      await load();
    } catch (deleteError) {
      fail(errorText(deleteError, "تعذر حذف المنشأة"));
    } finally {
      setDeletingId(null);
    }
  };

  const term = search.trim().toLowerCase();
  const filtered = providers.filter(
    (item) =>
      (categoryFilter === "all" || item.category === categoryFilter) &&
      [item.business_name, item.name_ar, item.username, categoryNames[item.category]].filter(Boolean).join(" ").toLowerCase().includes(term),
  );
  const isEditing = editing !== null;
  const linking = !isEditing && accountForm.linkProviderId !== "";
  const publicProviders = providers.filter((item) => !item.username);
  const countBy = (...categories: string[]) => providers.filter((item) => categories.includes(item.category)).length;
  const usedCategories = Object.keys(categoryNames).filter((key) => providers.some((item) => item.category === key));

  return (
    <section className="dashboard-page page-container" dir="rtl" lang="ar">
      <div className="dashboard-container">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">Explore Hail · لوحة الإدارة</p>
            <h1>إدارة المنشآت</h1>
            <p>أضف المنشآت للزوار، وأنشئ حسابات الدخول، وحدّث الصور والبيانات من مكان واحد.</p>
          </div>
          <div className="dashboard-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={syncRatings} disabled={syncingRatings}>
              {syncingRatings ? <span className="admin-spinner" aria-hidden="true" /> : "★"} {syncingRatings ? "جارٍ التحديث..." : "تحديث تقييمات Google"}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
              تسجيل الخروج
            </button>
          </div>
        </header>

        <div className="dashboard-grid">
          <article className="dashboard-card dashboard-card-primary">
            <span>إجمالي المنشآت</span>
            <strong>{providers.length}</strong>
            <small>ظاهرة في صفحة الخدمات</small>
          </article>
          <article className="dashboard-card">
            <span>لها حساب دخول</span>
            <strong>{providers.length - publicProviders.length}</strong>
            <small>تستقبل الحجوزات مباشرة</small>
          </article>
          <article className="dashboard-card">
            <span>الفنادق</span>
            <strong>{countBy("hotel")}</strong>
            <small>منشآت فندقية</small>
          </article>
          <article className="dashboard-card">
            <span>المطاعم والمقاهي</span>
            <strong>{countBy("restaurant", "cafe")}</strong>
            <small>منشآت ضيافة</small>
          </article>
        </div>

        {notice && (
          <div className={`admin-notice is-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            <span aria-hidden="true">{notice.kind === "error" ? "!" : "✓"}</span>
            <p>{notice.text}</p>
            <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق">
              ×
            </button>
          </div>
        )}

        <section className="dashboard-panel admin-editor" ref={editorRef}>
          {isEditing ? (
            <div className="admin-editor-heading">
              <img className="admin-editor-thumb" src={editing.image_url || "/uploads/services/default.svg"} alt="" />
              <div>
                <p className="dashboard-eyebrow">تعديل منشأة</p>
                <h2>{editing.name_ar || editing.business_name}</h2>
                <p>{editing.username ? `حساب الدخول: @${editing.username}` : "منشأة عامة بدون حساب دخول"}</p>
              </div>
            </div>
          ) : (
            <div className="admin-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "service"} className={tab === "service" ? "is-active" : ""} onClick={() => switchTab("service")}>
                <strong>إضافة منشأة للزوار</strong>
                <small>تظهر في صفحة الخدمات بدون حساب دخول</small>
              </button>
              <button type="button" role="tab" aria-selected={tab === "account"} className={tab === "account" ? "is-active" : ""} onClick={() => switchTab("account")}>
                <strong>حساب دخول لمنشأة</strong>
                <small>لتستقبل المنشأة الحجوزات وتديرها</small>
              </button>
            </div>
          )}

          {tab === "service" && !isEditing ? (
            <form onSubmit={addService} className="admin-provider-form admin-service-form">
              <ImagePicker value={serviceForm.image} onChange={(file) => updateService("image", file)} onError={fail} required disabled={busy} />
              <div className="admin-form-grid">
                <Field label="اسم المنشأة بالعربية" required>
                  <input className="input" placeholder="مثال: فندق أجا" value={serviceForm.nameAr} onChange={(e) => updateService("nameAr", e.target.value)} required />
                </Field>
                <Field label="اسم المنشأة بالإنجليزية" required>
                  <input className="input" dir="ltr" placeholder="Aja Hotel" value={serviceForm.businessName} onChange={(e) => updateService("businessName", e.target.value)} required />
                </Field>
                <Field label="نوع المنشأة" required>
                  <select className="input" value={serviceForm.category} onChange={(e) => updateService("category", e.target.value)}>
                    {categoryOptions}
                  </select>
                </Field>
                {/* Only hotels show a contact number to visitors. */}
                {serviceForm.category === "hotel" && (
                  <Field label="رقم التواصل" hint="(اختياري، يظهر للزوار)">
                    <input className="input" type="tel" dir="ltr" placeholder="05xxxxxxxx" value={serviceForm.contact} onChange={(e) => updateService("contact", e.target.value)} />
                  </Field>
                )}
                <Field label="الموقع" hint="(اختياري)">
                  <input className="input" placeholder="مثال: حائل، حي النقرة" value={serviceForm.location} onChange={(e) => updateService("location", e.target.value)} />
                </Field>
                <Field label="السعر أو النطاق السعري" hint="(اختياري)">
                  <input className="input" placeholder="مثال: 250 - 400 ريال" value={serviceForm.price} onChange={(e) => updateService("price", e.target.value)} />
                </Field>
                <Field label="رابط قوقل ماب" hint="(اختياري، يربط التقييم تلقائيًا)">
                  <input className="input" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/..." value={serviceForm.googleMapsUrl} onChange={(e) => updateService("googleMapsUrl", e.target.value)} />
                </Field>
              </div>
              <div className="admin-form-footer">
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy && <span className="admin-spinner" aria-hidden="true" />}
                  {busy ? "جارٍ الإضافة..." : "إضافة المنشأة"}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={saveAccount} className="admin-provider-form">
              {!isEditing && publicProviders.length > 0 && (
                <Field label="ربط الحساب بمنشأة موجودة" hint="(اختياري)">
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
                    <option value="">— منشأة جديدة —</option>
                    {publicProviders.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name_ar || item.business_name} · {categoryNames[item.category] || item.category}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <div className="admin-form-grid">
                {(!isEditing || editing.username) && (
                  <>
                    <Field label="اسم المستخدم" required={!isEditing} hint={isEditing ? "(لا يمكن تغييره)" : undefined}>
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
                    <Field label={isEditing ? "كلمة مرور جديدة" : "كلمة المرور"} required={!isEditing} hint={isEditing ? "(اتركها فارغة للإبقاء على الحالية)" : "(8 أحرف على الأقل)"}>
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
                        <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}>
                          {showPassword ? "إخفاء" : "إظهار"}
                        </button>
                      </div>
                    </Field>
                  </>
                )}
                {!linking && (
                  <>
                    <Field label="اسم المنشأة بالعربية" required>
                      <input className="input" value={accountForm.nameAr} onChange={(e) => updateAccount("nameAr", e.target.value)} required />
                    </Field>
                    <Field label="اسم المنشأة بالإنجليزية" required>
                      <input className="input" dir="ltr" value={accountForm.businessName} onChange={(e) => updateAccount("businessName", e.target.value)} required />
                    </Field>
                    <Field label="نوع المنشأة" required>
                      <select className="input" value={accountForm.category} onChange={(e) => updateAccount("category", e.target.value)}>
                        {categoryOptions}
                      </select>
                    </Field>
                    {accountForm.category === "hotel" && (
                      <Field label="رقم التواصل" hint="(اختياري، يظهر للزوار)">
                        <input className="input" type="tel" dir="ltr" value={accountForm.contact} onChange={(e) => updateAccount("contact", e.target.value)} />
                      </Field>
                    )}
                    <Field label="الموقع" hint="(اختياري)">
                      <input className="input" value={accountForm.location} onChange={(e) => updateAccount("location", e.target.value)} />
                    </Field>
                    <Field label="السعر أو النطاق السعري" hint="(اختياري)">
                      <input className="input" value={accountForm.price} onChange={(e) => updateAccount("price", e.target.value)} />
                    </Field>
                    <Field label="رابط قوقل ماب" hint="(اختياري، يربط التقييم تلقائيًا)">
                      <input className="input" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/..." value={accountForm.googleMapsUrl} onChange={(e) => updateAccount("googleMapsUrl", e.target.value)} />
                    </Field>
                  </>
                )}
              </div>
              <div className="admin-form-footer">
                {isEditing && (
                  <button className="btn btn-ghost" type="button" onClick={resetAccount} disabled={busy}>
                    إلغاء
                  </button>
                )}
                <button className="btn btn-primary" type="submit" disabled={busy}>
                  {busy && <span className="admin-spinner" aria-hidden="true" />}
                  {busy ? "جارٍ الحفظ..." : isEditing ? "حفظ التعديلات" : linking ? "إنشاء الحساب وربطه" : "إنشاء الحساب"}
                </button>
              </div>
            </form>
          )}
        </section>

        <section className="dashboard-panel admin-provider-list">
          <div className="admin-list-heading">
            <div>
              <p className="dashboard-eyebrow">المنشآت المنشورة</p>
              <h2>
                المنشآت والخدمات <span className="admin-count">{filtered.length}</span>
              </h2>
            </div>
            <input className="input admin-search" type="search" placeholder="ابحث بالاسم أو اسم المستخدم..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {usedCategories.length > 1 && (
            <div className="admin-chips" role="group" aria-label="تصفية حسب النوع">
              {["all", ...usedCategories].map((key) => (
                <button key={key} type="button" className={categoryFilter === key ? "is-active" : ""} onClick={() => setCategoryFilter(key)}>
                  {key === "all" ? "الكل" : categoryNames[key]}
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div className="admin-skeletons" aria-label="جارٍ التحميل">
              {[0, 1, 2].map((key) => (
                <div key={key} className="admin-skeleton" />
              ))}
            </div>
          )}
          {!loading && filtered.length === 0 && (
            <div className="admin-empty">
              <strong>{providers.length ? "لا توجد نتائج مطابقة" : "لا توجد منشآت بعد"}</strong>
              <p>{providers.length ? "جرّب كلمة بحث أخرى أو نوعًا آخر." : "ابدأ بإضافة أول منشأة من النموذج أعلاه."}</p>
            </div>
          )}

          <div className="admin-rows">
            {filtered.map((item) => (
              <article className={`admin-provider-row${editing?.id === item.id ? " is-editing" : ""}`} key={item.id}>
                <label className={`admin-thumb${uploadingId === item.id ? " is-uploading" : ""}`} title="تغيير الصورة">
                  <img src={item.image_url || "/uploads/services/default.svg"} alt={item.name_ar || item.business_name} loading="lazy" />
                  <span>{uploadingId === item.id ? <span className="admin-spinner" aria-hidden="true" /> : "تغيير"}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadImage(item.id, event)} disabled={uploadingId !== null} />
                </label>
                <div className="admin-provider-info">
                  <strong>{item.name_ar || item.business_name}</strong>
                  <span>{item.business_name}</span>
                  <div className="admin-badges">
                    <span className="admin-badge">{categoryNames[item.category] || item.category}</span>
                    {item.username ? <span className="admin-badge is-account">@{item.username}</span> : <span className="admin-badge is-muted">بدون حساب دخول</span>}
                    {item.google_place_id
                      ? <span className="admin-badge is-google" title="مربوطة بقوقل ماب: التقييم يتحدث تلقائيًا">قوقل ماب ✓{item.google_rating_count ? ` · ${item.google_rating_count} مراجعة` : ""}</span>
                      : <span className="admin-badge is-muted">غير مربوطة بقوقل ماب</span>}
                  </div>
                </div>
                <div className="admin-provider-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => editProvider(item)}>
                    تعديل
                  </button>
                  {!item.google_place_id && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => linkGoogle(item)} disabled={linkingId !== null}>
                      {linkingId === item.id ? "جارٍ الربط..." : "اربط بقوقل ماب"}
                    </button>
                  )}
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => removeProvider(item)} disabled={deletingId === item.id}>
                    {deletingId === item.id ? "جارٍ الحذف..." : "حذف"}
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
