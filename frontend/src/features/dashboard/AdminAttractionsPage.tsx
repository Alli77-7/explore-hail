// تبويب المعالم: إضافة المعالم السياحية وتعديلها وحذفها وتغيير صورها
// طلبات السيرفر في services/admin.ts، والسيرفر نفسه في backend/src/adminAttractions.js
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AdminRequestError,
  createAttraction,
  deleteAttraction,
  updateAttraction,
  uploadAttractionImage,
  type AttractionPayload,
} from '../../services/admin';
import { getAttractions } from '../../services/attractions';
import { useLanguage } from '../../hooks/useLanguage';
import type { Attraction, AttractionCategory } from '../attractions/attractions.types';
import { AdminNotice, errorText, Field, useAdminSignOut, useNotice, westernDigits } from './adminUi';
import ImagePicker, { validateImage } from './ImagePicker';

const categories: AttractionCategory[] = ['historical', 'natural', 'cultural', 'adventure'];

const emptyForm: AttractionPayload = {
  name: '', nameAr: '', description: '', descriptionAr: '',
  category: 'historical', price: '', rating: '', googleMapsUrl: '',
};

// قيم المعلم المحفوظ كما تظهر في النموذج (الصفر يظهر فارغاً)
const toForm = (item: Attraction): AttractionPayload => ({
  name: item.name,
  nameAr: item.name_ar ?? '',
  description: item.description ?? '',
  descriptionAr: item.description_ar ?? '',
  category: item.category,
  price: Number(item.price) ? String(Number(item.price)) : '',
  rating: Number(item.rating) ? String(Number(item.rating)) : '',
  googleMapsUrl: item.google_map_url ?? '',
});

// خانة رقم تعرض 0-9 دائماً (خانة type="number" تعرض أرقاماً عربية في الصفحة العربية)
// وتحوّل الأرقام العربية المكتوبة، وتمنع أي حرف ليس رقماً أو نقطة
const toDigits = (value: string) => westernDigits(value).replace(/٫/g, '.').replace(/[^0-9.]/g, '');

