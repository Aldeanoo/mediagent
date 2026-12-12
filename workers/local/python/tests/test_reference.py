import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from mos_worker.reference import AUDIO_RATE, analyze, beat_track, motion_class


class ReferenceTest(unittest.TestCase):
    def test_pulse_train_and_silence(self):
        time = np.arange(8 * AUDIO_RATE) / AUDIO_RATE
        samples = np.sin(time * 440 * 2 * np.pi) * ((time % .5) < .029)
        bpm, beats = beat_track(samples)
        self.assertAlmostEqual(bpm, 120, delta=3)
        self.assertGreater(len(beats), 12)
        self.assertEqual(beat_track(np.zeros_like(samples)), (None, []))

    def test_motion_buckets(self):
        self.assertEqual(motion_class(np.zeros(25), np.zeros(26)), "static")
        self.assertEqual(motion_class(np.full(25, .16), np.zeros(26)), "fast_action")
        self.assertEqual(motion_class(np.full(25, .03), np.zeros(26)), "pan_tilt")

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg requerido")
    def test_audio_tempo_on_lavfi_video(self):
        with TemporaryDirectory() as output:
            directory = Path(output)
            video = directory / "pulse.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=160x96:r=25:d=5",
                            "-f", "lavfi", "-i",
                            r"aevalsrc=0.3*sin(2*PI*440*t)*lt(mod(t+0.001\,0.5)\,0.03):s=48000:d=5",
                            "-c:v", "libx264", "-c:a", "aac", str(video)], check=True)
            metrics = analyze("ffmpeg", str(video), directory, 5, False, True, False)["metrics"]
            self.assertAlmostEqual(metrics["audio"]["bpm"], 120, delta=3)
            self.assertGreater(len(metrics["audio"]["beatTimesSec"]), 8)
            self.assertLess(metrics["audio"]["loudnessLufs"], -10)
            self.assertNotEqual(metrics["shots"][0]["motion"], "static")

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg requerido")
    def test_resolution_change_preserves_frames_and_timestamps(self):
        with TemporaryDirectory() as output:
            directory = Path(output)
            for name, size, color in [("warm", "160x96", "orange"), ("cool", "96x160", "navy")]:
                subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color={color}:s={size}:r=25:d=1",
                                "-c:v", "libx264", str(directory / f"{name}.mp4")], check=True)
            (directory / "files.txt").write_text("file warm.mp4\nfile cool.mp4\n", encoding="ascii")
            video = directory / "mixed.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "concat", "-safe", "1", "-i",
                            str(directory / "files.txt"), "-c", "copy", str(video)], check=True)
            result = analyze("ffmpeg", str(video), directory, 2, False, False, True)
            self.assertEqual(len(result["metrics"]["shots"]), 2)
            self.assertAlmostEqual(result["metrics"]["shots"][1]["startSec"], 1, delta=1/25)
            self.assertTrue(all((directory / f["path"]).is_file() for f in result["keyframes"]))

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg requerido")
    def test_known_cuts_warmth_and_frames(self):
        with TemporaryDirectory() as output:
            directory = Path(output)
            video = directory / "fixture.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=#ff4c11:s=160x96:r=25:d=1",
                            "-f", "lavfi", "-i", "color=#9bff32:s=160x96:r=25:d=1",
                            "-f", "lavfi", "-i", "color=#902511:s=160x96:r=25:d=1",
                            "-filter_complex", "[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]", "-map", "[v]",
                            "-c:v", "libx264", str(video)], check=True)
            result = analyze("ffmpeg", str(video), directory, 3, False, False, True)
            metrics = result["metrics"]
            self.assertEqual(metrics["shotStats"]["count"], 3)
            for index, shot in enumerate(metrics["shots"]):
                self.assertAlmostEqual(shot["startSec"], index, delta=1/25)
                self.assertEqual(shot["motion"], "static")
            self.assertGreater(metrics["color"]["warmth"], .25)
            self.assertEqual(len(metrics["color"]["palette"]), 3)
            self.assertTrue(all((directory / f["path"]).is_file() for f in result["keyframes"]))


if __name__ == "__main__":
    unittest.main()
