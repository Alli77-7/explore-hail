// البانر الداكن أعلى كل صفحة داخلية (المعالم، الحجز، الترجمة، المخطط)
import { useScrollReveal } from '../../../hooks/useScrollReveal';
import { classNames } from '../../../utils/helpers';
import './PageHeader.css';

interface PageHeaderProps {
  eyebrow: string;
  title: string;
  text: string;
  compact?: boolean; // بانر أقصر للصفحات اللي المهم فيها الأداة اللي تحته
}

export default function PageHeader({ eyebrow, title, text, compact }: PageHeaderProps) {
  const ref = useScrollReveal<HTMLElement>();

  return (
    <header ref={ref} className={classNames('page-header', compact && 'page-header-compact', 'reveal')}>
      <span className="page-header-eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{text}</p>
    </header>
  );
}
