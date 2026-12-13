// 05XXXXXXXX, 5XXXXXXXX, +9665XXXXXXXX, 009665XXXXXXXX (Arabic-Indic digits too) → 5XXXXXXXX, else null.
export function saudiMobile(value: string): string | null {
  const western = value.replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const match = western.replace(/\D/g, '').match(/^(?:00966|966|0)?(5\d{8})$/);
  return match ? match[1] : null;
}
