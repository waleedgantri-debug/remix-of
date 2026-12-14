import { readSigningKey, mobileLicense } from './mobile-signing.mjs';
import { LICENSE_PUBLIC_KEY } from '../license-public.mjs';

const $ = id => document.getElementById(id);
let key;
let generation = 0;
const message = (text, error = false) => {
  $('status').textContent = text;
  $('status').classList.toggle('error', error);
};
function clearResult() {
  $('code').value = '';
  $('result').hidden = true;
}
function lock() {
  generation++;
  key?.fill(0);
  key = undefined;
  $('keyfile').value = '';
  $('key-state').textContent = 'المفتاح غير مفتوح';
  $('generate').disabled = true;
  clearResult();
}
$('keyfile').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  lock();
  if (file) await openFile(file);
});
async function openFile(file) {
  const current = generation;
  try {
    if (file.size > 4096) throw new Error('الملف ليس مفتاح تفعيل صالحاً.');
    const imported = readSigningKey(await file.text(), LICENSE_PUBLIC_KEY);
    if (current !== generation) { imported.fill(0); return; }
    key = imported;
    $('key-state').textContent = 'المفتاح جاهز لهذه الجلسة';
    $('generate').disabled = false;
    message('جاهز لتوليد كود الزبون.');
  } catch (error) { message(error.message, true); }
}
$('generate').addEventListener('click', () => {
  clearResult();
  try {
    $('code').value = mobileLicense($('device').value, key);
    $('result').hidden = false;
    message('تم توليد الكود بنجاح.');
  } catch (error) { message(error.message, true); }
});
$('device').addEventListener('input', clearResult);
$('lock').addEventListener('click', () => { lock(); message('تم قفل الأداة ومسح المفتاح من الجلسة.'); });
$('copy').addEventListener('click', async () => {
  const code = $('code');
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(code.value);
    message('تم نسخ الكود.');
  } catch {
    code.focus(); code.select(); code.setSelectionRange(0, code.value.length);
    if (document.execCommand('copy')) message('تم نسخ الكود.');
    else message('الكود محدد؛ اضغط عليه مطولاً واختار نسخ.');
  }
});
window.addEventListener('pagehide', lock);