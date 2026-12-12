// صور قارئ الحروف داخل تبويب الذكاء الاصطناعي: الأدمن يشوف كل صورة مع جواب المودل،
// يعلّم القراءة الغلط ويكتب الحرف الصحيح، ويتحكم في مدة الاحتفاظ ويحذف.
// السيرفر في backend/src/readerPhotos.js
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdminRequestError,
  deleteAllReaderPhotos,
  deleteReaderPhoto,
  getReaderPhotos,
  markReaderPhoto,
  readerPhotoImageUrl,
  saveReaderKeepDays,
  type ReaderPhoto,
  type ReaderPhotos,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { errorText } from './adminUi';
import AdminKeepBar from './AdminKeepBar';

const PAGE_SIZE = 24;
const dayOf = (date: Date) => date.toLocaleDateString('en-CA');
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${dayOf(date)} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

type Props = {
  onDone: (text: string) => void;
  onFail: (text: string) => void;
  onSignedOut: () => void; // انتهت الجلسة
};

export default function AdminReaderPhotos(props: Props) {
  const { pick } = useLanguage();
  // الدوال تتغير مع كل رسم للصفحة الأم: نقرأ آخر نسخة منها بدون ما نعيد تحميل الصور
  const latest = useRef(props);
  latest.current = props;
  const onDone = (text: string) => latest.current.onDone(text);
  const onFail = (text: string) => latest.current.onFail(text);
  const [data, setData] = useState<ReaderPhotos | null>(null);
  const [onlyWrong, setOnlyWrong] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);

  const handle = useCallback((error: unknown, fallback: string) => {
    if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) return latest.current.onSignedOut();
    latest.current.onFail(errorText(error, fallback));
  }, []);

  const load = useCallback(async () => {
    try {
      setData(await getReaderPhotos());
    } catch (error) {
      handle(error, pick('Could not load the photos', 'تعذر تحميل الصور'));
    }
  }, [handle, pick]);

  useEffect(() => { load(); }, [load]);

  // نحدّث الصورة المعلَّمة في الصفحة بدون إعادة تحميل كل شي
  const patch = (id: number, change: Partial<ReaderPhoto>) =>
    setData((current) => current && { ...current, photos: current.photos.map((photo) => (photo.id === id ? { ...photo, ...change } : photo)) });

  const mark = async (photo: ReaderPhoto, wrong: boolean, correctLetter = '') => {
    try {
      patch(photo.id, await markReaderPhoto(photo.id, wrong, correctLetter));
      if (!wrong) onDone(pick('Back to correct', 'رجعت القراءة «صحيحة»'));
      else if (correctLetter) onDone(pick('Saved the right letter', 'انحفظ الحرف الصحيح'));
    } catch (error) {
      handle(error, pick('Could not save', 'تعذر الحفظ'));
    }
  };

  const remove = async (photo: ReaderPhoto) => {
    if (!window.confirm(pick('This photo will be deleted for good.\nAre you sure?', 'ستُحذف هذه الصورة نهائيًا.\nهل أنت متأكد؟'))) return;
    try {
      await deleteReaderPhoto(photo.id);
      onDone(pick('Photo deleted', 'انحذفت الصورة'));
      await load();
    } catch (error) {
      handle(error, pick('Could not delete the photo', 'تعذر حذف الصورة'));
    }
  };

  const removeAll = async () => {
    if (!data?.total) return;
    if (!window.confirm(pick(`All ${data.total} photos will be deleted for good, even the ones marked wrong.\nAre you sure?`, `ستُحذف كل الصور (${data.total}) نهائيًا، حتى المعلَّمة خطأ.\nهل أنت متأكد؟`))) return;
    try {
      await deleteAllReaderPhotos();
      onDone(pick('All photos deleted', 'انحذفت كل الصور'));
      await load();
    } catch (error) {
      handle(error, pick('Could not delete the photos', 'تعذر حذف الصور'));
    }
  };

  const saveDays = async (value: number) => {
    try {
      const { deleted } = await saveReaderKeepDays(value);
      onDone(deleted
        ? pick(`Saved. ${deleted} old photos were deleted.`, `انحفظت المدة، وانحذفت ${deleted} من الصور القديمة.`)
        : pick('Saved the keeping time.', 'انحفظت المدة.'));
      await load();
    } catch (error) {
      handle(error, pick('Could not save', 'تعذر الحفظ'));
    }
  };

  const photos = (data?.photos ?? []).filter((photo) => !onlyWrong || photo.wrong);
  const wrongCount = (data?.photos ?? []).filter((photo) => photo.wrong).length;

  return (
    <section className="dashboard-panel">
      <div className="admin-list-heading">
        <div>
          <p className="dashboard-eyebrow">{pick('Visible to admins only', 'تظهر للأدمن فقط')}</p>
          <h2>
            {pick('Photos the reader looked at', 'صور قرأها القارئ')} <span className="admin-count">{data?.total ?? 0}</span>
          </h2>
        </div>
      </div>

      <AdminKeepBar
        keepDays={data?.keepDays ?? 100}
        hasItems={Boolean(data?.total)}
        deleteAllLabel={['Delete all photos', 'احذف كل الصور']}
        note={['Older photos are deleted automatically. Photos marked wrong are kept until you delete them.', 'الصور الأقدم من المدة تنحذف تلقائيًا. الصور المعلَّمة «خطأ» تبقى لين تحذفها أنت.']}
        onSave={saveDays}
        onDeleteAll={removeAll}
        onFail={onFail}
      />

      <div className="admin-chips" role="group" aria-label={pick('Filter photos', 'تصفية الصور')}>
        <button type="button" className={onlyWrong ? '' : 'is-active'} onClick={() => { setOnlyWrong(false); setShown(PAGE_SIZE); }}>{pick('All', 'الكل')}</button>
        <button type="button" className={onlyWrong ? 'is-active' : ''} onClick={() => { setOnlyWrong(true); setShown(PAGE_SIZE); }}>
          {pick('Marked wrong', 'المعلَّمة خطأ')} ({wrongCount})
        </button>
      </div>

      {data && photos.length === 0 && (
        <div className="admin-empty">
          <strong>{onlyWrong ? pick('Nothing marked wrong', 'ما فيه صور معلَّمة خطأ') : pick('No photos yet', 'لا توجد صور بعد')}</strong>
          <p>{onlyWrong ? pick('Mark a reading as wrong and it shows up here.', 'علّم قراءة بأنها خطأ وتظهر هنا.') : pick('Photos visitors send from now on show up here.', 'تظهر هنا الصور التي يرسلها الزوار من الآن فصاعدًا.')}</p>
        </div>
      )}

      <div className="admin-photo-grid">
        {photos.slice(0, shown).map((photo) => (
          <PhotoCard key={photo.id} photo={photo} onMark={mark} onDelete={remove} />
        ))}
      </div>
      {photos.length > shown && (
        <button type="button" className="btn btn-ghost btn-sm admin-more" onClick={() => setShown((value) => value + PAGE_SIZE)}>
          {pick('Show more', 'عرض المزيد')}
        </button>
      )}
    </section>
  );
}

