// قراءات قارئ الحروف داخل تبويب الذكاء الاصطناعي، في قائمة وحدة: كل صورة مع جواب المودل ومدة القراءة،
// والقراءات اللي فشلت (بدون صورة) بسببها. الأدمن يكبّر الصورة في نافذة (Modal) تقفل بـ ✕ أو Esc،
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
  type ReaderFailure,
  type ReaderPhoto,
  type ReaderPhotos,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { errorText, failureReasons } from './adminUi';
import AdminKeepBar from './AdminKeepBar';
import Modal from '../../components/ui/Modal/Modal';

const PAGE_SIZE = 24;
const dayOf = (date: Date) => date.toLocaleDateString('en-CA');
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${dayOf(date)} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

type Pair = [string, string]; // [إنجليزي، عربي]
type ReaderItem = { kind: 'photo'; time: number; photo: ReaderPhoto } | { kind: 'failure'; time: number; failure: ReaderFailure };

// رسالة القائمة الفاضية لكل فلتر
const emptyText: Record<'all' | 'wrong' | 'failed', Pair> = {
  all: ['No readings yet', 'لا توجد قراءات بعد'],
  wrong: ['Nothing marked wrong', 'ما فيه صور معلَّمة خطأ'],
  failed: ['No failed readings', 'ما فيه قراءات فاشلة'],
};
const emptyHint: Record<'all' | 'wrong' | 'failed', Pair> = {
  all: ['Photos visitors send from now on show up here.', 'تظهر هنا الصور التي يرسلها الزوار من الآن فصاعدًا.'],
  wrong: ['Mark a reading as wrong and it shows up here.', 'علّم قراءة بأنها خطأ وتظهر هنا.'],
  failed: ['Photos the reader could not read show up here.', 'تظهر هنا الصور التي ما قدر القارئ يقرأها.'],
};

// مدة القراءة في سطر لحاله تحت التاريخ، عشان ما تختلط الأرقام
function Duration({ ms }: { ms: number }) {
  const { pick } = useLanguage();
  return (
    <span className="admin-photo-duration">
      {pick('Reading time', 'مدة القراءة')}: <bdi dir="ltr">{(ms / 1000).toFixed(1)}</bdi> {pick('s', 'ث')}
    </span>
  );
}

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
  const [filter, setFilter] = useState<'all' | 'wrong' | 'failed'>('all'); // كل القراءات، المعلَّمة خطأ، أو اللي فشلت
  const [shown, setShown] = useState(PAGE_SIZE);
  const [viewing, setViewing] = useState<ReaderPhoto | null>(null); // الصورة المكبّرة في النافذة
  const closeViewer = useCallback(() => setViewing(null), []);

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

  const wrongCount = (data?.photos ?? []).filter((photo) => photo.wrong).length;
  const failures = data?.failures ?? [];
  // القائمة: الصور والقراءات الفاشلة مرتبة بالوقت، الأحدث أول
  const items: ReaderItem[] = [
    ...(filter === 'failed' ? [] : (data?.photos ?? []).filter((photo) => filter === 'all' || photo.wrong).map((photo) => ({ kind: 'photo' as const, time: photo.time, photo }))),
    ...(filter === 'all' || filter === 'failed' ? failures.map((failure) => ({ kind: 'failure' as const, time: failure.time, failure })) : []),
  ].sort((a, b) => b.time - a.time);
  const chooseFilter = (value: typeof filter) => { setFilter(value); setShown(PAGE_SIZE); };

  return (
    <section className="dashboard-panel">
      <div className="admin-list-heading">
        <div>
          <p className="dashboard-eyebrow">{pick('Visible to admins only', 'تظهر للأدمن فقط')}</p>
          <h2>
            {pick('Letter readings', 'قراءات الحروف')} <span className="admin-count">{(data?.total ?? 0) + failures.length}</span>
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
        <button type="button" className={filter === 'all' ? 'is-active' : ''} onClick={() => chooseFilter('all')}>{pick('All', 'الكل')}</button>
        <button type="button" className={filter === 'wrong' ? 'is-active' : ''} onClick={() => chooseFilter('wrong')}>
          {pick('Marked wrong', 'المعلَّمة خطأ')} ({wrongCount})
        </button>
        <button type="button" className={filter === 'failed' ? 'is-active' : ''} onClick={() => chooseFilter('failed')}>
          {pick('Failed', 'فشلت')} ({failures.length})
        </button>
      </div>

      {data && items.length === 0 && (
        <div className="admin-empty">
          <strong>{pick(...emptyText[filter])}</strong>
          <p>{pick(...emptyHint[filter])}</p>
        </div>
      )}

      <div className="admin-photo-grid">
        {items.slice(0, shown).map((item) => (item.kind === 'photo'
          ? <PhotoCard key={`photo-${item.photo.id}`} photo={item.photo} onView={setViewing} onMark={mark} onDelete={remove} />
          : <FailedCard key={`failure-${item.failure.id}`} failure={item.failure} />))}
      </div>
      {items.length > shown && (
        <button type="button" className="btn btn-ghost btn-sm admin-more" onClick={() => setShown((value) => value + PAGE_SIZE)}>
          {pick('Show more', 'عرض المزيد')}
        </button>
      )}

      <Modal open={viewing !== null} onClose={closeViewer} labelledBy="admin-photo-view-title">
        {viewing && (
          <div className="admin-photo-viewer">
            <img src={readerPhotoImageUrl(viewing.id)} alt={pick('The photo the visitor sent', 'الصورة اللي أرسلها الزائر')} />
            <div className="admin-photo-answer">
              <strong id="admin-photo-view-title">{viewing.prediction.isLetter ? viewing.prediction.best.arabic : pick('Not a letter', 'مو حرف')}</strong>
              <span>
                {viewing.prediction.isLetter ? pick(viewing.prediction.best.nameEn, viewing.prediction.best.nameAr) : ''}
                <bdi dir="ltr"> {viewing.prediction.best.confidence.toFixed(0)}%</bdi>
              </span>
            </div>
            <time dir="ltr">{stamp(viewing.time)}</time>
          </div>
        )}
      </Modal>
    </section>
  );
}

