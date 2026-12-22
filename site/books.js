const $ = selector => document.querySelector(selector);
const notice = $('#shop-notice');
const shipping = $('#shipping');
const payment = $('#payment');
const money = cents => '$' + (cents / 100).toFixed(2);
const deliveryDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
});

function deliveryText(dates) {
  const [first, last = first] = dates.split(' – ').map(day => new Date(day));
  return 'Estimated delivery ' + deliveryDate.formatRange(first, last);
}

async function api(path, data) {
  const response = await fetch('/api/books/' + path, {
    method: data ? 'POST' : 'GET',
    headers: data ? {'Content-Type': 'application/json'} : {},
    body: JSON.stringify(data),
    cache: 'no-store',
    redirect: 'error'
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Error(result?.error || 'Please try again in a moment.');
  return result;
}

function text(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content;
  return node;
}

function showError(error) {
  $('#error').textContent = error.message;
  $('#error').focus();
}

function displayBook({id, title, format, pages, draft, quantity}) {
  $('#cover').src = id === 'sudocode' ? '/assets/sudocode-cover.png'
    : 'https://the-book-of-we.org/_wtn/' + id + '-hardback.jpg';
  $('#title').textContent = title;
  $('#format').textContent = [quantity && (quantity + (quantity === 1 ? ' copy' : ' copies')),
    pages + ' pages', format].filter(Boolean).join(' · ');
  $('.draft').hidden = !draft;
  $('.order-layout').hidden = false;
}

function announce(mode, open) {
  notice.textContent = !open ? 'Ordering is currently paused.' :
    mode === 'sandbox' ? 'Test checkout only. Use sample details. No charges or shipments.' : '';
}

async function checkout(token, choice, button) {
  if (button.disabled) return;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Opening Stripe…';
  shipping.inert = payment.inert = true;
  $('#error').textContent = '';
  try {
    const {url} = await api(token + '/checkout', choice);
    if (new URL(url).origin !== 'https://checkout.stripe.com') throw Error('Please refresh your order.');
    history.replaceState(null, '', '/order#order=' + token);
    location.assign(url);
  } catch (error) {
    button.textContent = label;
    button.disabled = shipping.inert = payment.inert = false;
    showError(error);
  }
}

function chooseDelivery(order, options, sandbox) {
  const rates = $('#rates');
  const button = payment.querySelector('button');
  const {title, draft, quantity} = order.config;
  function select(option) {
    const amounts = $('#amounts');
    amounts.replaceChildren();
    for (const [label, amount] of [
      [quantity + ' × ' + title + ' (incl. processing)', option.bookCents],
      ['Shipping', option.shippingCents], ['Lulu tax', option.taxCents],
      ['Total (USD)', option.totalCents]
    ]) amounts.append(text('dt', label), text('dd', money(amount)));
    payment.querySelector('[type=checkbox]').checked = false;
    button.textContent = (sandbox ? 'Test checkout · ' : 'Pay ') + money(option.totalCents) + ' with Stripe';
  }
  rates.replaceChildren();
  for (const [i, option] of options.entries()) {
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'method';
    radio.value = option.id;
    radio.checked = i === 0;
    radio.onchange = () => select(option);
    const label = document.createElement('label');
    const description = text('span', option.name);
    description.prepend(text('strong', money(option.shippingCents)));
    if (option.delivery) description.append(text('small', deliveryText(option.delivery)));
    label.append(radio, description);
    rates.append(label);
  }
  select(options[0]);
  $('#confirm').textContent = 'I’ve checked the address and total.' +
    (draft ? ' I understand this is a rough draft still partially in progress.' : '');
  payment.onsubmit = event => {
    event.preventDefault();
    if (!payment.hidden) checkout(order.token, {option: payment.elements.method.value}, button);
  };
  payment.hidden = false;
  $('#delivery').focus();
}

function takeOrder(book, sandbox) {
  const fields = shipping.elements;
  // ISO 3166-1 alpha-2 codes. Lulu still checks service for the exact address.
  const destinations = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');
  const territory = new Intl.DisplayNames(['en'], {type: 'region'});
  const countries = fields.country_code;
  for (const code of destinations.sort((a, b) => territory.of(a).localeCompare(territory.of(b))))
    countries.add(new Option(territory.of(code), code));
  countries.value = 'US';

  const sample = $('#sample');
  sample.hidden = !sandbox;
  if (sandbox) {
    for (const field of fields) field.autocomplete = 'off';
    sample.onclick = () => {
      for (const [name, value] of Object.entries({
        name: 'Test Reader', phone_number: '+1 202 555 0112', email: 'reader@example.org',
        country_code: 'US', street1: '101 Independence Ave SE', street2: '',
        city: 'Washington', state_code: 'DC', postcode: '20540-0002'
      })) fields.namedItem(name).value = value;
      shipping.dispatchEvent(new Event('input'));
    };
  }
  // Retry an interrupted request with the same key. A different quantity
  // starts a fresh order, while address corrections simply get a new quote.
  let quantity, requestId, order;
  shipping.oninput = () => {
    payment.hidden = true;
    $('#error').textContent = '';
  };
  shipping.onsubmit = async event => {
    event.preventDefault();
    if (shipping.inert || shipping.hidden) return;
    const {quantity: copies, email, ...address} = Object.fromEntries(new FormData(shipping));
    if (quantity !== Number(copies)) {
      quantity = Number(copies);
      requestId = crypto.randomUUID();
      order = null;
    }
    const button = shipping.querySelector('.button');
    shipping.inert = payment.hidden = true;
    $('#error').textContent = '';
    button.textContent = 'Checking delivery options…';
    try {
      order ??= await api('start', {book: book.id, revision: book.revision, quantity, requestId});
      if (order.mode !== (sandbox ? 'sandbox' : 'live')) throw Error('Ordering has changed. Reload before continuing.');
      const {options} = await api(order.token + '/quote', {email, address});
      if (!options?.length) throw Error('No delivery options for this address.');
      chooseDelivery(order, options, sandbox);
    } catch (error) {
      showError(error);
    } finally {
      shipping.inert = false;
      button.textContent = 'Get delivery options';
    }
  };
  shipping.hidden = false;
}

async function receipt(token, catalog) {
  const order = await api(token);
  const sandbox = order.mode === 'sandbox';
  announce(order.mode, true);
  $('#shop-title').textContent = sandbox ? 'Test order' : 'Your order';
  $('#number').textContent = 'Order ' + order.number;
  displayBook({...order.config, id: order.config.book, pages: order.pages});
  $('#change').hidden = true;
  $('#receipt').hidden = false;
  const resume = $('#resume');
  resume.hidden = !catalog.ordering || catalog.mode !== order.mode || order.status !== 'checkout';
  resume.textContent = sandbox ? 'Resume test checkout' : 'Resume Stripe checkout';
  resume.onclick = () => checkout(token, {}, resume);

  const status = $('#status');
  status.replaceChildren(text('p', order.message));
  if (Number.isFinite(order.totalCents))
    status.append(text('p', (sandbox ? 'Simulated total ' : 'Total ') + money(order.totalCents)));
  if (order.delivery && order.production !== 'DELIVERED' && order.status !== 'refunded')
    status.append(text('p', deliveryText(order.delivery)));
  for (const {url, id} of order.tracking || []) {
    if (/^https:\/\//i.test(url)) {
      const link = text('a', 'Track shipment' + (id ? ' · ' + id : ''));
      link.href = url;
      status.append(link);
    } else if (id) status.append(text('p', 'Tracking number ' + id));
  }
  const support = $('#support');
  support.onsubmit = async event => {
    event.preventDefault();
    const result = support.querySelector('p');
    support.inert = true;
    try {
      await api(token + '/support', {message: support.elements.message.value.trim()});
      support.reset();
      result.textContent = 'Message saved with your order.';
    } catch (error) {
      result.textContent = error.message;
    } finally {
      support.inert = false;
    }
  };
  if (['checkout', 'paid', 'printing'].includes(order.status))
    setTimeout(() => receipt(token, catalog).catch(showError), order.status === 'printing' ? 60000 : 8000);
}

async function openShop() {
  const catalog = await api('catalog');
  const open = catalog.ordering && ['sandbox', 'live'].includes(catalog.mode);
  announce(catalog.mode, open);
  if (!shipping) return;
  const token = new URLSearchParams(location.hash.slice(1)).get('order');
  if (token) {
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Check your private order link.');
    return receipt(token, catalog);
  }
  const id = new URLSearchParams(location.search).get('book');
  const book = catalog.books.find(book => book.id === id);
  if (!book) return location.replace('/#order');
  displayBook(book);
  if (open) takeOrder(book, catalog.mode === 'sandbox');
}

openShop().catch(error => { notice.textContent = 'Orders unavailable. ' + error.message; });
window.addEventListener('pageshow', event => {
  if (event.persisted && shipping) location.reload();
});
