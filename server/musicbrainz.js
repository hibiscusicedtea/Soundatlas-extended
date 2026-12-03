const MUSICBRAINZ_API = 'https://musicbrainz.org/ws/2';

let musicBrainzQueue = Promise.resolve();
let lastMusicBrainzRequest = 0;

// MusicBrainz asks callers to make at most one request per second.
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

module.exports = { getArtistDetails, searchArtists };
