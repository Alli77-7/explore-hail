#!/usr/bin/env bash
# نسخة احتياطية من قاعدة البيانات والصور المرفوعة (صور المزودين وصور قارئ الحروف).
#
# التشغيل من مجلد المشروع:   bash scripts/backup.sh
# على ويندوز: افتح Git Bash (ينزل مع Git) أو شغّله من جدولة المهام (انظر docs/HOME_SERVER_SETUP.md)
#
# يحفظ ملفين في مجلد backups/ (أو المجلد في BACKUP_DIR):
#   explore-hail-<التاريخ>-db.sql.gz       قاعدة البيانات
#   explore-hail-<التاريخ>-uploads.tar.gz  الصور المرفوعة
# ويحذف النسخ الأقدم من آخر KEEP نسخة (افتراضيًا 14).
#
# تنبيه: النسخة على نفس الجهاز ما تحميك لو خرب القرص أو انسرق الجهاز.
# انسخ مجلد backups/ بين فترة وفترة إلى فلاشة أو تخزين سحابي.

set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-backups}"
KEEP="${KEEP:-14}"
STAMP="$(date +%Y-%m-%d-%H%M)"

mkdir -p "$BACKUP_DIR"

# نكتب في ملف .part ثم نعيد تسميته، عشان لو فشل الأمر ما تبقى نسخة ناقصة تبدو سليمة
db_file="$BACKUP_DIR/explore-hail-$STAMP-db.sql.gz"
uploads_file="$BACKUP_DIR/explore-hail-$STAMP-uploads.tar.gz"
# لو فشل أي أمر نحذف الملفات الناقصة (.part)
trap 'rm -f -- "$db_file.part" "$uploads_file.part"' EXIT

echo "قاعدة البيانات..."
docker compose exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysqldump -u explore --single-transaction --no-tablespaces explore_hail' \
  | gzip > "$db_file.part"
mv "$db_file.part" "$db_file"

echo "الصور المرفوعة..."
# داخل sh -c: Git Bash على ويندوز يحرّف المسارات اللي تبدأ بـ / لو مرّت كوسيط مباشر
docker compose exec -T backend sh -c 'tar czf - -C /app uploads' > "$uploads_file.part"
mv "$uploads_file.part" "$uploads_file"

# الأحدث أولاً، ونحذف ما بعد آخر KEEP ملف من كل نوع
for pattern in '*-db.sql.gz' '*-uploads.tar.gz'; do
  ls -1t "$BACKUP_DIR"/$pattern 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do
    rm -f -- "$old"
  done
done

echo "تم:"
ls -lh "$db_file" "$uploads_file"
