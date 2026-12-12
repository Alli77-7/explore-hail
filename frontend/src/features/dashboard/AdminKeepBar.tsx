// شريط «احتفظ بـ ___ يوم» وزر «احذف الكل»: مشترك بين صور القارئ ومحادثات أجا.
// الصفحة الأم تحفظ المدة وتحذف (الخادم يحذف القديم فوراً)، وهنا فقط الخانة والأزرار والتحقق من الرقم.
import { useEffect, useState, type FormEvent } from 'react';
import { useLanguage } from '../../hooks/useLanguage';
import { westernDigits } from './adminUi';

type Pair = [string, string]; // [إنجليزي، عربي]

type Props = {
  keepDays: number;
  hasItems: boolean;
  deleteAllLabel: Pair;
  note: Pair;
  onSave: (days: number) => void;
  onDeleteAll: () => void;
  onFail: (text: string) => void;
};

export default function AdminKeepBar({ keepDays, hasItems, deleteAllLabel, note, onSave, onDeleteAll, onFail }: Props) {
  const { pick } = useLanguage();
  const [days, setDays] = useState(String(keepDays));
  useEffect(() => setDays(String(keepDays)), [keepDays]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(westernDigits(days).trim());
    if (!Number.isInteger(value) || value < 1 || value > 3650) {
      return onFail(pick('Enter a whole number of days from 1 to 3650.', 'اكتب عدد أيام صحيح من 1 إلى 3650.'));
    }
    onSave(value);
  };

  return (
    <>
      <div className="admin-keep-tools">
        <form className="admin-keep-days" onSubmit={submit}>
          <label htmlFor="keep-days">{pick('Keep for', 'احتفظ بها')}</label>
          <input id="keep-days" className="input" inputMode="numeric" value={days} onChange={(event) => setDays(event.target.value)} />
          <span>{pick('days', 'يوم')}</span>
          <button type="submit" className="btn btn-ghost btn-sm">{pick('Save', 'حفظ')}</button>
        </form>
        <button type="button" className="btn btn-ghost btn-sm admin-keep-clear" onClick={onDeleteAll} disabled={!hasItems}>
          {pick(...deleteAllLabel)}
        </button>
      </div>
      <p className="admin-keep-note">{pick(...note)}</p>
    </>
  );
}
