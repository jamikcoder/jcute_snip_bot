(() => {
  const app = document.getElementById('app');
  const L = () => (localStorage.getItem('jcute_lang') === 'ru' ? 1 : 0);
  const T = {
    edit: ["✏️ Ismni o'zgartirish", '✏️ Изменить имя'],
    first: ['Ism', 'Имя'], last: ['Familiya', 'Фамилия'],
    save: ['Saqlash', 'Сохранить'], close: ['Yopish', 'Закрыть'],
    prices: ["💰 Narxlarni o'zgartirish", '💰 Изменить цены'],
    saved: ['Saqlandi ✅', 'Сохранено ✅']
  };
  const t = (k) => T[k][L()];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  async function call(url, body) {
    const r = await fetch('/api' + url, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', 'x-telegram-init-data': window.Telegram?.WebApp?.initData || '' },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error);
    return data;
  }

  function toast(text) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.className = '';
    el.style.display = 'block';
    setTimeout(() => (el.style.display = 'none'), 3000);
  }

// ===== Adminga xabar tugmasi =====
(() => {
  const app = document.getElementById('app');
  const tr = (uz, ru) => (localStorage.getItem('jcute_lang') === 'ru' ? ru : uz);

  function say(text) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.className = '';
    el.style.display = 'block';
    setTimeout(() => (el.style.display = 'none'), 3000);
  }

  function openForm() {
    const modal = document.getElementById('modal');
    modal.innerHTML = `<div class="overlay"><div class="sheet">
      <h2>${tr('Adminga xabar', 'Сообщение админу')}</h2>
      <textarea id="c-text" maxlength="1000" placeholder="${tr('Xabaringizni yozing...', 'Напишите сообщение...')}"></textarea>
      <div class="row" style="margin-top:14px">
        <button id="c-close">${tr('Yopish', 'Закрыть')}</button>
        <button class="primary" id="c-send">${tr('Yuborish', 'Отправить')}</button>
      </div>
    </div></div>`;
    const send = document.getElementById('c-send');
    document.getElementById('c-close').onclick = () => (modal.innerHTML = '');
    send.onclick = async () => {
      const text = document.getElementById('c-text').value.trim();
      if (!text) return say(tr('Xabar yozing.', 'Напишите сообщение.'));
      send.disabled = true;
      try {
        const r = await fetch('/api/contact-admin', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-telegram-init-data': window.Telegram?.WebApp?.initData || ''
          },
          body: JSON.stringify({ text })
        });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        modal.innerHTML = '';
        say(tr('Xabar yuborildi ✅', 'Сообщение отправлено ✅'));
      } catch (e) {
        say(e.message);
        send.disabled = false;
      }
    };
  }

  function addButton() {
    const page = app.querySelector('.page');
    if (!page?.querySelector('[data-setlang]') || page.querySelector('#x-contact')) return;
    const btn = document.createElement('button');
    btn.id = 'x-contact';
    btn.textContent = tr('✉️ Adminga xabar yuborish', '✉️ Написать админу');
    btn.style.cssText = 'width:100%;margin-top:10px';
    btn.onclick = openForm;
    page.querySelector('section.card').appendChild(btn);
  }

  new MutationObserver(addButton).observe(app, { childList: true });
  addButton();
})();


  async function openName() {
    try {
      const { user } = await call('/me');
      const modal = document.getElementById('modal');
      modal.innerHTML = `<div class="overlay"><div class="sheet">
        <label class="l">${t('first')}</label><input id="x-first" maxlength="40" value="${esc(user.firstName)}">
        <label class="l">${t('last')}</label><input id="x-last" maxlength="40" value="${esc(user.lastName)}">
        <div class="row" style="margin-top:14px"><button id="x-close">${t('close')}</button><button class="primary" id="x-save">${t('save')}</button></div>
      </div></div>`;
      document.getElementById('x-close').onclick = () => (modal.innerHTML = '');
      document.getElementById('x-save').onclick = async () => {
        try {
          await call('/profile', {
            firstName: document.getElementById('x-first').value,
            lastName: document.getElementById('x-last').value
          });
          modal.innerHTML = '';
          toast(t('saved'));
          window.dispatchEvent(new Event('hashchange'));
        } catch (e) { toast(e.message); }
      };
    } catch (e) { toast(e.message); }
  }

  async function addPrices(page) {
    const card = document.createElement('section');
    card.className = 'card';
    card.id = 'x-prices';
    page.querySelector('section.card').after(card);
    try {
      const { services } = await call('/config');
      card.innerHTML = `<h3>${t('prices')}</h3>` + services.map((s) =>
        `<label class="l">${esc(L() ? s.nameRu : s.name)}</label><input type="number" inputmode="numeric" data-id="${s.id}" value="${s.price}">`
      ).join('') + `<button class="cta">${t('save')}</button>`;
      card.querySelector('.cta').onclick = async () => {
        const prices = Object.fromEntries([...card.querySelectorAll('input')].map((i) => [i.dataset.id, Number(i.value)]));
        try {
          await call('/admin/prices', { prices });
          toast(t('saved'));
          setTimeout(() => location.reload(), 900);
        } catch (e) { toast(e.message); }
      };
    } catch (e) { card.textContent = e.message; }
  }

  function enhance() {
    const page = app.querySelector('.page');
    if (!page) return;
    if (page.querySelector('[data-setlang]') && !page.querySelector('#x-name')) {
      const btn = document.createElement('button');
      btn.id = 'x-name';
      btn.textContent = t('edit');
      btn.style.cssText = 'width:100%;margin-top:12px';
      btn.onclick = openName;
      page.querySelector('section.card').appendChild(btn);
    }
    if (page.querySelector('#bcSend') && !page.querySelector('#x-prices')) addPrices(page);
  }
  new MutationObserver(enhance).observe(app, { childList: true });
  enhance();
})();