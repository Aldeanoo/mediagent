"""Read public profile metadata without downloading media or using a session."""

import argparse
from datetime import datetime, timezone
from html.parser import HTMLParser
from itertools import islice
import json
import re
import subprocess
import sys
import time
from urllib.parse import parse_qs, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


def published(timestamp, upload_date=None):
    try:
        dt = datetime.fromtimestamp(timestamp, timezone.utc) if timestamp else datetime.strptime(upload_date, "%Y%m%d")
        return dt.replace(tzinfo=timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def present(fields):
    return {key: value for key, value in fields.items() if value is not None}


def ytdlp_post(platform, row):
    external_id = row.get("id")
    url = row.get("webpage_url") or row.get("url")
    if platform == "youtube" and external_id:
        url = url if url and url.startswith("https://www.youtube.com/shorts/") else f"https://www.youtube.com/watch?v={external_id}"
    if not external_id or not isinstance(url, str) or not url.startswith("https://"):
        return None
    return present({
        "externalId": external_id, "url": url, "caption": row.get("title"),
        "type": "short" if "/shorts/" in url else "video",
        "publishedAt": published(row.get("timestamp"), row.get("upload_date")),
        "views": row.get("view_count"), "likes": row.get("like_count"),
        "comments": row.get("comment_count"), "shares": row.get("repost_count"),
    })


def instagram_post(post):
    kind = {"GraphSidecar": "carousel", "GraphVideo": "reel"}.get(post.typename, "post")
    return present({
        "externalId": post.shortcode, "url": f"https://www.instagram.com/p/{post.shortcode}/",
        "type": kind, "caption": post.caption, "publishedAt": post.date_utc.replace(tzinfo=timezone.utc).isoformat(),
        "views": post.video_view_count if post.is_video else None, "likes": max(0, post.likes) if post.likes >= 0 else None,
        "comments": post.comments if post.comments >= 0 else None,
    })


def failure_status(error):
    message = str(error).lower()
    if "captcha" in message:
        return "captcha", "La red solicitó un captcha."
    if any(fragment in message for fragment in ("login", "log in", "sign in", "sign-in", "429", "403", "rate limit", "too many requests", "cookies", "not a bot")):
        return "login_wall", "La red exige iniciar sesión o ha limitado las consultas públicas."
    if any(fragment in message for fragment in ("404", "not found", "does not exist", "doesn't exist")):
        return "not_found", "El perfil no está disponible."
    return "error", "La lectura pública no pudo completarse."


def facebook_video_links(html, page_url, limit):
    class VideoLinks(HTMLParser):
        def __init__(self):
            super().__init__()
            self.ids = {}

        def handle_starttag(self, tag, attrs):
            href = dict(attrs).get("href")
            if tag != "a" or not href or len(self.ids) >= limit:
                return
            parsed = urlsplit(urljoin(page_url, href))
            if parsed.hostname not in ("facebook.com", "www.facebook.com", "m.facebook.com"):
                return
            match = re.fullmatch(r"/(?:[^/]+/videos|reel)/(\d+)/?", parsed.path)
            video_id = match[1] if match else None
            if parsed.path.rstrip("/") == "/watch":
                video_id = parse_qs(parsed.query).get("v", [None])[0]
            if video_id and re.fullmatch(r"\d+", video_id):
                self.ids[video_id] = f"https://www.facebook.com/watch/?v={video_id}"

    parser = VideoLinks()
    parser.feed(html)
    return list(parser.ids.values())


def facebook_video_page(url, limit):
    class FacebookRedirect(HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, message, headers, new_url):
            target = urlsplit(new_url)
            if target.hostname not in ("facebook.com", "www.facebook.com", "m.facebook.com") or target.scheme != "https":
                raise RuntimeError("Unexpected page redirect")
            if target.path.startswith(("/login", "/checkpoint")):
                raise RuntimeError("Login required")
            return super().redirect_request(req, fp, code, message, headers, new_url)

    page_url = url if "profile.php" in url else url + "/videos"
    with build_opener(FacebookRedirect()).open(Request(page_url, headers={"Accept": "text/html"}), timeout=20) as response:
        body = response.read(2 * 1024 * 1024).decode("utf-8", errors="replace")
    links = facebook_video_links(body, page_url, limit)
    if not links and re.search(r'<form[^>]+(?:action="[^"]*/login|id="login_form)', body):
        raise RuntimeError("Login required")
    return links


def read_ytdlp(platform, url, limit):
    if platform == "youtube" and not url.endswith(("/videos", "/shorts")):
        url += "/videos"
    targets = facebook_video_page(url, limit) if platform == "facebook" else [url]
    if not targets:
        return {}, []
    result = subprocess.run(
        [sys.executable, "-B", "-m", "yt_dlp", "--ignore-config", "--dump-json", "--skip-download",
         "--flat-playlist", "--playlist-end", str(limit), "--socket-timeout", "20", "--retries", "0",
         "--extractor-retries", "0", "--sleep-requests", "1", "--", *targets],
        capture_output=True, encoding="utf-8", errors="replace", timeout=90, check=False,
    )
    if "No module named yt_dlp" in result.stderr:
        raise ModuleNotFoundError("yt-dlp is missing from the worker environment")
    rows = [json.loads(line) for line in result.stdout.splitlines() if line.startswith("{")][:limit]
    posts = [post for row in rows if (post := ytdlp_post(platform, row)) is not None]
    if not posts and result.returncode:
        raise RuntimeError(result.stderr)
    stats = next((row["channel_follower_count"] for row in rows if row.get("channel_follower_count") is not None), None)
    return present({"followers": stats}), posts


def read_instagram(handle, limit):
    import instaloader
    loader = instaloader.Instaloader(quiet=True, max_connection_attempts=1, request_timeout=20,
                                    download_pictures=False, download_videos=False)
    profile = instaloader.Profile.from_username(loader.context, handle.lstrip("@"))
    if profile.is_private:
        raise RuntimeError("Login required")
    stats = {"followers": profile.followers, "following": profile.followees, "posts": profile.mediacount}
    posts = [instagram_post(post) for post in islice(profile.get_posts(), limit)]
    return stats, posts


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=12, choices=range(1, 13))
    args = parser.parse_args()
    profiles = json.loads(sys.stdin.readline())
    batches = {}
    for index, profile in enumerate(profiles):
        if index:
            time.sleep(4)
        item = {key: profile[key] for key in ("platform", "profileUrl", "handle", "isOwn")}
        instagram = item["platform"] == "instagram"
        source = "instaloader" if instagram else "ytdlp"
        try:
            stats, posts = (read_instagram(item["handle"], args.limit) if instagram
                            else read_ytdlp(item["platform"], item["profileUrl"], args.limit))
            item.update(status="ok", profile=stats, posts=posts)
        except Exception as error:
            if isinstance(error, ModuleNotFoundError):
                raise
            status, message = failure_status(error)
            item.update(status=status, message=message, posts=[])
        batch = batches.setdefault(source, {"source": source, "items": []})
        batch["items"].append(item)
    collected_at = datetime.now(timezone.utc).isoformat()
    print(json.dumps({"batches": [dict(batch, collectedAt=collected_at) for batch in batches.values()]}))


if __name__ == "__main__":
    main()
