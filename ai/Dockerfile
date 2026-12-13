# خدمة قراءة الحروف (FastAPI + PyTorch). السياق: مجلد ai
# الشغل: docker build -t explore-hail-letters ai
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv/ai

# torch نسخة المعالج فقط (CPU): أخف بمئات الميجابايت من النسخة الافتراضية، والسيرفر ما فيه كرت شاشة.
# نثبتها قبل requirements.txt عشان pip يشوفها مثبتة ولا ينزل النسخة الثقيلة
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision

# opencv-python يحتاج مكتبات رسوميات مو موجودة في الصورة (libxcb وغيرها). على السيرفر نستخدم
# opencv-python-headless: نفس cv2 بدون واجهة رسومية، وأخف. نبدّل الاسم هنا فقط وrequirements.txt يبقى كما هو للتطوير
COPY requirements.txt .
RUN sed 's/^opencv-python[[:space:]]*$/opencv-python-headless/' requirements.txt > requirements.docker.txt \
    && pip install -r requirements.docker.txt

# الكود والنموذج المدرب فقط (بدون dataset ولا outputs ولا الاختبارات)
COPY src ./src
COPY models ./models

RUN useradd --system --uid 10002 --no-create-home reader
USER reader

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/', timeout=4).status == 200 else 1)"

# عامل واحد: النموذج ينحمّل في الذاكرة مرة وحدة، وأكثر من عامل يضاعف الذاكرة
CMD ["python", "-m", "uvicorn", "src.app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
