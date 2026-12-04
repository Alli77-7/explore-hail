import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  createAdminProvider,
  createAdminService,
  deleteAdminProvider,
  getAdminProviders,
  linkAdminProviderAccount,
  syncAdminRatings,
  updateAdminProvider,
  uploadProviderImage,
  type AdminProvider,
} from "../../services/admin";
import { signOut } from "../../services/auth";
import "./dashboard.css";

const categories = (
  <>
    <option value="hotel">فندق</option>
    <option value="restaurant">مطعم</option>
    <option value="cafe">مقهى</option>
    <option value="tour">جولة</option>
    <option value="cars">سيارات وتجهيز رحلات</option>
  </>
);
const emptyService = {
  businessName: "",
  nameAr: "",
  category: "tour",
  contact: "",
  location: "",
  price: "",
  image: null as File | null,
};
const emptyAccount = {
  username: "",
  password: "",
  businessName: "",
  nameAr: "",
  category: "hotel",
  linkProviderId: "",
};
type ServiceForm = typeof emptyService;
type AccountForm = typeof emptyAccount;

export default function DashboardPage() {
  const navigate = useNavigate();
  const [providers, setProviders] = useState<AdminProvider[]>([]);
  const [serviceForm, setServiceForm] = useState<ServiceForm>(emptyService);
  const [accountForm, setAccountForm] = useState<AccountForm>(emptyAccount);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [uploadingId, setUploadingId] = useState<number | null>(null);
  const [syncingRatings, setSyncingRatings] = useState(false);
  const [formVersion, setFormVersion] = useState(0);

  const load = () =>
    getAdminProviders()
      .then(setProviders)
      .catch(() => setError("تعذر تحميل المنشآت"));
  useEffect(() => {
    load();
  }, []);
  const clearNotice = () => {
    setError("");
    setMessage("");
  };
  const updateService = <K extends keyof ServiceForm>(
    key: K,
    value: ServiceForm[K] | "",
  ) =>
    setServiceForm(
      (current) =>
        ({
          ...current,
          [key]: value === "" && key === "image" ? null : value,
        }) as ServiceForm,
    );
  const updateAccount = <K extends keyof AccountForm>(
    key: K,
    value: AccountForm[K],
  ) => setAccountForm((current) => ({ ...current, [key]: value }));
  const resetAccount = () => {
    setAccountForm(emptyAccount);
    setEditingId(null);
  };

  const editProvider = (provider: AdminProvider) => {
    setEditingId(provider.id);
    setAccountForm({
      username: provider.username || "",
      password: "",
      businessName: provider.business_name,
      nameAr: provider.name_ar || provider.business_name,
      category: provider.category,
      linkProviderId: "",
    });
    window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  };

  const addService = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    if (!serviceForm.image) {
      setError("صورة المنشأة مطلوبة");
      return;
    }
    const { image, ...payload } = serviceForm;
    try {
      const created = await createAdminService(payload);
      try {
        await uploadProviderImage(created.id, image);
      } catch (uploadError) {
        await deleteAdminProvider(created.id);
        throw uploadError;
      }
      setServiceForm(emptyService);
      setFormVersion((value) => value + 1);
      setMessage("تمت إضافة المنشأة إلى الخدمات للزوار.");
      await load();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "تعذر إضافة المنشأة",
      );
    }
  };

  const saveAccount = async (event: FormEvent) => {
    event.preventDefault();
    clearNotice();
    const { linkProviderId, ...accountDetails } = accountForm;
    const payload = { ...accountDetails, fullName: accountForm.businessName };
    try {
      if (editingId) {
        await updateAdminProvider(editingId, payload);
        setMessage("تم تحديث بيانات المنشأة بنجاح.");
      } else {
        const created = await createAdminProvider(payload);
        if (linkProviderId) {
          try {
            await linkAdminProviderAccount(created.id, Number(linkProviderId));
          } catch (linkError) {
            await deleteAdminProvider(created.id);
            throw linkError;
          }
          setMessage("تم إنشاء الحساب وربطه بالمنشأة، وستصلها الحجوزات الآن.");
        } else {
          setMessage("تم إنشاء حساب المنشأة بنجاح، ويمكنها تسجيل الدخول الآن.");
        }
      }
      resetAccount();
      await load();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "تعذر حفظ حساب المنشأة",
      );
    }
  };

  const syncRatings = async () => {
    clearNotice();
    setSyncingRatings(true);
    try {
      const result = await syncAdminRatings();
      setMessage(
        result.skipped
          ? `تعذر الربط: ${result.reason}`
          : `تم تحديث ${result.synced} تقييم من Google.`,
      );
      await load();
    } catch (syncError) {
      setError(
        syncError instanceof Error ? syncError.message : "تعذر تحديث التقييمات",
      );
    } finally {
      setSyncingRatings(false);
    }
  };

  const uploadImage = async (
    providerId: number,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    clearNotice();
    setUploadingId(providerId);
    try {
      await uploadProviderImage(providerId, file);
      setMessage("تم تحديث صورة المنشأة بنجاح.");
      await load();
    } catch (uploadError) {
      setError(
        uploadError instanceof Error ? uploadError.message : "تعذر رفع الصورة",
      );
    } finally {
      setUploadingId(null);
    }
  };

  const removeProvider = async (provider: AdminProvider) => {
    if (
      !window.confirm(
        `هل تريد حذف منشأة ${provider.name_ar || provider.business_name}؟`,
      )
    )
      return;
    clearNotice();
    try {
      await deleteAdminProvider(provider.id);
      if (editingId === provider.id) resetAccount();
      setMessage("تم حذف المنشأة من الخدمات.");
      await load();
    } catch (deleteError) {
      setError(
        deleteError instanceof Error ? deleteError.message : "تعذر حذف المنشأة",
      );
    }
  };

  const filtered = providers.filter((item) =>
    `${item.business_name} ${item.name_ar} ${item.username || ""} ${item.category}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const isEditing = editingId !== null;
  const publicProviders = providers.filter((item) => !item.username);
  return (
    <section className="dashboard-page page-container">
      <div className="dashboard-container">
        <header className="dashboard-header">
          <div>
            <p className="dashboard-eyebrow">Explore Hail · Admin</p>
            <h1>إدارة المنشآت</h1>
            <p>إدارة الخدمات العامة وحسابات المنشآت من مكان واحد.</p>
          </div>
          <div className="dashboard-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={syncRatings}
              disabled={syncingRatings}
            >
              {syncingRatings
                ? "جارٍ تحديث التقييمات..."
                : "تحديث تقييمات Google"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                signOut();
                navigate("/", { replace: true });
              }}
            >
              تسجيل الخروج
            </button>
          </div>
        </header>
        <div className="dashboard-grid">
          <article className="dashboard-card dashboard-card-primary">
            <span>إجمالي المنشآت</span>
            <strong>{providers.length}</strong>
            <small>منشآت ظاهرة في صفحة الخدمات</small>
          </article>
          <article className="dashboard-card">
            <span>الفنادق</span>
            <strong>
              {providers.filter((item) => item.category === "hotel").length}
            </strong>
            <small>منشآت فندقية</small>
          </article>
          <article className="dashboard-card">
            <span>المطاعم والمقاهي</span>
            <strong>
              {
                providers.filter((item) =>
                  ["restaurant", "cafe"].includes(item.category),
                ).length
              }
            </strong>
            <small>منشآت ضيافة</small>
          </article>
        </div>
        <section className="dashboard-panel admin-provider-list">
          <div className="admin-list-heading">
            <div>
              <p className="dashboard-eyebrow">Published establishments</p>
              <h2>المنشآت والخدمات</h2>
            </div>
            <input
              className="input admin-search"
              placeholder="ابحث باسم المنشأة أو المستخدم"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {filtered.map((item) => (
            <article className="admin-provider-row" key={item.id}>
              <img
                className="admin-provider-image"
                src={item.image_url || "/uploads/services/default.svg"}
                alt={item.name_ar || item.business_name}
              />
              <div>
                <strong>{item.name_ar || item.business_name}</strong>
                <span>
                  {item.business_name} ·{" "}
                  {item.username ? `@${item.username}` : "بدون حساب دخول"}
                </span>
              </div>
              <span className="admin-category">{item.category}</span>
              <div className="admin-provider-actions">
                <label className="btn btn-ghost btn-sm admin-image-button">
                  {uploadingId === item.id ? "جارٍ الرفع..." : "تغيير الصورة"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => uploadImage(item.id, event)}
                    disabled={uploadingId !== null}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => editProvider(item)}
                >
                  تعديل
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => removeProvider(item)}
                >
                  حذف
                </button>
              </div>
            </article>
          ))}
        </section>
        <section className="dashboard-panel dashboard-admin-form">
          <div>
            <p className="dashboard-eyebrow">Public service</p>
            <h2>إضافة منشأة جديدة</h2>
            <p>أضف منشأة إلى قائمة الخدمات للزوار بدون إنشاء حساب دخول لها.</p>
          </div>
          <form onSubmit={addService} className="admin-provider-form">
            <div className="admin-form-grid">
              <input
                className="input"
                placeholder="اسم المنشأة بالإنجليزية *"
                value={serviceForm.businessName}
                onChange={(e) => updateService("businessName", e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="اسم المنشأة بالعربية *"
                value={serviceForm.nameAr}
                onChange={(e) => updateService("nameAr", e.target.value)}
                required
              />
              <select
                className="input"
                value={serviceForm.category}
                onChange={(e) => updateService("category", e.target.value)}
                required
              >
                {categories}
              </select>
              <input
                className="input"
                placeholder="رقم التواصل (اختياري)"
                value={serviceForm.contact}
                onChange={(e) => updateService("contact", e.target.value)}
              />
              <input
                className="input"
                placeholder="الموقع (اختياري)"
                value={serviceForm.location}
                onChange={(e) => updateService("location", e.target.value)}
              />
              <input
                className="input"
                placeholder="السعر أو النطاق السعري (اختياري)"
                value={serviceForm.price}
                onChange={(e) => updateService("price", e.target.value)}
              />
              <input
                key={`service-image-${formVersion}`}
                className="input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) =>
                  updateService("image", e.target.files?.[0] || "")
                }
                required
              />
            </div>
            {(error || message) && (
              <p className={error ? "auth-error" : "admin-success"}>
                {error || message}
              </p>
            )}
            <button className="btn btn-primary" type="submit">
              إضافة المنشأة للخدمات
            </button>
          </form>
        </section>
        <section className="dashboard-panel dashboard-admin-form">
          <div>
            <p className="dashboard-eyebrow">Provider account</p>
            <h2>
              {isEditing ? "تعديل بيانات المنشأة" : "إنشاء حساب منشأة جديد"}
            </h2>
            <p>
              {isEditing
                ? "حدّث بيانات المنشأة أو كلمة مرور حسابها."
                : "إنشاء بيانات دخول للمنشأة لإدارة الحجوزات."}
            </p>
          </div>
          <form onSubmit={saveAccount} className="admin-provider-form">
            <div className="admin-form-grid">
              {!isEditing && publicProviders.length > 0 && (
                <select
                  className="input"
                  value={accountForm.linkProviderId}
                  onChange={(e) => {
                    const selected = publicProviders.find((item) => String(item.id) === e.target.value);
                    setAccountForm((current) => ({
                      ...current,
                      linkProviderId: e.target.value,
                      businessName: selected?.business_name || current.businessName,
                      nameAr: selected?.name_ar || current.nameAr,
                      category: selected?.category || current.category,
                    }));
                  }}
                >
                  <option value="">ربط بمنشأة موجودة (اختياري)</option>
                  {publicProviders.map((item) => <option key={item.id} value={item.id}>{item.name_ar || item.business_name} · {item.business_name}</option>)}
                </select>
              )}
              <input
                className="input"
                placeholder="اسم المستخدم *"
                value={accountForm.username}
                onChange={(e) => updateAccount("username", e.target.value)}
                required
                disabled={isEditing}
              />
              <input
                className="input"
                type="password"
                minLength={isEditing ? 0 : 8}
                placeholder={
                  isEditing
                    ? "كلمة مرور جديدة (اختياري)"
                    : "كلمة المرور * (8 أحرف على الأقل)"
                }
                value={accountForm.password}
                onChange={(e) => updateAccount("password", e.target.value)}
                required={!isEditing}
              />
              <input
                className="input"
                placeholder="اسم المنشأة بالإنجليزية *"
                value={accountForm.businessName}
                onChange={(e) => updateAccount("businessName", e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="اسم المنشأة بالعربية *"
                value={accountForm.nameAr}
                onChange={(e) => updateAccount("nameAr", e.target.value)}
                required
              />
              <select
                className="input"
                value={accountForm.category}
                onChange={(e) => updateAccount("category", e.target.value)}
                required
              >
                {categories}
              </select>
            </div>
            {(error || message) && (
              <p className={error ? "auth-error" : "admin-success"}>
                {error || message}
              </p>
            )}
            <div className="dashboard-actions">
              <button className="btn btn-primary" type="submit">
                {isEditing ? "حفظ التعديلات" : "إنشاء حساب المنشأة"}
              </button>
              {isEditing && (
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={resetAccount}
                >
                  إلغاء التعديل
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </section>
  );
}
