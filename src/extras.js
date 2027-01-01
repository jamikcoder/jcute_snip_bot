// src\extras.js
import express from 'express';
import { prisma } from './db.js';
import { SERVICES } from './catalog.js';

export const extras = express.Router();
const ADMIN_ID = String(process.env.ADMIN_TELEGRAM_ID || '719139730').replace(/["'\s]/g, '');
const fail = (res, code, error) => res.status(code).json({ error });
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error('Extras xatosi:', req.path, e);
  fail(res, 500, "Server xatosi. Qayta urinib ko'ring.");
});
const findUser = async (req) =>
  req.tgId ? prisma.user.findUnique({ where: { telegramId: BigInt(req.tgId) } }) : null;


// ===== Adminga xabar =====
const contactTimes = new Map();

extras.post('/contact-admin', wrap(async (req, res) => {
  const user = await findUser(req);
  if (!user) return fail(res, 401, "Avval ro'yxatdan o'ting.");
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return fail(res, 400, 'Xabar yozing.');
  if (Date.now() - (contactTimes.get(user.id) || 0) < 60000) {
    return fail(res, 429, '1 daqiqadan keyin qayta yuboring.');
  }
  const r = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: ADMIN_ID,
      text: `✉️ Mijozdan xabar\n👤 ${user.firstName} ${user.lastName}\n📞 ${user.phone}\n\n${text}`
    })
  });
  if (!r.ok) return fail(res, 502, "Xabar yuborilmadi. Keyinroq urinib ko'ring.");
  contactTimes.set(user.id, Date.now());
  res.json({ ok: true });
}));

// ===== Bekor qilinganlar: faqat oxirgi 7 kun =====
extras.get('/admin/cancelled', wrap(async (req, res) => {
  if (req.tgId !== ADMIN_ID) return fail(res, 403, 'Admin ruxsati kerak.');
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const rows = await prisma.booking.findMany({
    where: { status: 'CANCELLED', updatedAt: { gte: weekAgo }, date: { gte: weekAgo } },
    include: { user: true },
    orderBy: { updatedAt: 'desc' }
  });
  res.json({
    items: rows.map((b) => ({
      id: b.id,
      date: b.date.toISOString().slice(0, 10),
      startTime: b.startTime,
      endTime: b.endTime,
      firstName: b.user.firstName,
      lastName: b.user.lastName,
      phone: b.user.phone,
      reason: b.cancellationReason || '',
      at: b.updatedAt
    }))
  });
}));


// Saqlangan narxlarni bazadan yuklash
let loaded;
const ensurePrices = () => (loaded ??= prisma.servicePrice.findMany()
  .then((rows) => rows.forEach((r) => {
    const s = SERVICES.find((x) => x.id === r.id);
    if (s) s.price = r.price;
  }))
  .catch((e) => { loaded = undefined; console.error('Narx yuklash xatosi:', e.message); }));
extras.use((_req, _res, next) => { ensurePrices().then(() => next()); });

extras.post('/admin/prices', wrap(async (req, res) => {
  if (req.tgId !== ADMIN_ID) return fail(res, 403, 'Admin ruxsati kerak.');
  const list = Object.entries(req.body.prices || {}).map(([id, v]) => ({
    s: SERVICES.find((x) => x.id === id), price: Number(v)
  }));
  if (!list.length || list.some((x) => !x.s || !Number.isInteger(x.price) || x.price < 1000 || x.price > 10000000)) {
    return fail(res, 400, "Narx 1 000 dan 10 000 000 gacha butun son bo'lsin.");
  }
  await prisma.$transaction(list.map(({ s, price }) => prisma.servicePrice.upsert({
    where: { id: s.id }, update: { price }, create: { id: s.id, price }
  })));
  list.forEach(({ s, price }) => { s.price = price; });
  res.json({ ok: true });
}));

extras.post('/profile', wrap(async (req, res) => {
  const user = await findUser(req);
  if (!user) return fail(res, 401, "Avval ro'yxatdan o'ting.");
  const clean = (v) => String(v || '').trim().replace(/\s+/g, ' ');
  const valid = (v) => /^[\p{L}\p{M}'’`.\- ]{2,40}$/u.test(v);
  const firstName = clean(req.body.firstName);
  const lastName = clean(req.body.lastName);
  if (!valid(firstName) || !valid(lastName)) return fail(res, 400, "Ism yoki familiya noto'g'ri.");
  await prisma.user.update({ where: { id: user.id }, data: { firstName, lastName } });
  res.json({ ok: true });
}));

// ===== Gemini AI =====
const MODELS = [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash'].filter(Boolean);
const PROMPT = `Sen "jcute_snip" barbershopining AI yordamchisisan. Soch, soqol, teri parvarishi, soch to'kilishi va shampunlar haqida qisqa, aniq va ishonchli javob ber. Tibbiy tashxis qo'yma, jiddiy holatda dermatologga yo'nalt. Bilmasang ochiq ayt. Narx va bo'sh vaqtni to'qima, ilova bo'limlariga yo'nalt.`;
const last = new Map();

extras.post('/ai-assistant', wrap(async (req, res) => {
  const user = await findUser(req);
  if (!user) return fail(res, 401, "Avval ro'yxatdan o'ting.");
  const key = String(process.env.GEMINI_API_KEY || '').replace(/["'\s]/g, '');
  if (!key) return fail(res, 503, "AI sozlanmagan: GEMINI_API_KEY yo'q.");
  const message = String(req.body.message || '').trim().slice(0, 2000);
  if (!message) return fail(res, 400, 'Xabar yozing.');
  if (Date.now() - (last.get(user.id) || 0) < 3000) return fail(res, 429, 'Biroz kuting.');
  last.set(user.id, Date.now());

  const past = (await prisma.aiMessage.findMany({
    where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 10
  })).reverse();
  while (past.length && past[0].role !== 'user') past.shift();
  const contents = [...past, { role: 'user', text: message }]
    .map((m) => ({ role: m.role, parts: [{ text: m.text }] }));
  const language = req.body.lang === 'ru' ? 'rus' : "o'zbek (lotin)";

  let detail = '';
  for (const model of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: `${PROMPT}\nJavob tili: ${language}.` }] },
          contents
        }),
        signal: AbortSignal.timeout(30000)
      });
      const data = await r.json();
      if (r.ok) {
        const reply = data.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
        if (!reply) { detail = `${model}: bo'sh javob`; continue; }
        await prisma.aiMessage.createMany({ data: [
          { userId: user.id, role: 'user', text: message, createdAt: new Date() },
          { userId: user.id, role: 'model', text: reply, createdAt: new Date(Date.now() + 1) }
        ] });
        return res.json({ reply });
      }
      detail = `${model}: ${r.status} ${data.error?.message || ''}`;
      console.error('Gemini:', detail);
      if ([400, 401, 403].includes(r.status)) break;
    } catch (e) {
      detail = `${model}: ${e.message}`;
      console.error('Gemini:', detail);
    }
  }
  fail(res, 502, 'AI javob bera olmadi. ' + (req.tgId === ADMIN_ID ? detail.slice(0, 250) : ''));
}));