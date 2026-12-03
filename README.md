# Soundatlas

An artist discovery website with a browser-based frontend, a Node.js API, MusicBrainz and Wikidata data, and MongoDB Atlas persistence.

## Project structure

```text
api/
  [...path].js       Vercel entry point for /api/* requests
public/
  index.html         Page structure
  app.js             Browser interactions and rendering
  styles.css         Page styles
server/
  index.js           Shared API routes and local web server
  database.js        MongoDB connection and saved-artists collection
  musicbrainz.js     MusicBrainz search and artist details
package.json         Dependencies and local start command
package-lock.json    Exact installed dependency versions
```

`api/[...path].js` forwards Vercel API requests to the shared handler in `server/index.js`. Locally, `npm start` runs that same handler as a web server. The browser files stay in `public/`.

## Run locally

1. Install dependencies with `npm install`.
2. Set `MONGODB_URI` and `MONGODB_DB=soundatlas` in your local `.env` file.
3. Run `npm start` and open `http://localhost:3000`.

Keep `.env` private and out of GitHub. On Vercel, add those values under **Project Settings → Environment Variables** and redeploy; Vercel does not read your local `.env` file.