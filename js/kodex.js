let products = [];
let currentPage = 1;
const PAGE_SIZE = 24;
const WHATSAPP_NUMBER = '18098796463';
let catalogLoading = true;

const money = value => Number.isFinite(value) ? 'RD$' + value.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) : 'Consultar precio';
const hasPrice = product => Number.isFinite(product.price) && product.price > 0;
const canOrder = product => product.stock && !product.proximamente && hasPrice(product);
const stockLabel = product => product.proximamente ? 'Próximamente' : !product.stock ? 'Agotado' : product.stockText || (Number.isInteger(product.stockQuantity) ? `${product.stockQuantity} ${product.stockQuantity === 1 ? 'disponible' : 'disponibles'}` : 'Disponible');
const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function descriptionMarkup(value) {
  const template = document.createElement('template');
  template.innerHTML = String(value || '');
  const render = node => {
    if (node.nodeType === 3) return escapeHTML(node.textContent);
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (['script', 'style', 'iframe', 'object', 'template'].includes(tag)) return '';
    if (tag === 'br') return '<br>';
    const content = [...node.childNodes].map(render).join('');
    return ['p', 'strong'].includes(tag) ? `<${tag}>${content}</${tag}>` : content;
  };
  return [...template.content.childNodes].map(render).join('');
}
function descriptionText(value) {
  const template = document.createElement('template');
  template.innerHTML = descriptionMarkup(value).replace(/<br>/g, '\n').replace(/<\/p>/g, '\n');
  return template.content.textContent.trim();
}
const $ = selector => document.querySelector(selector);
const grid = $('#products'), cartDialog = $('#cart');
const isProductPage = Boolean($('#product-page'));
const productURL = product => {
  let slug = product.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'producto';
  if (slug.length > 200) slug = slug.slice(0, 200).replace(/-[^-]*$/, '');
  return `/producto/${slug}-${encodeURIComponent(product.reference)}/`;
};
const categoryURL = parts => '/categoria/' + parts.map(part => part.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).join('-') + '/';
function linkCategoryPages() {
  // Existing generated product pages can retain legacy category query links.
  document.querySelectorAll('a[href]').forEach(link => {
    let url;
    try { url = new URL(link.href, location.href); } catch { return; }
    if (url.origin !== location.origin) return;
    const category = url.searchParams.get('categoria');
    const sub = url.searchParams.get('subcategoria') || url.searchParams.get('sub1');
    if (!products.some(p => p.category === category && (!sub || p.subcategory === sub))) return;
    link.href = categoryURL(sub ? [category, sub] : [category]);
  });
}
let filter = 'Todos', cart = {};
let subcategory = '';
try {
  const saved = JSON.parse(localStorage.getItem('kodex-cart') || '{}');
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) cart = saved;
} catch {}

