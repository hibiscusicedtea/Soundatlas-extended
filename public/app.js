// Soundatlas frontend: renders pages, calls the backend API, and handles user actions.

// -------------------- Page elements --------------------
const savedCount = document.querySelector('#saved-count');
const notice = document.querySelector('#notice');
const searchInput = document.querySelector('#artist-search');
const searchMode = document.querySelector('#search-mode');
const homeSections = document.querySelector('#home-sections');
const collectionPage = document.querySelector('#collection-page');
const resultsSection = document.querySelector('#results-section');
const resultsRail = document.querySelector('#results-rail');
const resultsHeading = document.querySelector('#results-heading');
const resultsCount = document.querySelector('#results-count');
const collectionTitle = document.querySelector('#collection-title');
const collectionSubtitle = document.querySelector('#collection-subtitle');
const collectionSearch = document.querySelector('#collection-search');
const collectionGenre = document.querySelector('#collection-genre');
const collectionCountry = document.querySelector('#collection-country');
const collectionCount = document.querySelector('#collection-count');
const collectionGrid = document.querySelector('#collection-grid');

// -------------------- Shared app state --------------------
const ownerKey = 'soundatlas-browser-owner';
const detailCache = new Map();
const artistRegistry = new Map();
let savedArtists = [];
let currentView = 'discover';
let currentCollection = [];
let currentCollectionKey = '';
let searchController;
let searchSequence = 0;

// -------------------- Seed artists for Discover page --------------------
// These cards load without an API request. The full artist catalog is available through search.
function makeArtist(name, tags, area = '', country = '') {
  const slug = name.toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return { id: `seed-${slug}`, name, tags, area, country, type: 'Artist' };
}

const popularArtists = [
  makeArtist('Taylor Swift', ['pop', 'country'], 'United States'),
  makeArtist('Drake', ['hip hop', 'pop'], 'Toronto', 'Canada'),
  makeArtist('The Weeknd', ['pop', 'R&B'], 'Toronto', 'Canada'),
  makeArtist('Beyoncé', ['pop', 'R&B'], 'United States'),
  makeArtist('Bad Bunny', ['reggaeton', 'Latin pop'], 'Puerto Rico'),
  makeArtist('Billie Eilish', ['pop', 'alternative'], 'United States'),
  makeArtist('Rihanna', ['pop', 'R&B'], 'Barbados'),
  makeArtist('Ed Sheeran', ['pop', 'folk pop'], 'England'),
  makeArtist('Adele', ['pop', 'soul'], 'England'),
  makeArtist('Justin Bieber', ['pop', 'R&B'], 'Ontario', 'Canada')
];

const canadianArtists = [
  makeArtist('Drake', ['hip hop', 'pop'], 'Toronto', 'Canada'),
  makeArtist('The Weeknd', ['pop', 'R&B'], 'Toronto', 'Canada'),
  makeArtist('Justin Bieber', ['pop', 'R&B'], 'Ontario', 'Canada'),
  makeArtist('Céline Dion', ['pop', 'adult contemporary'], 'Quebec', 'Canada'),
  makeArtist('Shania Twain', ['country', 'pop'], 'Ontario', 'Canada'),
  makeArtist('Alanis Morissette', ['alternative rock', 'pop rock'], 'Ottawa', 'Canada'),
  makeArtist('Nelly Furtado', ['pop', 'R&B'], 'Victoria', 'Canada'),
  makeArtist('Avril Lavigne', ['pop punk', 'rock'], 'Ontario', 'Canada')
];

const rockArtists = [
  makeArtist('The Beatles', ['rock', 'pop rock'], 'England'),
  makeArtist('Queen', ['rock', 'glam rock'], 'England'),
  makeArtist('The Rolling Stones', ['rock', 'blues rock'], 'England'),
  makeArtist('Led Zeppelin', ['hard rock', 'blues rock'], 'England'),
  makeArtist('Pink Floyd', ['progressive rock', 'psychedelic rock'], 'England'),
  makeArtist('Nirvana', ['grunge', 'alternative rock'], 'United States'),
  makeArtist('AC/DC', ['hard rock', 'rock'], 'Australia')
];

