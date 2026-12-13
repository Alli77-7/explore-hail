# الباك اند (Express). السياق لازم يكون مجلد المشروع كله (مو backend) لأن سكربت البذر
# يقرأ ملف SQL من مجلد database/ اللي برا backend:
#   docker build -f backend/Dockerfile -t explore-hail-backend .
FROM node:24-slim

ENV NODE_ENV=production
WORKDIR /app

# المكتبات أولاً عشان الطبقة تنحفظ ما دام package-lock ما تغير
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
COPY backend/scripts ./scripts
# سكربت البذر (scripts/seed-production.js) يفتح ../../database/migrate_attraction_images.sql، أي /database داخل الصورة
COPY database/migrate_attraction_images.sql /database/migrate_attraction_images.sql

# الصور الجاهزة (صور المعالم، وصور الخدمات الافتراضية). تنتقل لمجلد uploads عند التشغيل (docker-entrypoint.sh)
COPY backend/uploads ./seed-uploads
COPY backend/docker-entrypoint.sh ./docker-entrypoint.sh

# uploads: صور يرفعها المزودون والأدمن. لازم تنربط بـ Volume دائم وإلا تضيع مع كل إعادة تشغيل.
# المجلد يخص مستخدم node عشان الباك اند يقدر يكتب فيه (وملف .vapid.json لو ما انحطت مفاتيح VAPID)
RUN mkdir -p uploads/services && chown -R node:node /app
USER node

EXPOSE 3000
VOLUME ["/app/uploads"]

# الصحة: أي رد من الباك اند يعني إنه شغال (قائمة المعالم تنقرأ من القاعدة أو من البيانات الجاهزة)
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/attractions').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]