function PhotoCard({ photo, onMark, onDelete }: {
  photo: ReaderPhoto;
  onMark: (photo: ReaderPhoto, wrong: boolean, correctLetter?: string) => void;
  onDelete: (photo: ReaderPhoto) => void;
}) {
  const { pick } = useLanguage();
  const [letter, setLetter] = useState(photo.correctLetter ?? '');
  const { best } = photo.prediction;

  return (
    <article className={`admin-photo-card${photo.wrong ? ' is-wrong' : ''}`}>
      {/* الصورة تُفتح كاملة في تبويب جديد */}
      <a className="admin-photo-image" href={readerPhotoImageUrl(photo.id)} target="_blank" rel="noopener noreferrer" aria-label={pick('Open the photo', 'افتح الصورة')}>
        <img src={readerPhotoImageUrl(photo.id)} alt="" loading="lazy" />
      </a>
      <div className="admin-photo-answer">
        <strong>{photo.prediction.isLetter ? best.arabic : pick('Not a letter', 'مو حرف')}</strong>
        <span>
          {photo.prediction.isLetter ? pick(best.nameEn, best.nameAr) : ''}
          <bdi dir="ltr"> {best.confidence.toFixed(0)}%</bdi>
        </span>
      </div>
      <time dir="ltr">{stamp(photo.time)}</time>

      {photo.wrong ? (
        <form
          className="admin-photo-fix"
          onSubmit={(event) => { event.preventDefault(); onMark(photo, true, letter); }}
        >
          <label>
            <span>{pick('The right letter', 'الحرف الصحيح')}</span>
            <input className="input" value={letter} maxLength={40} onChange={(event) => setLetter(event.target.value)} />
          </label>
          <div className="admin-photo-actions">
            <button type="submit" className="btn btn-ghost btn-sm">{pick('Save', 'حفظ')}</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMark(photo, false)}>{pick('It was right', 'كانت صحيحة')}</button>
          </div>
        </form>
      ) : (
        <div className="admin-photo-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMark(photo, true)}>{pick('Wrong reading', 'قراءة خطأ')}</button>
        </div>
      )}
      <button type="button" className="admin-link-danger" onClick={() => onDelete(photo)}>{pick('Delete', 'حذف')}</button>
    </article>
  );
}