function sanitizeCart() {
  const cleaned = {};
  for (const p of products) {
    const quantity = cart[p.id];
    if (canOrder(p) && Number.isInteger(quantity) && quantity > 0) cleaned[p.id] = Math.min(quantity, 99);
  }
  cart = cleaned;
}
function productInCategory(product, category) {
  return product.category === category || (Array.isArray(product.collections) && product.collections.includes(category));
}
function countBy(key) {
  const map = new Map();
  for (const p of products) {
    const k = p[key] || 'Otros';
    map.set(k, (map.get(k) || 0) + 1);
    if (key === 'category') for (const collection of p.collections || []) {
      if (collection !== k) map.set(collection, (map.get(collection) || 0) + 1);
    }
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
}
function offerCount() { return products.filter(p => hasPrice(p) && p.old > p.price).length; }
function matchesCategory(product) {
  return filter === 'Todos' || (filter === 'ofertas' ? hasPrice(product) && product.old > product.price : productInCategory(product, filter));
}
function subcategoryForCategory(product, category = filter) {
  if (category === 'Zona Gamer') {
    if (product.category === 'Monitores' || product.category === 'Laptops') return product.category;
    if (product.category === 'Audio y Video') return product.subcategory === 'Audífonos' ? 'Audífonos' : 'Audio';
  }
  return product.subcategory || '';
}
function selectSubcategory(value) {
  const aliases = {'SSD':'Discos SSD', 'Discos duros':'Discos HDD', 'Cajas para discos':'Gabinetes para discos', 'Discos ópticos':'Unidades ópticas', 'Gabinetes':'Gabinetes / Case', 'Placas madre':'Tarjetas madre', 'Memoria RAM':'Memorias RAM', 'Tarjetas de video':'Tarjetas gráficas', 'Barras de sonido':'Equipos de sonido', 'Subwoofers':'Equipos de sonido', 'Accesorios de audio y video':'Accesorios de audio', 'Interactivos':'Pantallas interactivas'};
  const candidate = aliases[value] || value;
  subcategory = filter !== 'Todos' && products.some(p => matchesCategory(p) && subcategoryForCategory(p) === candidate) ? candidate : '';
  renderCategoryUI();
  renderProducts();
}
function savedCategoryMenus() {
  try {
    const values = JSON.parse(sessionStorage.getItem('kodex-category-menus') || '[]');
    return new Set(Array.isArray(values) ? values.filter(value => typeof value === 'string') : []);
  } catch { return new Set(); }
}
function rememberCategoryMenus() {
  const box = $('#category-buttons');
  if (!box) return;
  try { sessionStorage.setItem('kodex-category-menus', JSON.stringify([...box.querySelectorAll('details[open]')].map(item => item.dataset.categoryMenu))); } catch {}
}
function renderCategoryUI() {
  const catBox = $('#category-buttons');
  if (catBox) {
    const focused = catBox.contains(document.activeElement) ? document.activeElement : null;
    const focusedCategory = focused?.dataset.filter;
    const focusedSubcategory = focused?.dataset.subcategory;
    const openCategories = savedCategoryMenus();
    catBox.querySelectorAll('details[open]').forEach(item => openCategories.add(item.dataset.categoryMenu));
    const counts = new Map();
    if (filter !== 'Todos') for (const p of products) {
      if (matchesCategory(p)) {
        const name = subcategoryForCategory(p);
        if (name) counts.set(name, (counts.get(name) || 0) + 1);
      }
    }
    const categoryItem = (category, count, label = category) => {
      const expanded = filter === category;
      if (products.some(p => p.category === category)) {
        const children = new Map();
        products.filter(p => p.category === category).forEach(p => children.set(p.subcategory, (children.get(p.subcategory) || 0) + 1));
        const links = [...children].sort((a,b) => a[0].localeCompare(b[0], 'es')).map(([name,number]) => `<li><a class="${expanded && subcategory === name ? 'active' : ''}" href="${categoryURL([category,name])}"${expanded && subcategory === name ? ' aria-current="page"' : ''}><span class="category-name">${escapeHTML(name)}</span><span class="category-count">${number}</span></a></li>`).join('');
        return `<details class="category-group" data-category-menu="${escapeHTML(category)}"${expanded || openCategories.has(category) ? ' open' : ''}><summary class="category-parent ${expanded ? 'active' : ''}"><a href="${categoryURL([category])}"${expanded && !subcategory ? ' aria-current="page"' : ''}><span class="category-name">${escapeHTML(label)}</span><span class="category-count">${count}</span></a><span class="category-chevron" aria-hidden="true">›</span></summary><ul class="category-children" aria-label="Subcategorías de ${escapeHTML(label)}">${links}</ul></details>`;
      }
      const children = expanded && counts.size ? `<ul class="category-children" id="category-children" aria-label="Subcategorías de ${escapeHTML(label)}">${[...counts].sort((a,b)=>a[0].localeCompare(b[0],'es')).map(([name,number]) => `<li><button type="button" class="${subcategory === name ? 'active' : ''}" data-subcategory="${escapeHTML(name)}" aria-pressed="${subcategory === name}"><span class="category-name">${escapeHTML(name)}</span><span class="category-count">${number}</span></button></li>`).join('')}</ul>` : '';
      return `<div class="category-group"><button type="button" class="category-parent ${expanded ? 'active' : ''}" data-filter="${escapeHTML(category)}" aria-pressed="${expanded}" aria-expanded="${expanded}"${expanded && counts.size ? ' aria-controls="category-children"' : ''}><span class="category-name">${escapeHTML(label)}</span><span class="category-count">${count}</span><span class="category-chevron" aria-hidden="true">›</span></button>${children}</div>`;
    };
    catBox.innerHTML = `<button type="button" class="category-all ${filter === 'Todos' ? 'active' : ''}" data-filter="Todos" aria-pressed="${filter === 'Todos'}"><span class="category-name">Todos los productos</span><span class="category-count">${products.length}</span></button>` +
      countBy('category').map(([category,count])=>categoryItem(category,count)).join('') + categoryItem('ofertas',offerCount(),'Ofertas');
    catBox.querySelectorAll('[data-filter]').forEach(button =>
      button.addEventListener('click', () => selectFilter(button.dataset.filter)));
    catBox.querySelectorAll('[data-subcategory]').forEach(button =>
      button.addEventListener('click', () => selectSubcategory(button.dataset.subcategory)));
    rememberCategoryMenus();
    if (focused) [...catBox.querySelectorAll('button')].find(button =>
      (focusedCategory && button.dataset.filter === focusedCategory) ||
      (focusedSubcategory && button.dataset.subcategory === focusedSubcategory))?.focus({preventScroll:true});
  }
}
function renderFilterUI() {
  renderCategoryUI();
  const brandBox = $('#brand-options');
  if (brandBox) {
    brandBox.innerHTML = countBy('brand').map(([b, n]) =>
      `<label><input type="checkbox" value="${escapeHTML(b)}" name="brand"> ${escapeHTML(b)} <span>${n}</span></label>`).join('');
    brandBox.querySelectorAll('[name="brand"]').forEach(input =>
      input.addEventListener('change', renderProducts));
  }
}
function badgeFor(p) {
  if (p.proximamente) return 'Próximamente';
  if (!canOrder(p)) return 'No disponible';
  if (p.old && p.old > p.price) return `−${Math.round((1 - p.price / p.old) * 100)}%`;
  return '';
}
const cartIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l3 12h11l2-8H6M10 20h.01M18 20h.01"/></svg>';
const arrowIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M5 5h14v14"/></svg>';
function orderURL(items) {
  if (!items.length || items.some(({product, quantity}) => !canOrder(product) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99)) return '';
  const total = items.reduce((sum, {product, quantity}) => sum + product.price * quantity, 0);
  const lines = items.map(({product, quantity}) => `${quantity} × ${product.name}\nCódigo: ${product.reference || product.id} · Precio unitario: ${money(product.price)}\nSubtotal: ${money(product.price * quantity)}`);
  const text = `Hola, Kodex Gaming. Quiero hacer este pedido:\n\n${lines.join('\n\n')}\n\nTotal de productos: ${money(total)}\n¿Me confirman disponibilidad y costo de entrega?`;
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}
function productActions(p, detail = false) {
  if (p.proximamente) return '';
  if (!canOrder(p)) return '<button class="order-product" disabled>No disponible</button>';
  return `<div class="product-actions ${detail ? 'detail-actions' : ''}"><a class="order-product" data-order-product="${escapeHTML(p.id)}" href="${escapeHTML(orderURL([{product:p, quantity:1}]))}" target="_blank" rel="noopener noreferrer" aria-label="Hacer pedido de ${escapeHTML(p.name)} por WhatsApp">Hacer pedido ${arrowIcon}</a><button class="add" data-add="${p.id}" aria-label="Añadir ${escapeHTML(p.name)} al carrito" title="Añadir al carrito">${cartIcon}${detail ? '<span>Añadir al carrito</span>' : ''}</button></div>`;
}
function productCard(p) {
    const badge = badgeFor(p);
    const art = p.image ? `<img src="${escapeHTML(p.image)}" alt="${escapeHTML(p.name)}" loading="lazy">` : '';
    return `<article class="product" data-product="${p.id}">
    <div class="product-art">${badge ? `<span class="badge ${p.old && p.stock ? 'sale' : ''}">${escapeHTML(badge)}</span>` : ''}<a class="product-image-button" href="${productURL(p)}" data-detail="${p.id}" aria-label="Ver detalles de ${escapeHTML(p.name)}">${art}</a><span class="view-product">Ver detalles ${arrowIcon}</span></div>
    <div class="product-copy"><span class="product-type"><span>${escapeHTML(p.brand || '')}</span> ${escapeHTML(p.category || '')}</span>${p.reference ? `<span class="product-reference-card">Ref. ${escapeHTML(p.reference)}</span>` : ''}<span class="product-stock-card">Stock: ${escapeHTML(stockLabel(p))}</span><h3><a class="product-title" href="${productURL(p)}" data-detail="${p.id}">${escapeHTML(p.name)}</a></h3><div class="product-price"><strong>${money(p.price)}</strong>${hasPrice(p) && p.old > p.price ? `<del>${money(p.old)}</del>` : ''}</div>${productActions(p)}</div></article>`;
}

function renderProducts(resetPage = true) {
  if (catalogLoading || !grid) return;
  if (resetPage) currentPage = 1;
  const query = $('#search').value.trim().toLocaleLowerCase('es');
  const brands = Array.from(document.querySelectorAll('[name="brand"]:checked'), input => input.value);
  const minInput = $('#min-price'), maxInput = $('#max-price');
  const min = minInput.value === '' ? 0 : minInput.valueAsNumber;
  const max = maxInput.value === '' ? Infinity : maxInput.valueAsNumber;
  const hasPriceRange = minInput.value !== '' || maxInput.value !== '';
  const invalid = !minInput.validity.valid || !maxInput.validity.valid || min < 0 || max < 0 || min > max;
  $('#price-error').hidden = !invalid;
  minInput.setAttribute('aria-invalid', String(invalid));
  maxInput.setAttribute('aria-invalid', String(invalid));
  const list = invalid ? [] : products.filter(p =>
    matchesCategory(p) && (!subcategory || subcategoryForCategory(p) === subcategory) &&
    `${p.name} ${p.spec || ''} ${p.category || ''} ${p.brand || ''} ${p.reference || ''} ${p.model || ''} ${(p.collections || []).join(' ')} ${p.subcategory || ''}`.toLocaleLowerCase('es').includes(query) &&
    (!brands.length || brands.includes(p.brand)) &&
    (!hasPriceRange || (hasPrice(p) && p.price >= min && p.price <= max))
  );
  const sort = $('#sort').value;
  if (sort === 'price-asc' || sort === 'price-desc') list.sort((a,b) => {
    if (!hasPrice(a) || !hasPrice(b)) return Number(hasPrice(b)) - Number(hasPrice(a));
    return sort === 'price-asc' ? a.price - b.price : b.price - a.price;
  });
  if (sort === 'name') list.sort((a,b) => a.name.localeCompare(b.name, 'es'));
  // Disponibles primero, agotados al final; se conserva el orden elegido dentro de cada grupo.
  list.sort((a,b) => Number(canOrder(b)) - Number(canOrder(a)));
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  currentPage = Math.min(currentPage, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const visible = list.slice(start, start + PAGE_SIZE);
  grid.innerHTML = visible.map(productCard).join('');
  $('#empty').hidden = list.length > 0;
  $('#result-count').textContent = list.length ? `Mostrando ${start + 1}–${Math.min(start + PAGE_SIZE, list.length)} de ${list.length} productos` : 'No hay productos con estos filtros';
  $('#pagination').hidden = list.length <= PAGE_SIZE;
  $('#previous-page').disabled = currentPage === 1;
  $('#next-page').disabled = currentPage === totalPages;
  $('#total-pages').textContent = totalPages;
  $('#page-select').innerHTML = Array.from({length:totalPages}, (_, i) => `<option value="${i + 1}" ${currentPage === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('');
  $('#catalog-title').textContent = subcategory || (filter === 'Todos' ? 'Todos los productos' : filter === 'ofertas' ? 'Ofertas gaming' : filter);
  const chips = [];
  if (filter !== 'Todos') chips.push({type:'category', text:filter === 'ofertas' ? 'Ofertas' : filter});
  if (subcategory) chips.push({type:'subcategory', text:subcategory});
  if (query) chips.push({type:'search', text:`Búsqueda: ${$('#search').value.trim()}`});
  if (minInput.value !== '') chips.push({type:'min', text:`Desde ${money(min)}`});
  if (maxInput.value !== '') chips.push({type:'max', text:`Hasta ${money(max)}`});
  brands.forEach(brand => chips.push({type:'brand', value:brand, text:brand}));
  $('#active-filters').innerHTML = chips.map(chip => `<button data-clear="${chip.type}" data-value="${escapeHTML(chip.value || '')}" aria-label="Quitar filtro ${escapeHTML(chip.text)}">${escapeHTML(chip.text)} <span aria-hidden="true">×</span></button>`).join('');
}
function selectFilter(value) {
  filter = value;
  subcategory = '';
  renderCategoryUI();
  renderProducts();
}
function resetFilters() {
  $('#search').value = '';
  $('#min-price').value = '';
  $('#max-price').value = '';
  $('#sort').value = 'featured';
  document.querySelectorAll('[name="brand"]').forEach(input => input.checked = false);
  selectFilter('Todos');
}
function updateCartSummary() {
  sanitizeCart();
  const items = products.filter(p => canOrder(p) && cart[p.id]);
  const total = items.reduce((sum, p) => sum + p.price * cart[p.id], 0);
  const quantity = items.reduce((sum, p) => sum + cart[p.id], 0);
  $('#cart-count').textContent = quantity;
  $('#cart-item-count').textContent = quantity;
  $('#header-total').textContent = money(total);
  $('#cart-total').textContent = money(total);
  $('#cart-summary-count').textContent = `${quantity} artículo${quantity === 1 ? '' : 's'}`;
  $('#cart-checkout').hidden = !items.length;
  const orderLink = $('#cart-order');
  if (items.length) orderLink.href = orderURL(items.map(product => ({product, quantity:cart[product.id]})));
  else orderLink.removeAttribute('href');
  return items;
}
function renderCart() {
  const items = updateCartSummary();
  $('#cart-items').innerHTML = items.length ? items.map(p => `<div class="cart-line" data-cart-product="${p.id}"><img src="${escapeHTML(p.image || 'img/catalogo/sin-imagen.svg')}" alt=""><div class="cart-line-info"><div class="cart-line-heading"><h3>${escapeHTML(p.name)}</h3><button class="remove" data-remove="${p.id}" aria-label="Eliminar ${escapeHTML(p.name)}" title="Eliminar producto"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 10v7M14 10v7"/></svg></button></div><p>${money(p.price)} <span>/ unidad</span></p><div class="cart-line-bottom"><div class="quantity"><button data-change="${p.id}" data-step="-1" aria-label="Quitar una unidad de ${escapeHTML(p.name)}" ${cart[p.id] <= 1 ? 'disabled' : ''}>−</button><input type="number" min="1" max="99" step="1" value="${cart[p.id]}" data-quantity="${p.id}" aria-label="Cantidad de ${escapeHTML(p.name)}"><button data-change="${p.id}" data-step="1" aria-label="Añadir una unidad de ${escapeHTML(p.name)}" ${cart[p.id] >= 99 ? 'disabled' : ''}>+</button></div><strong>${money(p.price * cart[p.id])}</strong></div></div></div>`).join('') : `<div class="cart-empty">${cartIcon}<h3>Tu próximo upgrade te espera.</h3><p>Añade tus favoritos para preparar tu pedido.</p><button class="button" data-browse>Explorar la tienda ${arrowIcon}</button></div>`;
  try { localStorage.setItem('kodex-cart', JSON.stringify(cart)); } catch {}
}
function updateQuantity(id, quantity) {
  const product = products.find(p => p.id === id && canOrder(p));
  if (!product || !cart[id] || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return;
  const previousQuantity = cart[id];
  cart[id] = quantity;
  const line = document.querySelector(`[data-cart-product="${id}"]`);
  if (line) {
    line.querySelector('[data-quantity]').value = quantity;
    line.querySelector('[data-step="-1"]').disabled = quantity === 1;
    line.querySelector('[data-step="1"]').disabled = quantity === 99;
    line.querySelector('.cart-line-bottom > strong').textContent = money(product.price * quantity);
  }
  updateCartSummary();
  try { localStorage.setItem('kodex-cart', JSON.stringify(cart)); } catch {}
  if (quantity > previousQuantity) window.KodexPixel?.addToCart(product, quantity - previousQuantity);
}
let toastTimer;
function hideToast() {
  clearTimeout(toastTimer);
  $('#toast').hidden = true;
  $('#toast').classList.remove('show');
}
function addProduct(id) {
  const p = products.find(x => x.id === id);
  if (!p || !canOrder(p)) return;
  if (cart[id] >= 99) return;
  cart[id] = (cart[id] || 0) + 1;
  renderCart();
  window.KodexPixel?.addToCart(p, 1);
  $('#toast-message').textContent = 'Añadido a tu carrito';
  $('#toast').hidden = false;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}
function scrollToCatalog() {
  if (!$('#catalogo')) { location.href = 'index.html#catalogo'; return; }
  $('#catalogo').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
}

function rememberCatalog() {
  try { sessionStorage.setItem('kodex-catalog-state', JSON.stringify({url:location.pathname + location.search, filter, subcategory, query:$('#search').value, min:$('#min-price').value, max:$('#max-price').value, sort:$('#sort').value, brands:Array.from(document.querySelectorAll('[name="brand"]:checked'), input=>input.value), page:currentPage, scroll:window.scrollY})); } catch {}
}
function restoreCatalog() {
  let state;
  try { state = JSON.parse(sessionStorage.getItem('kodex-catalog-state') || 'null'); sessionStorage.removeItem('kodex-catalog-state'); } catch {}
  if (state && state.url !== location.pathname + location.search) state = null;
  const params = new URLSearchParams(location.search);
  if (!state && (params.has('buscar') || params.has('categoria'))) {
    $('#search').value = params.get('buscar') || '';
    const category = params.get('categoria');
    selectFilter(category === 'ofertas' || products.some(p=>productInCategory(p, category)) ? category : 'Todos');
    selectSubcategory(params.get('subcategoria') || params.get('sub1') || '');
    return;
  }
  if (!state) { renderProducts(); return; }
  $('#search').value = typeof state.query === 'string' ? state.query : '';
  $('#min-price').value = state.min || '';
  $('#max-price').value = state.max || '';
  $('#sort').value = ['featured','price-asc','price-desc','name'].includes(state.sort) ? state.sort : 'featured';
  document.querySelectorAll('[name="brand"]').forEach(input => input.checked = Array.isArray(state.brands) && state.brands.includes(input.value));
  selectFilter(state.filter === 'ofertas' || products.some(p=>productInCategory(p, state.filter)) ? state.filter : 'Todos');
  selectSubcategory(typeof state.subcategory === 'string' ? state.subcategory : typeof state.subcategories?.[0] === 'string' ? state.subcategories[0] : '');
  currentPage = Number.isInteger(state.page) && state.page > 0 ? state.page : 1;
  renderProducts(false);
  if (Number.isFinite(state.scroll)) requestAnimationFrame(()=>scrollTo(0,state.scroll));
}
if (grid) {
  document.querySelectorAll('[data-category]').forEach(button => button.addEventListener('click', () => {
    resetFilters();
    selectFilter(button.dataset.category);
    if (button.tagName === 'BUTTON') scrollToCatalog();
  }));
  $('#search').addEventListener('input', renderProducts);
  $('#search-form').addEventListener('submit', event => { event.preventDefault(); renderProducts(); scrollToCatalog(); });
  $('#sort').addEventListener('change', renderProducts);
  ['#min-price', '#max-price'].forEach(selector => $(selector).addEventListener('input', renderProducts));
  $('#reset-filters').addEventListener('click', resetFilters);
  $('#empty-reset').addEventListener('click', resetFilters);
  $('#active-filters').addEventListener('click', event => {
    const button = event.target.closest('[data-clear]');
    if (!button) return;
    if (button.dataset.clear === 'category') { selectFilter('Todos'); return; }
    if (button.dataset.clear === 'subcategory') {
      selectSubcategory('');
    }
    if (button.dataset.clear === 'search') $('#search').value = '';
    if (button.dataset.clear === 'min') $('#min-price').value = '';
    if (button.dataset.clear === 'max') $('#max-price').value = '';
    if (button.dataset.clear === 'brand') document.querySelectorAll('[name="brand"]').forEach(input => { if (input.value === button.dataset.value) input.checked = false; });
    renderProducts();
  });
  grid.addEventListener('click', event => {
    const add = event.target.closest('[data-add]'), detail = event.target.closest('[data-detail]');
    if (add) addProduct(add.dataset.add);
    if (detail && !event.ctrlKey && !event.metaKey) rememberCatalog();
  });
}
if (isProductPage) {
  $('#search-form').addEventListener('submit', event => {
    event.preventDefault();
    location.href = `index.html?buscar=${encodeURIComponent($('#search').value.trim())}#catalogo`;
  });
  $('#product-view').addEventListener('click', event => {
    const add = event.target.closest('[data-add]');
    if (add) addProduct(add.dataset.add);
  });
  $('#related-products').addEventListener('click', event => {
    const add = event.target.closest('[data-add]');
    if (add) addProduct(add.dataset.add);
  });
}
function openCart() { if (catalogLoading) return; hideToast(); renderCart(); cartDialog.showModal(); }
document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link) return;
  try {
    const url = new URL(link.href);
    if (url.protocol !== 'https:' || url.hostname !== 'wa.me' || url.pathname !== `/${WHATSAPP_NUMBER}`) return;
  } catch (_) { return; }
  if (link.id === 'cart-order') {
    const items = products.filter(p => canOrder(p) && cart[p.id]).map(product => ({product, quantity: cart[product.id]}));
    if (items.length) window.KodexPixel?.contact(items, 'cart');
  } else if (link.dataset.orderProduct) {
    const product = products.find(p => p.id === link.dataset.orderProduct && canOrder(p));
    if (product) window.KodexPixel?.contact([{product, quantity: 1}], 'product');
  } else {
    window.KodexPixel?.contact([], 'advisory');
  }
});
$('#open-cart').addEventListener('click', openCart);
$('#footer-cart').addEventListener('click', openCart);
$('#toast-cart').addEventListener('click', openCart);
$('#close-cart').addEventListener('click', () => cartDialog.close());
$('#continue-shopping').addEventListener('click', () => cartDialog.close());
[cartDialog].forEach(dialog => dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
}));
$('#cart-items').addEventListener('click', event => {
  if (event.target.closest('[data-browse]')) { cartDialog.close(); scrollToCatalog(); return; }
  const change = event.target.closest('[data-change]'), remove = event.target.closest('[data-remove]');
  if (change) {
    const id = change.dataset.change;
    if (!products.some(p => p.id === id && canOrder(p)) || !cart[id]) return;
    updateQuantity(id, Math.max(1, Math.min(99, cart[id] + Number(change.dataset.step))));
    const replacement = document.querySelector(`[data-change="${id}"][data-step="${change.dataset.step}"]`);
    if (replacement && !replacement.disabled) replacement.focus({preventScroll:true});
    else document.querySelector(`[data-quantity="${id}"]`)?.focus({preventScroll:true});
  }
  if (remove) {
    delete cart[remove.dataset.remove];
    renderCart();
    ($('#cart-items .remove') || $('#cart-items [data-browse]') || $('#continue-shopping')).focus({preventScroll:true});
  }
});
$('#cart-items').addEventListener('change', event => {
  const input = event.target.closest('[data-quantity]');
  if (!input || !cart[input.dataset.quantity]) return;
  const value = input.valueAsNumber;
  if (!Number.isInteger(value) || value < 1 || value > 99) { input.value = cart[input.dataset.quantity]; return; }
  updateQuantity(input.dataset.quantity, value);
});
const mobileQuery = matchMedia('(max-width: 640px)');
function adaptFilters() { if ($('#filter-panel')) $('#filter-panel').open = Boolean($('#category-page')) || !mobileQuery.matches; }
adaptFilters();
mobileQuery.addEventListener('change', adaptFilters);
if ($('#category-page')) {
  const expanded = savedCategoryMenus();
  document.querySelectorAll('#category-buttons details[data-category-menu]').forEach(item => {
    if (expanded.has(item.dataset.categoryMenu)) item.open = true;
  });
  rememberCategoryMenus();
}
document.addEventListener('toggle', event => {
  if (event.target.isConnected && event.target.matches?.('#category-buttons details[data-category-menu]')) rememberCategoryMenus();
}, true);
$('#year').textContent = new Date().getFullYear();

