"""Compare two builds in isolated work directories on Linux."""

import json
import os
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path

ROOT = Path.cwd()
OUT = ROOT / "out/evidence"
CLI = "skills/swarm-review/scripts/swarm-review.mjs"


def run(*args, cwd=ROOT):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def sample(root, dest):
    with tempfile.TemporaryDirectory() as wd:
        rootdir = Path(wd)
        (rootdir / "review-criteria").mkdir()
        (rootdir / "review-criteria/naming.md").write_text(
            "---\nshortDescription: 命名\nfullDescription: 変数の役割を確認する。\n---\n命名\n"
        )
        (rootdir / "src").mkdir()
        (rootdir / "src/main.c").write_text("int total = 1;\n")
        log = {}

        def invoke(command, *args):
            p = subprocess.run(
                ["node", root / CLI, command, *args],
                cwd=wd,
                capture_output=True,
                text=True,
            )
            log[command] = [p.returncode, p.stdout, p.stderr]
            if p.returncode:
                raise ValueError(log[command])
            return json.loads(p.stdout)

        data = invoke("begin", "--criteria", "review-criteria", "src")
        folder = data["workDirectory"]
        Path(data["criteria"][0]["findings"]).write_text(
            json.dumps(dict(file="src/main.c", startLine=1, message="Check total"))
            + "\n"
        )
        invoke("check", folder)
        result = rootdir / Path(invoke("finish", folder)["resultFile"])
        sarif = result.read_text()
        log["SARIF"] = json.loads(sarif)
        finding = invoke("findings", result)["findings"][0]
        invoke(
            "reply",
            "--finding",
            finding["guid"],
            "--author",
            "Tester",
            "--state",
            "completed",
            "--message",
            "Checked",
            result,
        )
        invoke("table", "--output", "test.csv", result)
        log["CSV"] = (rootdir / "test.csv").read_text()
        times = {}
        for key, value in {
            "workspace": wd,
            "work": folder,
            "result": str(result),
            "name": result.name,
        }.items():
            times[value] = key

        def normalize(text):
            for needle in sorted(times, key=len, reverse=True):
                text = text.replace(needle, times[needle])
            return re.sub(
                r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::[\d.]+Z)?|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}",
                lambda m: times.setdefault(m[0], f"ID{len(times)}"),
                text,
            )

        (dest / "format.json").write_text(
            normalize(json.dumps(log, indent=2, ensure_ascii=False, sort_keys=True))
        )
        return re.sub(
            r"\d{4}-\d\d-\d\dT[\d:.]+Z", "2026-12-11T08:13:00.000Z", sarif
        ).replace(wd, "/sample")


def build_info(root):
    limits = json.loads((root / "budgets.json").read_text())["size"]
    sizes = {
        p: {"bytes": (root / p).stat().st_size, "limit": n} for p, n in limits.items()
    }
    sizes[CLI] = (root / CLI).stat().st_size
    for package in root.glob("*.vsix"):
        with zipfile.ZipFile(package) as f:
            sizes["VSIX"] = package.stat().st_size
            sizes["files"] = {x.filename: x.file_size for x in f.infolist()}
    manifest = json.loads((root / "package.json").read_text())
    sizes.update({key: manifest[key] for key in ["dependencies", "devDependencies"]})
    return sizes


def capture(root, dest, mode):
    script = root / "scripts/capture.ts"
    if root != ROOT:
        shutil.copyfile(ROOT / "scripts/capture.ts", script)
    screen = os.environ["DISPLAY"]
    proc = subprocess.Popen(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "x11grab",
            "-framerate",
            "30",
            "-i",
            screen,
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "ultrafast",
            "-c:v",
            "libx264",
            str(dest / (mode + ".mp4")),
        ],
        stdin=subprocess.PIPE,
    )
    try:
        subprocess.run(
            ["node", script, dest, shutil.which("chromium"), mode],
            cwd=root,
            check=True,
            env={**os.environ, "VSCODE_CLI": "1", "SHELL": "/bin/sh"},
            timeout=140,
        )
    finally:
        proc.communicate(b"q", timeout=30)
        if proc.returncode:
            raise RuntimeError("recording failed")


def collect():
    base = sys.argv[1]
    OUT.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as tmp:
        old = Path(tmp) / "base"
        run("git", "clone", "--quiet", "--no-hardlinks", "--no-checkout", ROOT, old)
        run("git", "checkout", "--quiet", "--detach", base, cwd=old)
        pair = [(old, OUT / "before"), (ROOT, OUT / "after")]
        fixed = None
        for root, d in pair:
            d.mkdir(exist_ok=False)
            if root == old:
                subprocess.run(
                    ["pnpm", "install", "--frozen-lockfile"], cwd=root, check=True
                )
            for step in ["build", "package"]:
                subprocess.run(["pnpm", step], cwd=root, check=True)
            (d / "build.json").write_text(
                json.dumps(build_info(root), indent=2, sort_keys=True)
            )
            example = sample(root, d)
            fixed = fixed or example
            (d / "sample.sarif").write_text(fixed)
            for mode in ["web", "extension"]:
                capture(root, d, mode)
        results = {"before": [], "after": []}
        for i in range(6):
            for root, d in pair[:: 1 if i % 2 == 0 else -1]:
                start = time.perf_counter()
                run("node", root / CLI, "findings", "sample.sarif", cwd=d)
                if i:
                    results[d.name].append(
                        round(1000 * (time.perf_counter() - start), 1)
                    )
        for name, values in results.items():
            (OUT / name / "performance.json").write_text(
                json.dumps(
                    {"CLI findings (ms)": values, "median": statistics.median(values)},
                    indent=2,
                )
            )


if __name__ == "__main__":
    collect()
