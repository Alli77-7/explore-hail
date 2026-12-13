// أجا: مساعد المنصة الذكي. يظهر في زاوية كل الصفحات العامة ويتكلم مع خادم أجا عبر السيرفر (/api/aja، انظر backend/src/ajaChats.js)
// الذي يمرّره إلى agent-aja ويحفظ المحادثات للأدمن.
import { useLocation, useNavigate } from 'react-router-dom';
import { Aja } from '@aja';
import { useLanguage } from '../../hooks/useLanguage';
import './aja-theme.css';

// لوحة الأدمن ما تحتاج مساعد سياحي
const HIDDEN_ON = ['/dashboard'];

export default function AjaAssistant() {
  const { lang, isArabic, pick } = useLanguage();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <Aja
      platform={pick('Explore Hail', 'منصة استكشف حائل')}
      // الطلبات تمر على السيرفر (/api/aja) وهو يمرّرها لخادم أجا، عشان تنحفظ المحادثات ويشوفها الأدمن
      agentUrl="/api/aja"
      language={lang}
      // المحادثات تنحفظ في جهاز الزائر نفسه، مو في الخادم، فالزوار ما يشوفون محادثات بعض
      history
      suggestions={
        isArabic
          ? ['وش أشهر المعالم التاريخية؟', 'أبي فندق في حائل', 'كم سعر دخول جبة؟']
          : ['What are the top historical sites?', 'I need a hotel in Hail', 'How much is Jubbah entry?']
      }
      hidden={HIDDEN_ON.some(path => pathname.startsWith(path))}
      onOpenLink={url => (url.startsWith('/') ? navigate(url) : window.open(url, '_blank', 'noopener'))}
    />
  );
}