function validateCatalog(data) {
  if (!data || !Array.isArray(data.products) || !data.products.length) throw new Error('Catálogo vacío o inválido');
  const ids = new Set();
  for (const p of data.products) {
    const unavailablePrice = p.price === null && p.stock === false &&
      (p.sourceUnavailable === true || p.priceUnavailable === true);
    if (typeof p.id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(p.id) || ids.has(p.id) ||
        typeof p.name !== 'string' || !p.name.trim() || typeof p.category !== 'string' ||
        typeof p.brand !== 'string' || (!hasPrice(p) && !unavailablePrice) ||
        typeof p.stock !== 'boolean' || typeof p.image !== 'string') throw new Error('Producto inválido');
    if (p.image && !/^img\/catalogo\/[a-zA-Z0-9_-]+\.(?:avif|webp|png|jpe?g|gif|svg)$/.test(p.image)) throw new Error('Imagen inválida');
    if (p.old !== undefined && (!hasPrice(p) || !Number.isFinite(p.old) || p.old <= p.price)) throw new Error('Oferta inválida');
    if (typeof p.subcategory !== 'string' || !p.subcategory.trim()) throw new Error('Subcategoría inválida');
    if (p.proximamente !== undefined && (p.proximamente !== true || p.stock)) throw new Error('Próximamente inválido');
    if (p.stockQuantity != null && (!Number.isSafeInteger(p.stockQuantity) || p.stockQuantity < 0 || (p.stock && p.stockQuantity === 0) || (!p.stock && p.stockQuantity > 0))) throw new Error('Inventario inválido');
    if (p.stockText !== undefined && (typeof p.stockText !== 'string' || !p.stockText.trim())) throw new Error('Texto de inventario inválido');
    ids.add(p.id);
  }
  return data.products;
}
async function loadCatalog() {
  catalogLoading = true;
  $('#catalog-loading').hidden = false;
  if (grid) grid.setAttribute('aria-busy', 'true');
  if ($('#empty')) $('#empty').hidden = true;
  $('#catalog-error').hidden = true;
  $('#open-cart').disabled = true;
  $('#footer-cart').disabled = true;
  if ($('#result-count')) $('#result-count').textContent = 'Cargando productos…';
  try {
    const response = await fetch('js/productos-v2.json', {cache:'no-store'});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    products = validateCatalog(data);
    sanitizeCart();
    catalogLoading = false;
    if (isProductPage) renderProductPage();
    else if (!$('#category-page')) { renderFilterUI(); restoreCatalog(); }
    linkCategoryPages();
    renderCart();
    $('#open-cart').disabled = false;
    $('#footer-cart').disabled = false;
  } catch {
    $('#catalog-error').hidden = false;
    if ($('#result-count')) $('#result-count').textContent = 'Catálogo no disponible';
  } finally {
    $('#catalog-loading').hidden = true;
    if (grid) grid.setAttribute('aria-busy', 'false');
  }
}
function changePage(page) {
  currentPage = page;
  renderProducts(false);
  scrollToCatalog();
}
$('#retry-catalog').addEventListener('click', loadCatalog);
if (grid) {
  $('#previous-page').addEventListener('click', () => changePage(Math.max(1, currentPage - 1)));
  $('#next-page').addEventListener('click', () => changePage(currentPage + 1));
  $('#page-select').addEventListener('change', event => changePage(Number(event.target.value)));
}
document.addEventListener('error', event => {
  const image = event.target;
  if (image.tagName === 'IMG' && image.closest('.product, .cart-line, #product-view') && !image.src.endsWith('/sin-imagen.svg')) {
    image.src = 'img/catalogo/sin-imagen.svg';
  }
}, true);
loadCatalog();
