#!/usr/bin/env python3
"""Snapshot Playlist: create a Spotify playlist from a fixed list or from a photo.

Usage:
    python playlist.py --list        # fixed list mode -> "Snapshot" playlist
    python playlist.py photo.jpg     # photo mode -> playlist named by Claude

Config comes from a .env file next to this script (see .env.example).
Auth uses Spotify Authorization Code with PKCE; the token is cached in
.spotify_token.json so you only log in once.
"""

import base64
import hashlib
import http.server
import json
import mimetypes
import os
import secrets
import sys
import threading
import time
import urllib.parse
import webbrowser

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
ENV_PATH = os.path.join(HERE, ".env")
TOKEN_PATH = os.path.join(HERE, ".spotify_token.json")

SPOTIFY_AUTH_URL = "https://accounts.spotify.com/authorize"
SPOTIFY_TOKEN_URL = "https://accounts.spotify.com/api/token"
SPOTIFY_API = "https://api.spotify.com/v1"
SCOPES = "playlist-modify-private playlist-modify-public"

ANTHROPIC_API = "https://api.anthropic.com/v1/messages"
ANTHROPIC_MODEL = "claude-sonnet-4-6"
PHOTO_SYSTEM_PROMPT = (
    "You turn a photo into a playlist. Respond ONLY with JSON, no markdown, no "
    'preamble: {"vibe": short 2-5 word playlist title, "why": one sentence on '
    'the mood, "songs":[{"artist":"","title":""}, ... 12 items]}. Pick real, '
    "well-known songs that fit the setting, light, colour, energy and any era "
    "cues. Mix familiar and less obvious picks."
)

FIXED_PLAYLIST_NAME = "Snapshot"
FIXED_PLAYLIST_DESCRIPTION = "Made with Claude Code"
FIXED_TRACK_URIS = [
    "spotify:track:3ErsOxqe2RmXkR65wkygDz",  # What's Love Got to Do with It - Tina Turner
    "spotify:track:4KTtYhxFtFL7mBwnjkKfLm",  # Glamorous - Fergie
    "spotify:track:0PDUDa38GO8lMxLCRc4lL1",  # PILLOWTALK - ZAYN
    "spotify:track:2ZBNclC5wm4GtiWaeh0DMx",  # Single Ladies (Put a Ring on It) - Beyoncé
    "spotify:track:7ACxUo21jtTHzy7ZEV56vU",  # Crazy Train - Ozzy Osbourne
    "spotify:track:4WhyHQ2BXi2VU1iaFbF6jv",  # Desert Rose - Sting
    "spotify:track:0v9kGNjkKdQUdDoBIuiph4",  # My Prerogative - Bobby Brown
    "spotify:track:4giIdAr7Plyu5LQzBOR4FP",  # All Night Long (All Night) - Lionel Richie
    "spotify:track:7L3b6iaVhDVjfo52Hbvh9Z",  # Edge of Seventeen - Stevie Nicks
    "spotify:track:3EvpaRZkKWxsgDIO2zMH7g",  # Heaven Is a Place on Earth - Belinda Carlisle
    "spotify:track:44aTAUBF0g6sMkMNE8I5kd",  # Every Little Thing She Does Is Magic - The Police
]


# --------------------------------------------------------------------------- #
# Config
# --------------------------------------------------------------------------- #

def load_env(path=ENV_PATH):
    """Minimal .env reader: KEY=VALUE lines, '#' comments, optional quotes."""
    env = {}
    if not os.path.exists(path):
        return env
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            env[key.strip()] = value
    return env


def die(message, code=1):
    print(f"error: {message}", file=sys.stderr)
    sys.exit(code)


# --------------------------------------------------------------------------- #
# Spotify auth (Authorization Code with PKCE)
# --------------------------------------------------------------------------- #

class _CallbackHandler(http.server.BaseHTTPRequestHandler):
    """Catches /callback?code=... (or ?error=...) from the Spotify redirect."""

    result = {}

    def do_GET(self):  # noqa: N802 (stdlib naming)
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path != "/callback":
            self.send_response(404)
            self.end_headers()
            return
        query = urllib.parse.parse_qs(parsed.query)
        _CallbackHandler.result = {k: v[0] for k, v in query.items()}
        body = ("Login received. You can close this tab and return to the terminal."
                if "code" in query else
                f"Spotify returned an error: {query.get('error', ['unknown'])[0]}")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(f"<html><body><p>{body}</p></body></html>".encode("utf-8"))

    def log_message(self, *_args):  # silence default request logging
        pass


