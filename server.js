// Soundatlas backend: serves the frontend and connects music APIs and MongoDB.
require('dotenv').config();

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const { MongoClient, ObjectId } = require('mongodb');

const PORT = process.env.PORT || 3000;
const PUBLIC_FOLDER = path.join(__dirname, 'public');
const MUSICBRAINZ_API = 'https://musicbrainz.org/ws/2';
const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DB = process.env.MONGODB_DB || 'soundatlas';

let mongoClient;
let savedArtistsCollectionPromise;
let musicBrainzQueue = Promise.resolve();
let lastMusicBrainzRequest = 0;

// Sends JSON responses consistently from every API route.
function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(payload));
}

function apiError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

// Gets the browser owner ID sent in the X-Soundatlas-Owner request header.
function getOwnerId(request) {
  const ownerId = request.headers['x-soundatlas-owner'];
  if (typeof ownerId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ownerId)) {
    throw apiError('A valid browser collection ID is required.');
  }
  return ownerId.toLowerCase();
}

// Reads and limits JSON bodies sent to POST and PATCH routes.
async function readJsonBody(request) {
  // Vercel may parse JSON before calling the function; local requests are streams.
  if (request.body !== undefined) {
    try {
      const body = typeof request.body === 'string' || Buffer.isBuffer(request.body)
        ? JSON.parse(request.body.toString())
        : request.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
      return body;
    } catch {
      throw apiError('Send valid JSON data.');
    }
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16000) throw apiError('The request is too large.', 413);
    chunks.push(chunk);
  }

  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw apiError('Send valid JSON data.');
  }
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

// Creates and reuses one MongoDB connection for the lifetime of the server.
async function getSavedArtistsCollection() {
  if (!MONGODB_URI) {
    throw apiError('MongoDB Atlas is not configured. Add MONGODB_URI to your .env file.', 503);
  }

  if (!savedArtistsCollectionPromise) {
    savedArtistsCollectionPromise = (async () => {
      const client = new MongoClient(MONGODB_URI);
      try {
        await client.connect();
        mongoClient = client;
        const collection = client.db(MONGODB_DB).collection('savedArtists');
        await collection.createIndex(
          { ownerId: 1, musicBrainzId: 1 },
          { unique: true }
        );
        return collection;
      } catch (error) {
        await client.close().catch(() => {});
        savedArtistsCollectionPromise = null;
        console.error(`MongoDB connection failed: ${error.message}`);
        throw apiError('Could not connect to MongoDB Atlas. Check your connection string and Atlas network access.', 503);
      }
    })();
  }

  return savedArtistsCollectionPromise;
}

// Keeps server-saved artist documents in the simple format used by the frontend.
function serializeSavedArtist(record) {
  return {
    _id: String(record._id),
    id: record.musicBrainzId,
    musicBrainzId: record.musicBrainzId,
    name: record.name,
    area: record.area || '',
    country: record.country || '',
    type: record.type || 'Artist',
    tags: Array.isArray(record.tags) ? record.tags : [],
    beginDate: record.beginDate || '',
    status: record.status || 'want-to-explore',
    note: record.note || '',
    savedAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : '',
    updatedAt: record.updatedAt instanceof Date ? record.updatedAt.toISOString() : ''
  };
}

// MusicBrainz asks callers to make at most one request per second.
// This queue reduces the chance of a 503 response.
async function musicBrainzFetch(url) {
  const request = musicBrainzQueue.then(async () => {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const wait = Math.max(0, 1050 - (Date.now() - lastMusicBrainzRequest));
      if (wait) await new Promise(resolve => setTimeout(resolve, wait));

      lastMusicBrainzRequest = Date.now();
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Soundatlas/1.0'
        }
      });

      if (response.status === 503 && attempt < 3) {
        await new Promise(resolve => setTimeout(resolve, 1000 * attempt));
        continue;
      }
      if (!response.ok) throw new Error(`MusicBrainz returned HTTP ${response.status}`);
      return response.json();
    }
  });

  musicBrainzQueue = request.catch(() => {});
  return request;
}

