import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from report import render

if __name__ == "__main__":
    base = sys.argv[1] if len(sys.argv) > 1 else "origin/main"
    sha = subprocess.check_output(
        ["git", "rev-parse", "--verify", base + "^{commit}"], text=True
    ).strip()
    folder = Path("out/evidence")
    if folder.exists():
        Path("out").mkdir(exist_ok=True)
        folder.rename(Path(tempfile.mkdtemp(prefix="prior-", dir="out")) / folder.name)
    os.environ["TZ"] = "Asia/Tokyo"
    subprocess.run(
        [
            "xvfb-run",
            "-a",
            "-s",
            "-screen 0 1480x1040x24",
            "python3",
            "scripts/evidence/collect.py",
            sha,
        ],
        check=True,
    )
    render()
    subprocess.run(
        [
            "node",
            "scripts/capture.ts",
            folder / "after",
            shutil.which("chromium"),
            "preview",
        ],
        check=True,
        timeout=60,
    )