class SpotifyAuth:
    def __init__(self, client_id, redirect_uri, token_path=TOKEN_PATH):
        if not client_id:
            die("SPOTIFY_CLIENT_ID is missing from .env")
        self.client_id = client_id
        self.redirect_uri = redirect_uri or "http://127.0.0.1:8888/callback"
        self.token_path = token_path

    # -- token cache -------------------------------------------------------- #

    def _load_cached(self):
        if not os.path.exists(self.token_path):
            return None
        try:
            with open(self.token_path, encoding="utf-8") as fh:
                return json.load(fh)
        except (OSError, ValueError):
            return None

    def _save(self, token):
        token = dict(token)
        token["expires_at"] = time.time() + int(token.get("expires_in", 3600))
        with open(self.token_path, "w", encoding="utf-8") as fh:
            json.dump(token, fh, indent=2)
        try:
            os.chmod(self.token_path, 0o600)
        except OSError:
            pass
        return token

    # -- public ------------------------------------------------------------- #

    def access_token(self):
        cached = self._load_cached()
        if cached and cached.get("access_token"):
            if time.time() < cached.get("expires_at", 0) - 60:
                return cached["access_token"]
            if cached.get("refresh_token"):
                refreshed = self._refresh(cached["refresh_token"])
                if refreshed:
                    return refreshed["access_token"]
        token = self._login()
        return token["access_token"]

    # -- flows -------------------------------------------------------------- #

    def _refresh(self, refresh_token):
        resp = requests.post(SPOTIFY_TOKEN_URL, data={
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": self.client_id,
        }, timeout=30)
        if resp.status_code != 200:
            print("Cached token could not be refreshed; logging in again.")
            return None
        token = resp.json()
        # Spotify may omit a new refresh token; keep the old one in that case.
        token.setdefault("refresh_token", refresh_token)
        return self._save(token)

    def _login(self):
        verifier = base64.urlsafe_b64encode(secrets.token_bytes(64)).rstrip(b"=").decode()
        challenge = base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        state = secrets.token_urlsafe(16)

        parsed = urllib.parse.urlparse(self.redirect_uri)
        host, port = parsed.hostname or "127.0.0.1", parsed.port or 8888
        try:
            server = http.server.HTTPServer((host, port), _CallbackHandler)
        except OSError as exc:
            die(f"could not listen on {host}:{port} for the Spotify callback: {exc}")
        _CallbackHandler.result = {}
        thread = threading.Thread(target=server.handle_request, daemon=True)
        thread.start()

        auth_url = SPOTIFY_AUTH_URL + "?" + urllib.parse.urlencode({
            "client_id": self.client_id,
            "response_type": "code",
            "redirect_uri": self.redirect_uri,
            "scope": SCOPES,
            "state": state,
            "code_challenge_method": "S256",
            "code_challenge": challenge,
        })
        print("Opening Spotify login in your browser...")
        if not webbrowser.open(auth_url):
            print("Could not open a browser automatically. Open this URL manually:")
        print(auth_url)

        thread.join(timeout=300)
        server.server_close()
        result = _CallbackHandler.result
        if not result:
            die("timed out waiting for the Spotify login callback (5 minutes)")
        if result.get("error"):
            die(f"Spotify login failed: {result['error']}")
        if result.get("state") != state:
            die("state mismatch in Spotify callback; refusing to continue")

        resp = requests.post(SPOTIFY_TOKEN_URL, data={
            "grant_type": "authorization_code",
            "code": result["code"],
            "redirect_uri": self.redirect_uri,
            "client_id": self.client_id,
            "code_verifier": verifier,
        }, timeout=30)
        if resp.status_code != 200:
            _explain_token_error(resp)
        return self._save(resp.json())


def _explain_token_error(resp):
    try:
        payload = resp.json()
    except ValueError:
        payload = {}
    desc = payload.get("error_description", "") or resp.text
    if "redirect" in desc.lower():
        die("Spotify says the redirect URI does not match. Add "
            "http://127.0.0.1:8888/callback under Settings -> Redirect URIs for "
            "this app at https://developer.spotify.com/dashboard, save, and rerun.")
    die(f"token exchange failed ({resp.status_code}): {desc}")


# --------------------------------------------------------------------------- #
# Spotify Web API
# --------------------------------------------------------------------------- #

class Spotify:
    def __init__(self, access_token):
        self.session = requests.Session()
        self.session.headers["Authorization"] = f"Bearer {access_token}"

    def _request(self, method, path, **kwargs):
        resp = self.session.request(method, SPOTIFY_API + path, timeout=30, **kwargs)
        if resp.status_code == 429:
            wait = int(resp.headers.get("Retry-After", "2"))
            print(f"Rate limited by Spotify; waiting {wait}s...")
            time.sleep(wait)
            resp = self.session.request(method, SPOTIFY_API + path, timeout=30, **kwargs)
        if resp.status_code >= 400:
            try:
                msg = resp.json().get("error", {}).get("message", resp.text)
            except ValueError:
                msg = resp.text
            die(f"Spotify API {method} {path} failed ({resp.status_code}): {msg}")
        return resp.json() if resp.content else {}

    def me(self):
        return self._request("GET", "/me")

    def create_playlist(self, user_id, name, description, public=False):
        return self._request("POST", f"/users/{user_id}/playlists", json={
            "name": name,
            "description": description,
            "public": public,
        })

    def add_tracks(self, playlist_id, uris):
        for i in range(0, len(uris), 100):  # API accepts max 100 per call
            self._request("POST", f"/playlists/{playlist_id}/tracks",
                          json={"uris": uris[i:i + 100]})

    def search_track(self, title, artist):
        data = self._request("GET", "/search", params={
            "type": "track",
            "limit": 1,
            "q": f"track:{title} artist:{artist}",
        })
        items = data.get("tracks", {}).get("items", [])
        return items[0] if items else None


