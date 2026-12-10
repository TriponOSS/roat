#!/usr/bin/env python3
"""Re-render the README images (hero.png, architecture.png).

The templates are static HTML using the real Manrope woff2 files from
frontend/node_modules/@fontsource/manrope and the app logo. They are
screenshotted with headless Chromium at 2x on the app's #111111 dark
background. Requires: chromium in PATH and `npm --prefix frontend install`
(fonts). The __REPO_ROOT__ token in the templates is replaced with this
repo's absolute path so file:// URLs resolve anywhere.

Usage: python3 assets/readme/src/render.py
"""
import pathlib
import subprocess
import sys
import tempfile

SRC = pathlib.Path(__file__).resolve().parent
REPO = SRC.parents[2]
OUT = SRC.parent

JOBS = [
    ("hero.html", "hero.png", (1600, 810)),
    ("arch.html", "architecture.png", (1600, 840)),
]


def main() -> int:
    for template, out_name, (w, h) in JOBS:
        html = (SRC / template).read_text().replace("__REPO_ROOT__", str(REPO))
        with tempfile.TemporaryDirectory() as td:
            page = pathlib.Path(td) / template
            page.write_text(html)
            out = OUT / out_name
            cmd = [
                "chromium", "--headless", "--disable-gpu", "--no-sandbox",
                "--hide-scrollbars", "--force-device-scale-factor=2",
                "--virtual-time-budget=4000", f"--window-size={w},{h}",
                f"--screenshot={out}", page.as_uri(),
            ]
            print("+", " ".join(cmd))
            subprocess.run(cmd, check=True)
            print("wrote", out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