// Searches artists by name, genre tag, or place.
async function searchArtists(query, mode) {
  const field = { artist: 'artist', genre: 'tag', place: 'area' }[mode] || 'artist';
  const safeQuery = query.replaceAll('"', '').trim();
  const params = new URLSearchParams({
    query: `${field}:"${safeQuery}"`,
    fmt: 'json',
    limit: '12'
  });
  const data = await musicBrainzFetch(`${MUSICBRAINZ_API}/artist/?${params}`);

  return (data.artists || []).map(record => ({
    id: record.id,
    name: record.name,
    type: record.type || 'Artist',
    area: record.area?.name || record['begin-area']?.name || 'Location not listed',
    country: record.country || '',
    beginDate: record['life-span']?.begin || '',
    endDate: record['life-span']?.end || '',
    ended: Boolean(record['life-span']?.ended),
    disambiguation: record.disambiguation || '',
    tags: (record.tags || [])
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(tag => tag.name)
  }));
}

// Loads an artist's biography, releases, and location from MusicBrainz.
async function getArtistDetails(id) {
  const artist = await musicBrainzFetch(
    `${MUSICBRAINZ_API}/artist/${encodeURIComponent(id)}?inc=url-rels+release-groups&fmt=json`
  );

  const wikidataRelation = (artist.relations || []).find(relation =>
    /wikidata\.org\/wiki\/Q\d+/i.test(relation.url?.resource || '')
  );
  const qid = wikidataRelation?.url?.resource.match(/Q\d+/)?.[0];
  let wikidata = null;

  if (qid) {
    try {
      const response = await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`);
      if (response.ok) {
        const payload = await response.json();
        const entity = payload.entities?.[qid];
        if (entity) {
          wikidata = {
            description: entity.descriptions?.en?.value || '',
            wikipediaUrl: entity.sitelinks?.enwiki?.url || `https://www.wikidata.org/wiki/${qid}`
          };
        }
      }
    } catch {
      // Wikidata is optional; MusicBrainz details remain available.
    }
  }

  return {
    id: artist.id,
    name: artist.name,
    type: artist.type || 'Artist',
    area: artist.area?.name || artist['begin-area']?.name || 'Location not listed',
    country: artist.country || '',
    beginDate: artist['life-span']?.begin || '',
    endDate: artist['life-span']?.end || '',
    disambiguation: artist.disambiguation || '',
    tags: (artist.tags || [])
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(tag => tag.name),
    releases: (artist['release-groups'] || []).slice(0, 5).map(release => ({
      title: release.title,
      type: release['primary-type'] || 'Release',
      year: release['first-release-date']?.slice(0, 4) || ''
    })),
    wikidata
  };
}

// Handles all MongoDB CRUD routes for saved artists.
async function handleCollection(request, response, url) {
  const ownerId = getOwnerId(request);
  const collection = await getSavedArtistsCollection();

  if (url.pathname === '/api/collection') {
    if (request.method === 'GET') {
      const records = await collection.find({ ownerId }).sort({ createdAt: -1 }).toArray();
      return sendJson(response, 200, { artists: records.map(serializeSavedArtist) });
    }

    if (request.method === 'POST') {
      const body = await readJsonBody(request);
      const musicBrainzId = cleanText(body.musicBrainzId || body.id, 36).toLowerCase();
      const name = cleanText(body.name, 160);

      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(musicBrainzId) || !name) {
        throw apiError('A valid MusicBrainz artist ID and name are required.');
      }

      const now = new Date();
      const validStatuses = new Set(['want-to-explore', 'explored', 'favourite']);
      const record = {
        ownerId,
        musicBrainzId,
        name,
        area: cleanText(body.area, 120),
        country: cleanText(body.country, 100),
        type: cleanText(body.type, 50) || 'Artist',
        tags: Array.isArray(body.tags)
          ? body.tags.filter(tag => typeof tag === 'string').slice(0, 5).map(tag => cleanText(tag, 50)).filter(Boolean)
          : [],
        beginDate: cleanText(body.beginDate, 20),
        status: validStatuses.has(body.status) ? body.status : 'want-to-explore',
        note: cleanText(body.note, 500),
        createdAt: now,
        updatedAt: now
      };

      await collection.updateOne(
        { ownerId, musicBrainzId },
        { $setOnInsert: record },
        { upsert: true }
      );
      const saved = await collection.findOne({ ownerId, musicBrainzId });
      return sendJson(response, 201, { artist: serializeSavedArtist(saved) });
    }

    response.setHeader('Allow', 'GET, POST');
    return sendJson(response, 405, { error: 'Use GET or POST for this route.' });
  }

  const match = url.pathname.match(/^\/api\/collection\/([0-9a-f]{24})$/i);
  if (!match) return sendJson(response, 404, { error: 'Collection route not found.' });

  const recordId = new ObjectId(match[1]);

  if (request.method === 'PATCH') {
    const body = await readJsonBody(request);
    const updates = {};
    const validStatuses = new Set(['want-to-explore', 'explored', 'favourite']);

    if (Object.hasOwn(body, 'status')) {
      if (!validStatuses.has(body.status)) throw apiError('Choose a valid collection status.');
      updates.status = body.status;
    }
    if (Object.hasOwn(body, 'note')) {
      if (typeof body.note !== 'string' || body.note.length > 500) {
        throw apiError('Notes must be 500 characters or fewer.');
      }
      updates.note = body.note.trim();
    }
    if (!Object.keys(updates).length) throw apiError('Include a status or note to update.');

    updates.updatedAt = new Date();
    const result = await collection.updateOne({ _id: recordId, ownerId }, { $set: updates });
    if (!result.matchedCount) throw apiError('That artist is not in your collection.', 404);

    const saved = await collection.findOne({ _id: recordId, ownerId });
    return sendJson(response, 200, { artist: serializeSavedArtist(saved) });
  }

  if (request.method === 'DELETE') {
    const result = await collection.deleteOne({ _id: recordId, ownerId });
    if (!result.deletedCount) throw apiError('That artist is not in your collection.', 404);
    return sendJson(response, 200, { ok: true });
  }

  response.setHeader('Allow', 'PATCH, DELETE');
  return sendJson(response, 405, { error: 'Use PATCH or DELETE for this route.' });
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
};