def build_playlist(spotify, name, description, uris):
    user = spotify.me()
    playlist = spotify.create_playlist(user["id"], name, description, public=False)
    spotify.add_tracks(playlist["id"], uris)
    url = playlist.get("external_urls", {}).get("spotify") \
        or f"https://open.spotify.com/playlist/{playlist['id']}"
    return url


# --------------------------------------------------------------------------- #
# Modes
# --------------------------------------------------------------------------- #

def run_fixed_list(spotify):
    print(f'Creating "{FIXED_PLAYLIST_NAME}" with {len(FIXED_TRACK_URIS)} tracks...')
    url = build_playlist(spotify, FIXED_PLAYLIST_NAME, FIXED_PLAYLIST_DESCRIPTION,
                         FIXED_TRACK_URIS)
    print(f"Done: {url}")


def ask_claude_for_songs(api_key, image_path):
    if not api_key:
        die("ANTHROPIC_API_KEY is missing from .env (needed for photo mode)")
    if not os.path.isfile(image_path):
        die(f"image not found: {image_path}")
    media_type, _ = mimetypes.guess_type(image_path)
    if media_type not in ("image/jpeg", "image/png", "image/gif", "image/webp"):
        die(f"unsupported image type for {image_path}; use jpg, png, gif or webp")
    with open(image_path, "rb") as fh:
        image_b64 = base64.b64encode(fh.read()).decode("ascii")

    resp = requests.post(ANTHROPIC_API, headers={
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }, json={
        "model": ANTHROPIC_MODEL,
        "max_tokens": 1024,
        "system": PHOTO_SYSTEM_PROMPT,
        "messages": [{
            "role": "user",
            "content": [
                {"type": "image", "source": {
                    "type": "base64", "media_type": media_type, "data": image_b64}},
                {"type": "text", "text": "Turn this photo into a playlist."},
            ],
        }],
    }, timeout=120)
    if resp.status_code != 200:
        die(f"Anthropic API failed ({resp.status_code}): {resp.text}")

    text = "".join(block.get("text", "") for block in resp.json().get("content", [])
                   if block.get("type") == "text").strip()
    # Be tolerant of a stray code fence despite the "no markdown" instruction.
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    try:
        data = json.loads(text.strip())
    except ValueError:
        die(f"could not parse JSON from Claude's reply:\n{text}")
    songs = data.get("songs") or []
    if not data.get("vibe") or not songs:
        die(f"Claude's reply is missing 'vibe' or 'songs':\n{text}")
    return data["vibe"], data.get("why", ""), songs


def run_photo(spotify, api_key, image_path):
    print(f"Reading the mood of {image_path}...")
    vibe, why, songs = ask_claude_for_songs(api_key, image_path)
    print(f"Vibe: {vibe}")
    if why:
        print(f"Why: {why}")

    uris = []
    for song in songs:
        title, artist = song.get("title", ""), song.get("artist", "")
        if not title:
            continue
        track = spotify.search_track(title, artist)
        if track:
            uris.append(track["uri"])
            print(f"  found   {track['name']} - {track['artists'][0]['name']}")
        else:
            print(f"  missed  {title} - {artist}")
    print(f"Found {len(uris)} of {len(songs)} songs on Spotify.")
    if not uris:
        die("no tracks found; not creating an empty playlist")

    url = build_playlist(spotify, vibe, why or "Made with Claude Code", uris)
    print(f"Done: {url}")


# --------------------------------------------------------------------------- #
# Entry point
# --------------------------------------------------------------------------- #

def main(argv):
    if len(argv) != 2 or argv[1] in ("-h", "--help"):
        print(__doc__.strip())
        return 0 if len(argv) == 2 else 2

    env = load_env()
    auth = SpotifyAuth(env.get("SPOTIFY_CLIENT_ID"), env.get("SPOTIFY_REDIRECT_URI"))
    spotify = Spotify(auth.access_token())

    if argv[1] == "--list":
        run_fixed_list(spotify)
    else:
        run_photo(spotify, env.get("ANTHROPIC_API_KEY"), argv[1])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