function PhotoCard({ photo, onView, onMark, onDelete }: {
  photo: ReaderPhoto;
  onView: (photo: ReaderPhoto) => void;
  onMark: (photo: ReaderPhoto, wrong: boolean, correctLetter?: string) => void;
  onDelete: (photo: ReaderPhoto) => void;
}) {
  const { pick } = useLanguage();
  const [letter, setLetter] = useState(photo.correctLetter ?? '');
  const { best } = photo.prediction;

  return (
    <article className={`admin-photo-card${photo.wrong ? ' is-wrong' : ''}`}>
      {/* الضغط على الصورة يكبّرها في نافذة فوق الصفحة */}
      <button type="button" className="admin-photo-image" onClick={() => onView(photo)} aria-label={pick('Enlarge the photo', 'كبّر الصورة')}>
        <img src={readerPhotoImageUrl(photo.id)} alt="" loading="lazy" />
      </button>
      <div className="admin-photo-answer">
        <strong>{photo.prediction.isLetter ? best.arabic : pick('Not a letter', 'مو حرف')}</strong>
        <span>
          {photo.prediction.isLetter ? pick(best.nameEn, best.nameAr) : ''}
          <bdi dir="ltr"> {best.confidence.toFixed(0)}%</bdi>
        </span>
      </div>
      <time dir="ltr">{stamp(photo.time)}</time>
      {photo.durationMs !== null && <Duration ms={photo.durationMs} />}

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

// قراءة فشلت: ما فيها صورة، فنعرض السبب بدلها
function FailedCard({ failure }: { failure: ReaderFailure }) {
  const { pick } = useLanguage();
  return (
    <article className="admin-photo-card is-failed">
      <div className="admin-photo-failure" aria-hidden="true">!</div>
      <div className="admin-photo-answer">
        <strong>{pick('Could not read', 'تعذّرت القراءة')}</strong>
      </div>
      <span className="admin-photo-reason">{pick(...(failureReasons[failure.reason] ?? failureReasons.other))}</span>
      <time dir="ltr">{stamp(failure.time)}</time>
      <Duration ms={failure.durationMs} />
    </article>
  );
}