export default function AdminAttractionsPage() {
  const { t, pick, lang } = useLanguage();
  const logout = useAdminSignOut();
  const { notice, setNotice, fail, succeed } = useNotice();
  const editorRef = useRef<HTMLElement>(null);
  const [attractions, setAttractions] = useState<Attraction[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(emptyForm);
  const [image, setImage] = useState<File | null>(null);
  const [editing, setEditing] = useState<Attraction | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | AttractionCategory>('all');
  // العملية الجارية: حفظ النموذج، أو رقم المعلم الذي يُحذف أو تُرفع صورته
  const [busy, setBusy] = useState<'save' | number | null>(null);

  const load = useCallback(async () => {
    try {
      setAttractions(await getAttractions());
    } catch {
      setNotice({ kind: 'error', text: pick('Could not load the attractions', 'تعذر تحميل المعالم') });
    } finally {
      setLoading(false);
    }
  }, [pick, setNotice]);

  useEffect(() => {
    load();
  }, [load]);

  // الاسم بلغة الصفحة
  const nameOf = (item: Attraction) => pick(item.name, item.name_ar || item.name);
  const priceOf = (item: Attraction) => (Number(item.price) > 0 ? `${Number(item.price)} ${t('sar')}` : t('free'));

  const update = (key: keyof AttractionPayload, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const resetForm = () => {
    setForm(emptyForm);
    setImage(null);
    setEditing(null);
  };

  const startEditing = (item: Attraction) => {
    setEditing(item);
    setForm(toForm(item));
    setImage(null);
    setNotice(null);
    editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // كل عملية تمر من هنا: تعطيل الأزرار، تنفيذ، ثم عرض الخطأ إن وجد
  const run = async (action: 'save' | number, work: () => Promise<void>, fallback: string) => {
    setNotice(null);
    setBusy(action);
    try {
      await work();
    } catch (error) {
      if (error instanceof AdminRequestError && error.status === 401) logout();
      else fail(errorText(error, fallback));
    } finally {
      setBusy(null);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!editing && !image) {
      fail(pick('Choose a picture for the attraction first', 'اختر صورة للمعلم قبل الإضافة'));
      return;
    }
    const name = pick(form.name, form.nameAr);
    run('save', async () => {
      if (editing) {
        await updateAttraction(editing.id, form);
        if (image) await uploadAttractionImage(editing.id, image);
        succeed(pick('Changes saved.', 'تم حفظ التعديلات.'));
      } else if (image) {
        const created = await createAttraction(form);
        try {
          await uploadAttractionImage(created.id, image);
        } catch (uploadError) {
          // لا نترك معلماً بدون صورة في الموقع
          await deleteAttraction(created.id).catch(() => undefined);
          throw uploadError;
        }
        succeed(pick(`"${name}" was added to the attractions page.`, `تمت إضافة «${name}» إلى صفحة المعالم.`));
      }
      resetForm();
      await load();
    }, pick('Could not save the attraction', 'تعذر حفظ المعلم'));
  };

  const changeImage = (item: Attraction, event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = validateImage(file);
    if (problem) {
      fail(problem);
      return;
    }
    run(item.id, async () => {
      await uploadAttractionImage(item.id, file);
      succeed(pick('Picture updated.', 'تم تحديث صورة المعلم.'));
      await load();
    }, pick('Could not upload the picture', 'تعذر رفع الصورة'));
  };

  const remove = (item: Attraction) => {
    const name = nameOf(item);
    if (!window.confirm(pick(`"${name}" will be deleted for good.\nAre you sure?`, `سيتم حذف «${name}» نهائيًا.\nهل أنت متأكد؟`))) return;
    run(item.id, async () => {
      await deleteAttraction(item.id);
      if (editing?.id === item.id) resetForm();
      succeed(pick(`"${name}" was deleted.`, `تم حذف «${name}».`));
      await load();
    }, pick('Could not delete the attraction', 'تعذر حذف المعلم'));
  };

  const term = search.trim().toLowerCase();
  const filtered = attractions.filter(
    (item) => (filter === 'all' || item.category === filter) && `${item.name} ${item.name_ar ?? ''}`.toLowerCase().includes(term),
  );
  const countBy = (...wanted: AttractionCategory[]) => attractions.filter((item) => wanted.includes(item.category)).length;

  return (
    <>
      <header className="dashboard-header">
        <div>
          <p className="dashboard-eyebrow">Explore Hail · {pick('Admin', 'لوحة الإدارة')}</p>
          <h1>{pick('Attractions', 'إدارة المعالم')}</h1>
          <p>{pick('What you save here shows on the attractions page, the home page and the trip planner.', 'ما تحفظه هنا يظهر في صفحة المعالم والصفحة الرئيسية ومخطط الرحلات.')}</p>
        </div>
      </header>

      <div className="dashboard-grid">
        <article className="dashboard-card dashboard-card-primary">
          <span>{pick('All attractions', 'إجمالي المعالم')}</span>
          <strong>{attractions.length}</strong>
          <small>{pick('Shown to visitors', 'ظاهرة للزوار')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Historical', 'التاريخية')}</span>
          <strong>{countBy('historical')}</strong>
          <small>{pick('Forts and rock art', 'قلاع ونقوش')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Natural', 'الطبيعية')}</span>
          <strong>{countBy('natural')}</strong>
          <small>{pick('Mountains and deserts', 'جبال وصحارى')}</small>
        </article>
        <article className="dashboard-card">
          <span>{pick('Culture and adventure', 'الثقافة والمغامرة')}</span>
          <strong>{countBy('cultural', 'adventure')}</strong>
          <small>{pick('Museums and reserves', 'متاحف ومحميات')}</small>
        </article>
      </div>

      <AdminNotice notice={notice} onClose={() => setNotice(null)} />

      <section className="dashboard-panel admin-editor" ref={editorRef}>
        <div className="admin-editor-heading">
          {editing && <img className="admin-editor-thumb" src={editing.image_url || '/place-fallback.svg'} alt="" />}
          <div>
            <p className="dashboard-eyebrow">{editing ? pick('Edit attraction', 'تعديل معلم') : pick('New attraction', 'معلم جديد')}</p>
            <h2>{editing ? nameOf(editing) : pick('Add an attraction', 'إضافة معلم')}</h2>
          </div>
        </div>

        <form onSubmit={save} className="admin-provider-form admin-service-form admin-attraction-form">
          <ImagePicker
            label={editing ? pick('New picture (optional)', 'صورة جديدة (اختياري)') : pick('Picture', 'صورة المعلم')}
            value={image}
            onChange={setImage}
            onError={fail}
            required={!editing}
            disabled={busy !== null}
          />
          <div className="admin-form-grid">
            <Field label={pick('Arabic name', 'الاسم بالعربية')} required>
              <input className="input" dir="rtl" maxLength={150} value={form.nameAr} onChange={(e) => update('nameAr', e.target.value)} required />
            </Field>
            <Field label={pick('English name', 'الاسم بالإنجليزية')} required>
              <input className="input" dir="ltr" maxLength={150} value={form.name} onChange={(e) => update('name', e.target.value)} required />
            </Field>
            <Field label={pick('Arabic description', 'الوصف بالعربية')} required>
              <textarea className="input admin-textarea" dir="rtl" maxLength={2000} value={form.descriptionAr} onChange={(e) => update('descriptionAr', e.target.value)} required />
            </Field>
            <Field label={pick('English description', 'الوصف بالإنجليزية')} required>
              <textarea className="input admin-textarea" dir="ltr" maxLength={2000} value={form.description} onChange={(e) => update('description', e.target.value)} required />
            </Field>
            <Field label={pick('Category', 'التصنيف')} required>
              <select className="input" value={form.category} onChange={(e) => update('category', e.target.value)}>
                {categories.map((key) => (
                  <option key={key} value={key}>{t(key)}</option>
                ))}
              </select>
            </Field>
            <Field label={pick('Entry fee (SAR)', 'رسوم الدخول (ريال)')} hint={pick('(empty = free)', '(فارغ = مجاني)')}>
              <input className="input" inputMode="decimal" dir="ltr" maxLength={9} value={form.price} onChange={(e) => update('price', toDigits(e.target.value))} />
            </Field>
            <Field label={pick('Rating out of 5', 'التقييم من 5')} hint={pick('(optional)', '(اختياري)')}>
              <input className="input" inputMode="decimal" dir="ltr" maxLength={3} value={form.rating} onChange={(e) => update('rating', toDigits(e.target.value))} />
            </Field>
            <Field label={pick('Google Maps link', 'رابط قوقل ماب')} hint={pick('(optional)', '(اختياري)')}>
              <input className="input" type="url" dir="ltr" placeholder="https://maps.app.goo.gl/..." value={form.googleMapsUrl} onChange={(e) => update('googleMapsUrl', e.target.value)} />
            </Field>
          </div>
          <div className="admin-form-footer">
            {editing && (
              <button className="btn btn-ghost" type="button" onClick={resetForm} disabled={busy !== null}>
                {pick('Cancel', 'إلغاء')}
              </button>
            )}
            <button className="btn btn-primary" type="submit" disabled={busy !== null}>
              {busy === 'save' && <span className="admin-spinner" aria-hidden="true" />}
              {busy === 'save' ? pick('Saving...', 'جارٍ الحفظ...') : editing ? pick('Save changes', 'حفظ التعديلات') : pick('Add attraction', 'إضافة المعلم')}
            </button>
          </div>
        </form>
      </section>

      <section className="dashboard-panel admin-provider-list">
        <div className="admin-list-heading">
          <div>
            <p className="dashboard-eyebrow">{pick('Published', 'المعالم المنشورة')}</p>
            <h2>
              {pick('All attractions', 'كل المعالم')} <span className="admin-count">{filtered.length}</span>
            </h2>
          </div>
          <input className="input admin-search" type="search" placeholder={pick('Search by name...', 'ابحث بالاسم...')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="admin-chips" role="group" aria-label={pick('Filter by category', 'تصفية حسب التصنيف')}>
          {(['all', ...categories] as const).map((key) => (
            <button key={key} type="button" className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)}>
              {key === 'all' ? pick('All', 'الكل') : t(key)}
            </button>
          ))}
        </div>

        {loading && (
          <div className="admin-skeletons" aria-label={pick('Loading', 'جارٍ التحميل')}>
            {[0, 1, 2].map((key) => <div key={key} className="admin-skeleton" />)}
          </div>
        )}
        {!loading && filtered.length === 0 && (
          <div className="admin-empty">
            <strong>{attractions.length ? pick('No matching results', 'لا توجد نتائج مطابقة') : pick('No attractions yet', 'لا توجد معالم بعد')}</strong>
            <p>{attractions.length ? pick('Try another search or category.', 'جرّب كلمة بحث أو تصنيفًا آخر.') : pick('Add the first one with the form above.', 'أضف أول معلم من النموذج أعلاه.')}</p>
          </div>
        )}

        <div className="admin-rows">
          {filtered.map((item) => (
            <article className={`admin-provider-row${editing?.id === item.id ? ' is-editing' : ''}`} key={item.id}>
              <label className={`admin-thumb${busy === item.id ? ' is-uploading' : ''}`} title={pick('Change picture', 'تغيير الصورة')}>
                <img src={item.image_url || '/place-fallback.svg'} alt={nameOf(item)} loading="lazy" />
                <span>{busy === item.id ? <span className="admin-spinner" aria-hidden="true" /> : pick('Change', 'تغيير')}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => changeImage(item, event)} disabled={busy !== null} />
              </label>
              <div className="admin-provider-info">
                <strong>{nameOf(item)}</strong>
                <span>{lang === 'ar' ? item.name : item.name_ar}</span>
                <div className="admin-badges">
                  <span className="admin-badge">{t(item.category)}</span>
                  <span className="admin-badge is-muted">{priceOf(item)}</span>
                  {Number(item.rating) > 0 && <span className="admin-badge is-muted">★ {Number(item.rating)}</span>}
                </div>
              </div>
              <div className="admin-provider-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEditing(item)} disabled={busy !== null}>
                  {pick('Edit', 'تعديل')}
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(item)} disabled={busy !== null}>
                  {pick('Delete', 'حذف')}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