const popArtists = [
  makeArtist('Taylor Swift', ['pop', 'country'], 'United States'),
  makeArtist('Beyoncé', ['pop', 'R&B'], 'United States'),
  makeArtist('Michael Jackson', ['pop', 'R&B'], 'United States'),
  makeArtist('Madonna', ['pop', 'dance pop'], 'United States'),
  makeArtist('Lady Gaga', ['pop', 'dance pop'], 'United States'),
  makeArtist('Dua Lipa', ['pop', 'dance pop'], 'England'),
  makeArtist('Ariana Grande', ['pop', 'R&B'], 'United States')
];

const countryArtists = [
  makeArtist('Dolly Parton', ['country', 'country pop'], 'United States'),
  makeArtist('Johnny Cash', ['country', 'rockabilly'], 'United States'),
  makeArtist('Shania Twain', ['country', 'pop'], 'Ontario', 'Canada'),
  makeArtist('Willie Nelson', ['country', 'outlaw country'], 'United States'),
  makeArtist('Carrie Underwood', ['country', 'country pop'], 'United States'),
  makeArtist('Kacey Musgraves', ['country', 'country pop'], 'United States'),
  makeArtist('Chris Stapleton', ['country', 'southern soul'], 'United States')
];

let alphabeticalArtists = [];

// -------------------- Shared helper functions --------------------
function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[character]));
}

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}

function icon(name) {
  const paths = {
    bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>',
    check: '<polyline points="20 6 9 17 4 12"></polyline>',
    arrowRight: '<line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline>',
    arrowLeft: '<line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline>'
  };
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">${paths[name]}</svg>`;
}

function setNotice(message = '', state = '') {
  notice.className = `notice ${state}`;
  notice.textContent = message;
}

// Creates or retrieves the browser's private collection owner ID.
function getOwnerId() {
  try {
    const saved = localStorage.getItem(ownerKey);
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved || '')) {
      return saved;
    }
  } catch {}

  const newId = crypto.randomUUID();
  try {
    localStorage.setItem(ownerKey, newId);
  } catch {}
  return newId;
}

// Calls an API route and shows a clear error if the response is not JSON.
async function apiFetch(url, options = {}) {
  const headers = {
    Accept: 'application/json',
    'X-Soundatlas-Owner': getOwnerId()
  };

  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal
  });

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`The server returned an unexpected response (${response.status}).`);
  }

  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
  return payload;
}

// -------------------- Saved artist helpers --------------------
function getSavedRecord(item) {
  return savedArtists.find(saved => {
    if (item.id && (saved.musicBrainzId === item.id || saved.id === item.id)) return true;
    return saved.name?.toLocaleLowerCase() === item.name.toLocaleLowerCase();
  }) || null;
}

async function refreshSavedArtists() {
  const payload = await apiFetch('/api/collection');
  if (!Array.isArray(payload.artists)) throw new Error('Invalid collection response.');
  savedArtists = payload.artists;
  savedCount.textContent = String(savedArtists.length);
}

async function resolveMusicBrainzId(item) {
  if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.id)) return item.id;

  const payload = await apiFetch(`/api/search?q=${encodeURIComponent(item.name)}&mode=artist`);
  const exact = payload.artists.find(result =>
    result.name.toLocaleLowerCase() === item.name.toLocaleLowerCase()
  );
  const match = exact || payload.artists[0];
  if (!match) throw new Error(`No music catalog record found for ${item.name}.`);
  return match.id;
}

