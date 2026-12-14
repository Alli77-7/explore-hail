// محادثات أجا داخل تبويب الذكاء الاصطناعي: الأدمن يشوف قائمة المحادثات، يفتح أي واحدة ويقرأ الرسائل
// (ومدة كل رد، وسبب فشل السؤال اللي أجا ما رد عليه)، يشوف الردود اللي قيّمها الزائر 👎،
// ويتحكم في مدة الاحتفاظ ويحذف. هذي القائمة الوحيدة لأجا، ما فيه قائمة طلبات ثانية.
// السيرفر في backend/src/ajaChats.js
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdminRequestError,
  deleteAjaChat,
  deleteAllAjaChats,
  getAjaChat,
  getAjaChats,
  saveAjaKeepDays,
  type AjaChat,
  type AjaChats,
  type AjaMessage,
} from '../../services/admin';
import { useLanguage } from '../../hooks/useLanguage';
import { errorText, failureReasons } from './adminUi';
import AdminKeepBar from './AdminKeepBar';

const PAGE_SIZE = 25;
const dayOf = (date: Date) => date.toLocaleDateString('en-CA');
const stamp = (seconds: number) => {
  const date = new Date(seconds * 1000);
  return `${dayOf(date)} ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

type Pair = [string, string]; // [إنجليزي، عربي]

// رسالة القائمة الفاضية لكل فلتر
const emptyText: Record<'all' | 'down' | 'failed', Pair> = {
  all: ['No chats yet', 'لا توجد محادثات بعد'],
  down: ['No thumbs down', 'ما فيه تقييم 👎'],
  failed: ['No failures', 'ما فيه فشل'],
};
const emptyHint: Record<'all' | 'down' | 'failed', Pair> = {
  all: ['Chats with Aja from now on show up here.', 'تظهر هنا محادثات الزوار مع أجا من الآن فصاعدًا.'],
  down: ['Chats where a visitor rated a reply 👎 show up here.', 'تظهر هنا المحادثات اللي قيّم فيها الزائر رد أجا 👎.'],
  failed: ['Chats where Aja could not answer show up here.', 'تظهر هنا المحادثات اللي أجا ما قدر يرد فيها.'],
};

type Props = {
  onDone: (text: string) => void;
  onFail: (text: string) => void;
  onSignedOut: () => void; // انتهت الجلسة
};

export default function AdminAjaChats(props: Props) {
  const { pick } = useLanguage();
  // الدوال تتغير مع كل رسم للصفحة الأم: نقرأ آخر نسخة منها بدون ما نعيد تحميل المحادثات
  const latest = useRef(props);
  latest.current = props;
  const onDone = (text: string) => latest.current.onDone(text);
  const onFail = (text: string) => latest.current.onFail(text);

  const [data, setData] = useState<AjaChats | null>(null);
  const [filter, setFilter] = useState<'all' | 'down' | 'failed'>('all'); // كل المحادثات، اللي فيها 👎، أو اللي فيها فشل
  const [shown, setShown] = useState(PAGE_SIZE);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AjaMessage[] | null>(null);

  const handle = useCallback((error: unknown, fallback: string) => {
    if (error instanceof AdminRequestError && (error.status === 401 || error.status === 403)) return latest.current.onSignedOut();
    latest.current.onFail(errorText(error, fallback));
  }, []);

  const load = useCallback(async () => {
    try {
      setData(await getAjaChats());
    } catch (error) {
      handle(error, pick('Could not load the chats', 'تعذر تحميل المحادثات'));
    }
  }, [handle, pick]);

  useEffect(() => { load(); }, [load]);

  const open = async (chat: AjaChat) => {
    if (openId === chat.id) return setOpenId(null);
    setOpenId(chat.id);
    setMessages(null);
    try {
      setMessages(await getAjaChat(chat.id));
    } catch (error) {
      setOpenId(null);
      handle(error, pick('Could not open the chat', 'تعذر فتح المحادثة'));
    }
  };

  const remove = async (chat: AjaChat) => {
    if (!window.confirm(pick('This chat will be deleted for good.\nAre you sure?', 'ستُحذف هذه المحادثة نهائيًا.\nهل أنت متأكد؟'))) return;
    try {
      await deleteAjaChat(chat.id);
      onDone(pick('Chat deleted', 'انحذفت المحادثة'));
      setOpenId(null);
      await load();
    } catch (error) {
      handle(error, pick('Could not delete the chat', 'تعذر حذف المحادثة'));
    }
  };

  const removeAll = async () => {
    if (!data?.total) return;
    if (!window.confirm(pick(`All ${data.total} chats will be deleted for good, even the ones with a thumbs down.\nAre you sure?`, `ستُحذف كل المحادثات (${data.total}) نهائيًا، حتى اللي فيها 👎.\nهل أنت متأكد؟`))) return;
    try {
      await deleteAllAjaChats();
      onDone(pick('All chats deleted', 'انحذفت كل المحادثات'));
      setOpenId(null);
      await load();
    } catch (error) {
      handle(error, pick('Could not delete the chats', 'تعذر حذف المحادثات'));
    }
  };

  const saveDays = async (value: number) => {
    try {
      const { deleted } = await saveAjaKeepDays(value);
      onDone(deleted
        ? pick(`Saved. ${deleted} old messages were deleted.`, `انحفظت المدة، وانحذفت ${deleted} من الرسائل القديمة.`)
        : pick('Saved the keeping time.', 'انحفظت المدة.'));
      await load();
    } catch (error) {
      handle(error, pick('Could not save', 'تعذر الحفظ'));
    }
  };

  const all = data?.chats ?? [];
  const downCount = all.filter((chat) => chat.down > 0).length;
  const failedCount = all.filter((chat) => chat.failed > 0).length;
  const chats = all.filter((chat) => filter === 'all' || (filter === 'down' ? chat.down > 0 : chat.failed > 0));
  const chooseFilter = (value: typeof filter) => { setFilter(value); setShown(PAGE_SIZE); };

  return (
    <section className="dashboard-panel">
      <div className="admin-list-heading">
        <div>
          <p className="dashboard-eyebrow">{pick('Visible to admins only', 'تظهر للأدمن فقط')}</p>
          <h2>
            {pick('Chats with Aja', 'محادثات أجا')} <span className="admin-count">{data?.total ?? 0}</span>
          </h2>
        </div>
      </div>

      <AdminKeepBar
        keepDays={data?.keepDays ?? 100}
        hasItems={Boolean(data?.total)}
        deleteAllLabel={['Delete all chats', 'احذف كل المحادثات']}
        note={['Older chats are deleted automatically. Chats with a thumbs down are kept until you delete them.', 'المحادثات الأقدم من المدة تنحذف تلقائيًا. اللي فيها تقييم 👎 تبقى لين تحذفها أنت.']}
        onSave={saveDays}
        onDeleteAll={removeAll}
        onFail={onFail}
      />

      <div className="admin-chips" role="group" aria-label={pick('Filter chats', 'تصفية المحادثات')}>
        <button type="button" className={filter === 'all' ? 'is-active' : ''} onClick={() => chooseFilter('all')}>{pick('All', 'الكل')}</button>
        <button type="button" className={filter === 'down' ? 'is-active' : ''} onClick={() => chooseFilter('down')}>
          {pick('With a thumbs down', 'فيها 👎')} ({downCount})
        </button>
        <button type="button" className={filter === 'failed' ? 'is-active' : ''} onClick={() => chooseFilter('failed')}>
          {pick('With a failure', 'فيها فشل')} ({failedCount})
        </button>
      </div>

      {data && chats.length === 0 && (
        <div className="admin-empty">
          <strong>{emptyText[filter][0] ? pick(...(emptyText[filter] as Pair)) : ''}</strong>
          <p>{pick(...emptyHint[filter])}</p>
        </div>
      )}

      <div className="admin-rows">
        {chats.slice(0, shown).map((chat) => (
          <article className="admin-chat" key={chat.id}>
            <button type="button" className="admin-chat-head" onClick={() => open(chat)} aria-expanded={openId === chat.id}>
              <time dir="ltr">{stamp(chat.time)}</time>
              <strong>{chat.first || '—'}</strong>
              <span className="admin-chat-meta">
                {pick(`${chat.messages} messages`, `${chat.messages} رسالة`)}
                {chat.failed > 0 && <b className="is-down"> ⚠ {pick(`${chat.failed} failed`, `فشل ${chat.failed}`)}</b>}
                {chat.down > 0 && <b className="is-down"> 👎 {chat.down}</b>}
                {chat.up > 0 && <b> 👍 {chat.up}</b>}
              </span>
            </button>
            {openId === chat.id && (
              <div className="admin-chat-body">
                {!messages && <div className="admin-skeleton" />}
                {messages?.map((message) => (
                  <div key={message.id} className={`admin-bubble is-${message.role}${message.rating === 'down' ? ' is-down' : ''}`}>
                    <small>
                      {message.role === 'user' ? pick('Visitor', 'الزائر') : pick('Aja', 'أجا')}
                      {message.rating && <> · {message.rating === 'down' ? '👎' : '👍'}</>}
                    </small>
                    <p>{message.content}</p>
                    {message.durationMs !== null && <span className="admin-bubble-note">{(message.durationMs / 1000).toFixed(1)} {pick('s', 'ث')}</span>}
                    {message.failure && (
                      <span className="admin-bubble-note is-failed">
                        {pick('Aja did not answer: ', 'أجا ما رد: ')}{pick(...(failureReasons[message.failure] ?? failureReasons.other))}
                      </span>
                    )}
                  </div>
                ))}
                <button type="button" className="admin-link-danger" onClick={() => remove(chat)}>{pick('Delete this chat', 'احذف هذه المحادثة')}</button>
              </div>
            )}
          </article>
        ))}
      </div>
      {chats.length > shown && (
        <button type="button" className="btn btn-ghost btn-sm admin-more" onClick={() => setShown((value) => value + PAGE_SIZE)}>
          {pick('Show more', 'عرض المزيد')}
        </button>
      )}
    </section>
  );
}