// Shared request handler: local Node and the Vercel API function use the same routes.
async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);

  try {
    if (url.pathname === '/api/health') {
      if (request.method !== 'GET') return sendJson(response, 405, { error: 'Use GET for health.' });
      return sendJson(response, 200, {
        ok: true,
        persistentStorageConfigured: Boolean(MONGODB_URI),
        database: MONGODB_DB
      });
    }

    if (url.pathname === '/api/collection' || url.pathname.startsWith('/api/collection/')) {
      return await handleCollection(request, response, url);
    }

    if (url.pathname === '/api/search') {
      if (request.method !== 'GET') return sendJson(response, 405, { error: 'Use GET for search.' });
      const query = (url.searchParams.get('q') || '').trim();
      if (query.length < 2) return sendJson(response, 400, { error: 'Enter at least two characters.' });
      if (query.length > 80) return sendJson(response, 400, { error: 'Search is limited to 80 characters.' });
      const mode = ['artist', 'genre', 'place'].includes(url.searchParams.get('mode'))
        ? url.searchParams.get('mode')
        : 'artist';
      return sendJson(response, 200, { artists: await searchArtists(query, mode) });
    }

    const detailMatch = url.pathname.match(/^\/api\/artists\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i);
    if (detailMatch) {
      if (request.method !== 'GET') return sendJson(response, 405, { error: 'Use GET for artist details.' });
      return sendJson(response, 200, await getArtistDetails(detailMatch[1]));
    }
    if (url.pathname.startsWith('/api/')) {
      return sendJson(response, 404, { error: 'API route not found.' });
    }

    // GET/HEAD serve the website. Other methods are rejected.
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return sendJson(response, 405, { error: 'Use GET or HEAD for static files.' });
    }

    let requestedPath;
    try {
      requestedPath = decodeURIComponent(url.pathname);
    } catch {
      return sendJson(response, 400, { error: 'The request URL is malformed.' });
    }

    const relativePath = requestedPath === '/' ? '/index.html' : requestedPath;
    const filePath = path.normalize(path.join(PUBLIC_FOLDER, relativePath));
    if (!filePath.startsWith(PUBLIC_FOLDER + path.sep)) {
      response.writeHead(403);
      return response.end('Forbidden');
    }

    fs.readFile(filePath, (error, contents) => {
      if (error) {
        response.writeHead(404);
        return response.end('Not found');
      }
      response.writeHead(200, {
        'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
        'Cache-Control': 'no-cache'
      });
      response.end(request.method === 'HEAD' ? undefined : contents);
    });
  } catch (error) {
    console.error(error.message);
    sendJson(response, error.statusCode || 502, {
      error: error.statusCode ? error.message : 'The music data service is unavailable. Please try again.'
    });
  }
}

// Vercel imports this handler without opening a listening server.
module.exports = handleRequest;

if (require.main === module) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Soundatlas is running at http://localhost:${PORT}`);
  });

  async function closeServer() {
    if (mongoClient) await mongoClient.close();
    server.close(() => process.exit(0));
  }

  process.on('SIGINT', closeServer);
  process.on('SIGTERM', closeServer);
}