// -------------------- Card rendering --------------------
function savedFieldsMarkup(item) {
  if (!item?._id) return '';
  const recordId = escapeHtml(item._id);
  const status = item.status || 'want-to-explore';

  return `
    <div class="saved-record-fields">
      <label class="saved-field">
        <span class="detail-label">MY STATUS</span>
        <select data-saved-status="${recordId}">
          <option value="want-to-explore" ${status === 'want-to-explore' ? 'selected' : ''}>Want to explore</option>
          <option value="explored" ${status === 'explored' ? 'selected' : ''}>Explored</option>
          <option value="favourite" ${status === 'favourite' ? 'selected' : ''}>Favourite</option>
        </select>
      </label>
      <label class="saved-field">
        <span class="detail-label">MY NOTE</span>
        <textarea data-saved-note="${recordId}" maxlength="500" placeholder="What made you save this artist?">${escapeHtml(item.note || '')}</textarea>
      </label>
      <div class="saved-record-actions">
        <button class="text-button" type="button" data-update-saved="${recordId}">Save changes</button>
        <button class="text-button remove-saved-button" type="button" data-remove-saved="${recordId}">Remove</button>
      </div>
    </div>`;
}

function detailMarkup(id, savedItem = null) {
  const cached = detailCache.get(id);
  if (cached?.status === 'loading') {
    return '<p class="detail-loading">Loading artist details...</p>' + savedFieldsMarkup(savedItem);
  }
  if (cached?.status === 'error') {
    return `<p class="detail-description">${escapeHtml(cached.message)}</p>
      <button class="text-button" type="button" data-load-details="${escapeHtml(id)}">Retry details</button>
      ${savedFieldsMarkup(savedItem)}`;
  }
  if (cached?.status !== 'loaded') {
    return '<p class="detail-loading">Select Read more to load details.</p>' + savedFieldsMarkup(savedItem);
  }

  const data = cached.data;
  const description = data.wikidata?.description || data.disambiguation || 'No biography is linked to this artist yet.';
  const tags = data.tags?.length
    ? data.tags.map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('')
    : '<span class="tag">No tags listed</span>';
  const releases = data.releases?.length
    ? `<ul class="release-list">${data.releases.map(release =>
        `<li><span>${escapeHtml(release.title)}</span><span>${escapeHtml(release.year || release.type)}</span></li>`
      ).join('')}</ul>`
    : '<p class="data-footnote">No release entries available.</p>';

  let wikiLink = '<p class="data-footnote">No linked Wikidata page.</p>';
  try {
    const url = new URL(data.wikidata?.wikipediaUrl);
    if (url.protocol === 'https:' && /(?:^|\.)(?:wikipedia|wikidata)\.org$/i.test(url.hostname)) {
      wikiLink = `<a class="wiki-link" href="${escapeHtml(url.href)}" target="_blank" rel="noreferrer">Artist background</a>`;
    }
  } catch {}

  const lifespan = [data.beginDate, data.endDate ? `to ${data.endDate}` : ''].filter(Boolean).join(' ');
  return `
    <p class="detail-description">${escapeHtml(description)}</p>
    <p class="detail-label">ABOUT</p>
    <p class="detail-description">${escapeHtml(data.area || 'Location not listed')}${data.country ? `, ${escapeHtml(data.country)}` : ''}${lifespan ? ` · ${escapeHtml(lifespan)}` : ''}</p>
    <div class="detail-tags">${tags}</div>
    <p class="detail-label">RELEASES</p>
    ${releases}
    ${wikiLink}
    ${savedFieldsMarkup(savedItem)}`;
}

