const { MongoClient } = require('mongodb');

const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DB = process.env.MONGODB_DB || 'soundatlas';

let mongoClient;
let savedArtistsCollectionPromise;

async function getSavedArtistsCollection() {
  if (!MONGODB_URI) {
    throw Object.assign(
      new Error('MongoDB Atlas is not configured. Set MONGODB_URI in your local .env file or Vercel project environment variables.'),
      { statusCode: 503 }
    );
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
        throw Object.assign(
          new Error('Could not connect to MongoDB Atlas. Check your connection string and Atlas network access.'),
          { statusCode: 503 }
        );
      }
    })();
  }

  return savedArtistsCollectionPromise;
}

function getDatabaseStatus() {
  return {
    persistentStorageConfigured: Boolean(MONGODB_URI),
    database: MONGODB_DB
  };
}

async function closeDatabase() {
  if (mongoClient) await mongoClient.close();
}

module.exports = {
  closeDatabase,
  getDatabaseStatus,
  getSavedArtistsCollection
};
