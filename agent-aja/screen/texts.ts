// Every word Aja shows on screen, in Arabic and English. The platform only
// passes its own name and, if it wants, its own welcome line and suggestions
// (AjaConfig in aja.tsx). The character's lines stay the same on every
// platform: that is part of the one approved Aja.

export type AjaLanguage = "ar" | "en";

const AR = {
  name: "أجا",
  subtitle: "مساعدك الذكي في {platform}",
  welcome:
    "أهلا! أنا أجا 😊 أقدر أساعدك في {platform}: أعرض لك بياناتك وأنفذ طلباتك. أي تعديل يطلع لك أول في بطاقة توافق عليها قبل التنفيذ.",
  suggestions: ["وش تقدر تسوي؟", "وش عندي اليوم؟", "ساعدني أبدأ"],
  placeholder: "اكتب طلبك…",
  attach: "إرفاق ملف",
  attachRemove: "إزالة المرفق",
  // The allowed types and size are each platform's (attachments={{ accept, maxBytes }}): never name them here.
  attachBadType: "نوع الملف غير مدعوم هنا.",
  attachTooBig: "حجم الملف أكبر من المسموح ({max}).",
  attachedOnly: "أرفقت ملفا",
  history: "المحادثات السابقة",
  historyEmpty: "ما فيه محادثات سابقة.",
  historyDelete: "حذف المحادثة",
  historyClear: "مسح الكل",
  historyNote: "تُحفظ وتنحذف بعد 30 يوم.",
  historyExpired: "انتهت صلاحية الطلب — اطلبه من جديد",
  historyNoteServer: "محفوظة في حسابك، وتنحذف تلقائيًا بعد المدة اللي تحددها المنصة.",
  send: "إرسال",
  thinking: "لحظة، أشيّك لك…",
  // Shown in turn while he works (a few seconds each), then the last one stays.
  thinkingSteps: ["لحظة، أشيّك لك…", "ثواني بس…", "معك، باقي شوي…"],
  megabytes: "ميغابايت",
  newChat: "محادثة جديدة",
  close: "إغلاق",
  resize: "تغيير عرض النافذة",
  cancel: "إلغاء",
  disclaimer: "المساعد قد يخطئ، راجع البطاقة قبل الموافقة.",
  confirmApprove: "موافق",
  confirmApproved: "✓ تمت الموافقة",
  confirmCancelled: "ألغي — لم ينفذ شيء",
  confirmExpired: "انتهت صلاحية هذا الطلب — اطلبه من جديد",
  confirmFailed: "تعذر التنفيذ — لم يتغير شيء",
  confirmSending: "جار التنفيذ...",
  open: "افتح",
  download: "تحميل",
  rateUp: "رد مفيد",
  rateDown: "رد غير مفيد",
  // The morning summary: the greeting changes after midday.
  briefingMorning: "صباح الخير ☀️ هذا اللي ينتظرك",
  briefingDay: "هذا اللي ينتظرك 📌",
  briefingLate: "متأخر",
  briefingAction: "يحتاج إجراء",
  briefingToday: "اليوم",
  briefingDismiss: "إخفاء الملخص",
  failed: "تعذر الوصول إلى أجا. حاول مرة أخرى.",
  // The character's own lines.
  companionHello: "أنا أجا، محتاج مساعدة؟",
  companionNewReply: "رد جديد من أجا",
  companionOpenChat: "أجا، المساعد الذكي: افتح المحادثة",
};

const EN: typeof AR = {
  name: "Aja",
  subtitle: "Your AI assistant in {platform}",
  welcome:
    "Hi! I'm Aja 😊 I can help you in {platform}: show your data and carry out your requests. Any change shows up first as a card you approve before it runs.",
  suggestions: ["What can you do?", "What do I have today?", "Help me get started"],
  placeholder: "Type a request…",
  attach: "Attach a file",
  attachRemove: "Remove attachment",
  attachBadType: "This file type is not supported here.",
  attachTooBig: "The file is larger than allowed ({max}).",
  attachedOnly: "I attached a file",
  history: "Past chats",
  historyEmpty: "No past chats.",
  historyDelete: "Delete chat",
  historyClear: "Clear all",
  historyNote: "Kept and deleted after 30 days.",
  historyExpired: "This request expired — ask again",
  historyNoteServer: "Kept with your account, and deleted automatically after the period the platform sets.",
  send: "Send",
  thinking: "One moment, checking…",
  thinkingSteps: ["One moment, checking…", "Just a few seconds…", "Still on it, almost there…"],
  megabytes: "MB",
  newChat: "New chat",
  close: "Close",
  resize: "Resize the window",
  cancel: "Cancel",
  disclaimer: "The assistant can make mistakes. Review the card before approving.",
  confirmApprove: "Approve",
  confirmApproved: "✓ Approved",
  confirmCancelled: "Cancelled — nothing was done",
  confirmExpired: "This request expired — ask again",
  confirmFailed: "Could not carry it out — nothing changed",
  confirmSending: "Carrying it out...",
  open: "Open",
  download: "Download",
  rateUp: "Helpful reply",
  rateDown: "Unhelpful reply",
  briefingMorning: "Good morning ☀️ Here's what's waiting",
  briefingDay: "Here's what's waiting 📌",
  briefingLate: "Overdue",
  briefingAction: "Needs action",
  briefingToday: "Today",
  briefingDismiss: "Hide the summary",
  failed: "Couldn't reach Aja. Try again.",
  companionHello: "I'm Aja, need a hand?",
  companionNewReply: "New reply from Aja",
  companionOpenChat: "Aja, the AI assistant: open the chat",
};

export type AjaTexts = typeof AR;

export function ajaTexts(language: AjaLanguage, platform: string): AjaTexts {
  const base = language === "en" ? EN : AR;
  return {
    ...base,
    subtitle: base.subtitle.replace("{platform}", platform),
    welcome: base.welcome.replace("{platform}", platform),
  };
}