// Builds one artist card. The card has a front and a back for details.
function cardMarkup(item, collectionName) {
  artistRegistry.set(item.id, item);
  const saved = Boolean(getSavedRecord(item));
  const summary = item.area && item.area !== 'Location not listed'
    ? [item.area, item.country].filter(Boolean).join(', ')
    : (item.tags || []).slice(0, 2).join(' · ');

  return `
    <article class="artist-card" data-card="${escapeHtml(item.id)}" data-collection="${escapeHtml(collectionName)}">
      <div class="card-inner">
        <div class="card-face card-front">
          <div class="card-top">
            <span class="artist-initials" aria-hidden="true">${escapeHtml(initials(item.name))}</span>
            <button class="save-button" type="button" data-save="${escapeHtml(item.id)}" aria-pressed="${saved}">
              ${icon(saved ? 'check' : 'bookmark')}<span>${saved ? 'Saved' : 'Save'}</span>
            </button>
          </div>
          <h3 class="artist-name">${escapeHtml(item.name)}</h3>
          <p class="artist-meta">${escapeHtml(summary || 'Explore artist details')}</p>
          <div class="tag-row">${(item.tags || []).slice(0, 3).map(tag =>
            `<span class="tag">${escapeHtml(tag)}</span>`
          ).join('')}</div>
          <button class="read-more" type="button" data-flip="${escapeHtml(item.id)}">
            <span>Read more</span>${icon('arrowRight')}
          </button>
        </div>
        <div class="card-face card-back">
          <div class="back-heading"><h3>${escapeHtml(item.name)}</h3></div>
          <div class="card-details">${detailMarkup(item.id, collectionName === 'saved' ? item : null)}</div>
          <button class="read-more" type="button" data-flip="${escapeHtml(item.id)}">
            <span>Show less</span>${icon('arrowLeft')}
          </button>
        </div>
      </div>
    </article>`;
}

function renderRail(element, items, collectionName, emptyMessage = 'No artists to show yet.') {
  element.innerHTML = items.length
    ? items.map(item => cardMarkup(item, collectionName)).join('')
    : `<p class="empty-state">${escapeHtml(emptyMessage)}</p>`;
  syncRailScrollbars();
}

// -------------------- Horizontal rail controls --------------------
function syncRailScrollbars() {
  document.querySelectorAll('.rail-scrollbar').forEach(slider => {
    const rail = document.getElementById(slider.dataset.railTarget);
    if (!rail) return;
    const max = Math.max(0, rail.scrollWidth - rail.clientWidth);
    slider.max = String(max);
    slider.value = String(Math.min(rail.scrollLeft, max));
    slider.hidden = max === 0;
  });
}

function setupRailScrollbars() {
  document.querySelectorAll('.rail-scrollbar').forEach(slider => {
    const rail = document.getElementById(slider.dataset.railTarget);
    if (!rail) return;
    slider.addEventListener('input', () => {
      rail.scrollLeft = Number(slider.value);
    });
    rail.addEventListener('scroll', () => {
      slider.value = String(rail.scrollLeft);
    }, { passive: true });
  });
  window.addEventListener('resize', syncRailScrollbars);
}

