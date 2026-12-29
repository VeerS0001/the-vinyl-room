import express from "express";
import dotenv from "dotenv";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

dotenv.config();
const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Spotify returns here after sign-in. On Vercel that is the site's main address.
const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const redirectUri = process.env.SPOTIFY_REDIRECT_URI || (productionHost ? `https://${productionHost}/` : "http://127.0.0.1:3000/");

// Without a .env file, use the same public Client ID as the published site.
const published = JSON.parse(readFileSync(path.join(__dirname, "public/config.json"), "utf8"));

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/config", (_req, res) => {
  res.json({
    spotifyClientId: process.env.SPOTIFY_CLIENT_ID || published.spotifyClientId || "",
    spotifyRedirectUri: redirectUri,
    supabaseUrl: process.env.SUPABASE_URL || published.supabaseUrl || "",
    supabaseKey: process.env.SUPABASE_KEY || published.supabaseKey || ""
  });
});

// Vercel runs the exported app itself; on your own computer it listens locally.
if (!process.env.VERCEL) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, "127.0.0.1", () => console.log(`The Vinyl Room is running at http://127.0.0.1:${port}`));
}

export default app;
