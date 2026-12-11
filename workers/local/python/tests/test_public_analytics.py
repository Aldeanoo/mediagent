import json
from pathlib import Path
import unittest
from unittest.mock import patch

from instaloader import Instaloader, load_structure

from mos_worker.public_analytics import facebook_video_links, failure_status, instagram_post, read_ytdlp


FIXTURES = Path(__file__).with_name("fixtures")


class PublicAnalyticsTest(unittest.TestCase):
    def test_reads_ytdlp_flat_playlist_fields_without_network(self):
        response = (FIXTURES / "ytdlp-youtube.json").read_text(encoding="utf-8")
        with patch("mos_worker.public_analytics.subprocess.run") as run:
            run.return_value.stdout = response
            run.return_value.returncode = 0
            profile, posts = read_ytdlp("youtube", "https://www.youtube.com/@GoogleDevelopers", 3)
        self.assertEqual(profile, {})
        self.assertEqual(posts[0]["externalId"], "E02Hngge0zI")
        self.assertEqual(posts[0]["views"], 520)
        self.assertNotIn("publishedAt", posts[0])
        self.assertIn("--skip-download", run.call_args.args[0])
        self.assertEqual(run.call_args.args[0][-1], "https://www.youtube.com/@GoogleDevelopers/videos")

    def test_normalizes_archived_instagram_post_fields_without_network(self):
        data = json.loads((FIXTURES / "instagram-post.json").read_text(encoding="utf-8"))
        with Instaloader(quiet=True) as loader:
            with patch.object(loader.context, "get_json", side_effect=AssertionError("network request")):
                post = instagram_post(load_structure(loader.context, data))
        self.assertEqual(post["type"], "post")
        self.assertEqual(post["likes"], 299)
        self.assertEqual(post["comments"], 11)
        self.assertEqual(post["url"], "https://www.instagram.com/p/BbgN5SJF5rO/")

    def test_marks_access_limits(self):
        self.assertEqual(failure_status(RuntimeError("429 Too Many Requests"))[0], "login_wall")
        self.assertEqual(failure_status(RuntimeError("captcha required"))[0], "captcha")

    def test_selects_public_facebook_video_links_only(self):
        page = '<a href="/page/videos/123/">Vid</a><a href="/reel/123/">Duplicate</a><a href="https://example.com/reel/12/">Other host</a>'
        self.assertEqual(facebook_video_links(page, "https://www.facebook.com/page/videos", 12),
                         ["https://www.facebook.com/watch/?v=123"])
