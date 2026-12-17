# AtelierClean Media Studio (Auto-Pilot v2.0)

أداة متقدمة لمعالجة التصميمات المولدة بالذكاء الاصطناعي (**PNG** و**SVG**) تعمل بنظام **Auto-Pilot / Adaptive Preset Engine** لتحليل التصميم وتصنيفه تلقائياً، وتطبيق تعديل بشري آمن بدون تشويه، مع تنظيف الميتاداتا وكسر البصمة وإخراج ملفات مطابقة لأدوات التصميم الاحترافية.

## نظام Auto-Pilot التلقائي

1. **محرك التحليل (Image Analyzer)**:
   - حساب الألوان المكمّاة الفريدة (`uniqueColorsQuantized`) ونسبة المساحات المسطحة (`flatnessRatio`).
   - قياس حدة الحواف (`Laplacian Variance`) ونسبة الحواف الحادة.
   - كشف مناطق النصوص والحروف عبر كتل `8×8` عالية التباين (`hasTextLikely` و`textAreaRatio`).
   - تقدير الضوضاء الأصلية، درجة التدرجات (`gradientTextureScore`)، ونوع الشفافية (`transparent-subject` مقابل `white-solid-opaque`).

2. **التصنيف التلقائي (5 فئات)**:
   - **Flat Vector / Cartoon**: تعديل طفيف جداً (`Crop <= 0.3%`, `Grain <= 0.25%`) + تحويل الخلفية المصمتة إلى `RGB (ColorType 2)` + Profile `Affinity Designer` أو `Illustrator` + `SSIM > 0.985` وحجم `< 2MB`.
   - **Typography / Text-Heavy**: تصفير إجباري للدوران (`0°`) والـ Warp (`0px`) لحماية الحروف + `SSIM > 0.99`.
   - **Illustration / Painterly**: ملمس وGrain خفيف (`0.4%–0.8%`) + Profile `Procreate` أو `Inkscape` + `SSIM > 0.97`.
   - **Photorealistic / 3D / Complex AI Art**: تعديل متوازن + `Adobe Photoshop` XMP كامل + `SSIM > 0.96`.
   - **Hybrid**: قيم وسطية مع حماية النصوص إن وُجدت و`SSIM > 0.985`.

3. **Guardrails وإعادة المحاولة التلقائية (Auto-Dampening)**:
   - تقليص الشدة تلقائياً (`0.5x -> 0.2x -> Fallback`) إذا هبط `SSIM` دون حد الفئة.
   - تقطيع مقاطع `IDAT` إلى `65536 bytes` مع ضغط `zlib level 6–9` وتحويل `RGBA` المصمت إلى `RGB`.

---

## أمثلة أوامر Python CLI (Auto-Pilot)

```bash
cd python-cli
pip install -r requirements.txt

# 1) تشغيل Auto-Pilot التلقائي بالكامل (يحلل ويصنف ويختار الأداة والـ Preset تلقائياً)
python3 humanize_media.py input_design.png -o clean_output.png --audit-json audit.json

# 2) تثبيت Seed محدد لتكرار نفس النتيجة
python3 humanize_media.py mascot.png -o mascot_clean.png --seed 482910 --audit-json mascot_audit.json

# 3) تشغيل الوضع اليدوي المخصص مع التحقق الصارم من SSIM
python3 humanize_media.py poster.png -o poster_clean.png --manual \
  --profile photoshop --dpi 300 --crop 0.4 --rotation 0 --grain 0.3 --warp 0 \
  --verify-ssim 0.99 --audit-json poster_audit.json
```

### تشغيل الاختبارات
```bash
npx --yes tsx --test src/engine/engine.test.ts src/engine/autopilot.test.ts
python3 -m unittest discover -s python-cli/tests -v
```