// -------------------- Discover and collection pages --------------------
function renderHomeSections() {
  artistRegistry.clear();
  renderRail(document.querySelector('#popular-rail'), popularArtists, 'popular');
  renderRail(document.querySelector('#canadian-rail'), canadianArtists, 'canadian');
  renderRail(document.querySelector('#rock-rail'), rockArtists, 'rock');
  renderRail(document.querySelector('#pop-rail'), popArtists, 'pop');
  renderRail(document.querySelector('#country-rail'), countryArtists, 'country');

  const unique = new Map();
  [popularArtists, canadianArtists, rockArtists, popArtists, countryArtists].flat().forEach(item => {
    if (!unique.has(item.id)) unique.set(item.id, item);
  });
  alphabeticalArtists = [...unique.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
  renderRail(document.querySelector('#alphabetical-rail'), alphabeticalArtists, 'alphabetical');
}

function getCollection(key) {
  const collections = {
    popular: { title: 'Popular artists', subtitle: 'Browse all featured popular artists.', artists: popularArtists },
    alphabetical: { title: 'Artists A–Z', subtitle: 'Browse the full artist list alphabetically.', artists: alphabeticalArtists },
    canadian: { title: 'Canadian artists', subtitle: 'Explore artists from Canada.', artists: canadianArtists },
    rock: { title: 'Popular in rock', subtitle: 'Explore popular rock artists.', artists: rockArtists },
    pop: { title: 'Popular in pop', subtitle: 'Explore popular pop artists.', artists: popArtists },
    country: { title: 'Popular in country', subtitle: 'Explore popular country artists.', artists: countryArtists }
  };
  return collections[key];
}

function populateFilter(select, values, allLabel) {
  const options = [...new Set(values.filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  select.innerHTML = `<option value="">${allLabel}</option>${options
    .map(value => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`)
    .join('')}`;
}

function renderCollection() {
  const query = collectionSearch.value.trim().toLocaleLowerCase();
  const genre = collectionGenre.value.toLocaleLowerCase();
  const country = collectionCountry.value.toLocaleLower();
  const matches = currentCollection.filter(item =>
    (!query || item.name.toLocaleLowerCase().includes(query)) &&
    (!genre || (item.tags || []).some(tag => tag.toLocaleLowerCase() === genre)) &&
    (!country || (item.country || item.area || '').toLocaleLowerCase() === country)
  );

  artistRegistry.clear();
  collectionGrid.innerHTML = matches.length
    ? matches.map(item => cardMarkup(item, currentCollectionKey)).join('')
    : '<p class="empty-state">No artists match those filters. Try changing your selections.</p>';
  collectionCount.textContent = `${matches.length} of ${currentCollection.length} artists`;
}

// -------------------- Navigation and routing --------------------
function activateNav(view) {
  document.querySelectorAll('.main-nav [data-view]').forEach(button => {
    const active = button.dataset.view === view;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
}

function showDiscover() {
  searchSequence += 1;
  searchController?.abort();
  currentView = 'discover';
  homeSections.hidden = false;
  resultsSection.hidden = true;
  collectionPage.hidden = true;
  setNotice('');
  activateNav('discover');
  renderHomeSections();
}

async function showSaved() {
  searchSequence += 1;
  searchController?.abort();
  currentView = 'saved';
  homeSections.hidden = true;
  collectionPage.hidden = true;
  resultsSection.hidden = false;
  resultsHeading.textContent = 'My Collection';
  resultsCount.textContent = 'Loading...';
  setNotice('Loading your saved artists...', 'loading');
  activateNav('saved');

  try {
    await refreshSavedArtists();
    if (currentView !== 'saved') return;
    resultsCount.textContent = `${savedArtists.length} ${savedArtists.length === 1 ? 'ARTIST' : 'ARTISTS'}`;
    setNotice('');
    renderRail(resultsRail, savedArtists, 'saved', 'Your collection is empty. Save an artist from Discover to start your list.');
  } catch (error) {
    resultsCount.textContent = '';
    setNotice(error.message, 'error');
    renderRail(resultsRail, [], 'saved', 'Your collection could not be loaded.');
  }
}

function showCollection(key) {
  const collection = getCollection(key);
  if (!collection) return showDiscover();

  searchSequence += 1;
  searchController?.abort();
  currentView = 'collection';
  currentCollectionKey = key;
  currentCollection = collection.artists;
  homeSections.hidden = true;
  resultsSection.hidden = true;
  collectionPage.hidden = false;
  collectionTitle.textContent = collection.title;
  collectionSubtitle.textContent = collection.subtitle;
  collectionSearch.value = '';
  collectionGenre.value = '';
  collectionCountry.value = '';
  populateFilter(collectionGenre, currentCollection.flatMap(item => item.tags || []), 'All genres');
  populateFilter(
    collectionCountry,
    currentCollection.map(item => item.country || item.area || ''),
    'All countries'
  );
  setNotice('');
  activateNav('discover');
  renderCollection();
}

function navigate(route) {
  const hash = `#${route}`;
  if (location.hash === hash) routeFromHash();
  else location.hash = route;
}

function routeFromHash() {
  const hashParts = location.hash.slice(1).split('/');
  if (hashParts[0] === 'collection' && hashParts[1]) {
    showCollection(decodeURIComponent(hashParts[1]));
  } else if (hashParts[0] === 'saved') {
    showSaved();
  } else if (hashParts[0] === 'search' && hashParts[2]) {
    const mode = ['artist', 'genre', 'place'].includes(hashParts[1]) ? hashParts[1] : 'artist';
    const term = decodeURIComponent(hashParts.slice(2).join('/'));
    searchMode.value = mode;
    searchInput.value = term;
    search(term, mode);
  } else {
    showDiscover();
  }
}

// -------------------- Search and artist details --------------------
async function search(query, mode = searchMode.value) {
  const term = query.trim();
  if (term.length < 2) {
    setNotice('Enter at least two characters to search.', 'error');
    searchInput.focus();
    return;
  }

  currentView = 'search';
  searchSequence += 1;
  const thisSearch = searchSequence;
  searchController?.abort();
  searchController = new AbortController();
  homeSections.hidden = true;
  collectionPage.hidden = true;
  resultsSection.hidden = false;
  resultsHeading.textContent = `Results for "${term}"`;
  resultsCount.textContent = '';
  resultsRail.innerHTML = '';
  setNotice('Searching the music catalog...', 'loading');
  activateNav('discover');

  try {
    const payload = await apiFetch(
      `/api/search?q=${encodeURIComponent(term)}&mode=${encodeURIComponent(mode)}`,
      { signal: searchController.signal }
    );
    if (thisSearch !== searchSequence) return;
    if (!Array.isArray(payload.artists)) throw new Error('Invalid artist search response.');
    renderRail(resultsRail, payload.artists, 'search', 'No artists found. Try another name, genre, or place.');
    resultsCount.textContent = `${payload.artists.length} ${payload.artists.length === 1 ? 'ARTIST' : 'ARTISTS'}`;
    setNotice('');
  } catch (error) {
    if (error.name === 'AbortError' || thisSearch !== searchSequence) return;
    setNotice(error.message, 'error');
    renderRail(resultsRail, [], 'search', 'The search could not be completed. Please try again.');
  }
}

async function loadDetails(id, card) {
  if (detailCache.get(id)?.status === 'loading' || detailCache.get(id)?.status === 'loaded') return;
  detailCache.set(id, { status: 'loading' });
  card.querySelector('.card-details').innerHTML = detailMarkup(id);

  try {
    const item = artistRegistry.get(id);
    if (!item) throw new Error('This artist card is no longer available.');
    const musicBrainzId = await resolveMusicBrainzId(item);
    const data = await apiFetch(`/api/artists/${encodeURIComponent(musicBrainzId)}`);
    detailCache.set(id, { status: 'loaded', data });
  } catch (error) {
    detailCache.set(id, { status: 'error', message: error.message });
  }

  document.querySelectorAll('[data-card]').forEach(currentCard => {
    if (currentCard.dataset.card === id) {
      const details = currentCard.querySelector('.card-details');
      const savedItem = currentCard.dataset.collection === 'saved' ? artistRegistry.get(id) : null;
      if (details) details.innerHTML = detailMarkup(id, savedItem);
    }
  });
}

// -------------------- Save, update, and delete actions --------------------
async function toggleSaved(id) {
  const item = artistRegistry.get(id);
  if (!item) return;
  const existing = getSavedRecord(item);

  try {
    if (existing) {
      await apiFetch(`/api/collection/${encodeURIComponent(existing._id)}`, { method: 'DELETE' });
      setNotice('Artist removed from My Collection.');
    } else {
      const musicBrainzId = await resolveMusicBrainzId(item);
      await apiFetch('/api/collection', {
        method: 'POST',
        body: {
          musicBrainzId,
          name: item.name,
          area: item.area || '',
          country: item.country || '',
          type: item.type || 'Artist',
          tags: item.tags || [],
          beginDate: item.beginDate || ''
        }
      });
      setNotice('Artist saved to My Collection.');
    }
    await refreshSavedArtists();
    if (currentView === 'saved') showSaved();
    else if (currentView === 'collection') renderCollection();
    else if (currentView === 'search') search(searchInput.value, searchMode.value);
    else renderHomeSections();
  } catch (error) {
    setNotice(error.message, 'error');
  }
}

async function updateSavedArtist(recordId, card) {
  const statusInput = card.querySelector(`[data-saved-status="${recordId}"]`);
  const noteInput = card.querySelector(`[data-saved-note="${recordId}"]`);
  if (!statusInput || !noteInput) return;

  try {
    await apiFetch(`/api/collection/${encodeURIComponent(recordId)}`, {
      method: 'PATCH',
      body: { status: statusInput.value, note: noteInput.value }
    });
    await refreshSavedArtists();
    setNotice('Your changes have been saved.');
    showSaved();
  } catch (error) {
    setNotice(error.message, 'error');
  }
}

async function removeSavedArtist(recordId) {
  try {
    await apiFetch(`/api/collection/${encodeURIComponent(recordId)}`, { method: 'DELETE' });
    await refreshSavedArtists();
    setNotice('Artist removed from My Collection.');
    showSaved();
  } catch (error) {
    setNotice(error.message, 'error');
  }
}

// -------------------- Event handlers --------------------
document.querySelector('#search-form').addEventListener('submit', event => {
  event.preventDefault();
  const term = searchInput.value.trim();
  if (term.length >= 2) navigate(`search/${searchMode.value}/${encodeURIComponent(term)}`);
  else search(term, searchMode.value);
});

document.querySelectorAll('[data-query]').forEach(button => {
  button.addEventListener('click', () => {
    searchInput.value = button.dataset.query;
    navigate(`search/${searchMode.value}/${encodeURIComponent(button.dataset.query)}`);
  });
});

searchMode.addEventListener('change', () => {
  searchInput.placeholder = searchMode.value === 'artist'
    ? 'Search artists, music, or places'
    : searchMode.value === 'genre'
      ? 'Try a genre, like rock'
      : 'Try a city or region';
});

document.querySelectorAll('[data-view]').forEach(button => {
  button.addEventListener('click', () => {
    navigate(button.dataset.view === 'saved' ? 'saved' : 'discover');
  });
});

document.querySelectorAll('[data-collection]').forEach(button => {
  button.addEventListener('click', () => navigate(`collection/${button.dataset.collection}`));
});

collectionSearch.addEventListener('input', renderCollection);
collectionGenre.addEventListener('change', renderCollection);
collectionCountry.addEventListener('change', renderCollection);
document.querySelector('#clear-filters').addEventListener('click', () => {
  collectionSearch.value = '';
  collectionGenre.value = '';
  collectionCountry.value = '';
  renderCollection();
});

document.addEventListener('click', event => {
  const saveButton = event.target.closest('[data-save]');
  if (saveButton) {
    saveButton.disabled = true;
    toggleSaved(saveButton.dataset.save).finally(() => {
      if (saveButton.isConnected) saveButton.disabled = false;
    });
    return;
  }

  const updateButton = event.target.closest('[data-update-saved]');
  if (updateButton) {
    const card = updateButton.closest('[data-card]');
    if (card) updateSavedArtist(updateButton.dataset.updateSaved, card);
    return;
  }

  const removeButton = event.target.closest('[data-remove-saved]');
  if (removeButton) {
    removeSavedArtist(removeButton.dataset.removeSaved);
    return;
  }

  const retryDetails = event.target.closest('[data-load-details]');
  if (retryDetails) {
    const card = retryDetails.closest('[data-card]');
    if (card) loadDetails(retryDetails.dataset.loadDetails, card);
    return;
  }

  const flipButton = event.target.closest('[data-flip]');
  if (!flipButton) return;
  const card = flipButton.closest('[data-card]');
  if (!card) return;

  card.classList.toggle('flipped');
  if (card.classList.contains('flipped')) loadDetails(flipButton.dataset.flip, card);
});

// -------------------- App startup --------------------
setupRailScrollbars();
window.addEventListener('hashchange', routeFromHash);
savedCount.textContent = '0';
routeFromHash();
refreshSavedArtists().catch(() => {});
