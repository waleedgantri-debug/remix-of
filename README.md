# Remix of المتالق الاولى لغسيل السجاد اوف لاين

أنشئ تطبيق ويب متكامل (POS) لنظام نقطة بيع لمغسلة سجاد.

الميزات الأساسية:

1. شاشة الكاشير: إدخال رقم هاتف العميل (الحقل الأساسي والمميز للبحث) واسم العميل.

2. جدول السجاد: إدخال (نوع السجاد، الطول، العرض). يقوم النظام تلقائيًا بحساب: إجمالي الأمتار = الطول × العرض، والإجمالي بالدينار = إجمالي الأمتار × سعر المتر حسب النوع.

3. طريقة الدفع: خيار للاختيار بين "كاش" أو "عند الاستلام".

4. طباعة الفاتورة: تصميم متوافق مع الطابعات الحرارية 80mm يحتوي على كيو آر (QR Code) إجمالي للفاتورة.

5. كيو آر الملصقات: توليد ملصق صغير لكل سجادة يحتوي على QR Code فريد خاص بها.

6. تتبع الحالة للكاميرا: شاشة داخل الموقع تفتح كاميرا الهاتف، بمجرد مسح (Scan) الكيو آر الخاص بالسجادة، تتحول حالتها تلقائيًا في قاعدة البيانات إلى "جاهز للتسليم".

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/7caba165-c0cd-4868-a3a1-7e7f2f6feeb5).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
