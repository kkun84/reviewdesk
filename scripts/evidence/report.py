import base64
import difflib
import io
import os
import re
import subprocess
from html import escape
from pathlib import Path

from PIL import Image, ImageChops

out = Path("out/evidence")
reports = out / "reports"
a, b = out / "before", out / "after"
style = """body{margin:32px auto;max-width:1440px;padding:0 3%;font:15px/1.65 system-ui;color:#202932;background:#f5f7fa}h1{margin:0;font-size:26px}header{padding:24px;background:#142c43;color:white;border-radius:12px}small{color:#70dfcd;letter-spacing:.12em}details{background:white;border:1px solid #d8dfe6;border-radius:9px;margin:12px 0;padding:14px}summary{cursor:pointer;font-weight:600}img{display:block;width:100%}section{display:grid;grid-template-columns:1fr 1fr;gap:8px}details:has(>label input:checked)>section{display:block}table{width:100%;background:white}td,th{padding:6px;text-align:left;vertical-align:top;border-bottom:1px solid #eee;overflow-wrap:anywhere;white-space:pre-wrap}td{font:13px/1.6 monospace}pre{overflow:auto}tr.change td:first-child{background:#ffe8e6}tr.change td:last-child{background:#dcf7e9}button{padding:8px}"""


def save(name, title, body):
    reports.mkdir(exist_ok=True, parents=True)
    version = escape(os.getenv("REVISION", "local"))
    (reports / (name + ".html")).write_text(
        f'<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{title}</title><style>{style}</style><header><small>SWARM REVIEW　 /　 {version}</small><h1>{title}</h1>左が変更前、右が変更後です。</header>{body}</html>'
    )


def img(im):
    buf = io.BytesIO()
    im.save(buf, "WEBP", lossless=True)
    return (
        '<img loading="lazy" src="data:image/webp;base64,'
        + base64.b64encode(buf.getvalue()).decode()
        + '">'
    )


def visual():
    rows = []
    for key in sorted({p.name for d in (a, b) for p in d.glob("*.png")}):
        left, right = [
            Image.open(d / key).convert("RGB") if (d / key).exists() else None
            for d in (a, b)
        ]
        delta = ""
        label = "片側のみ記録"
        if left and right:
            if left.size == right.size:
                diff = ImageChops.difference(left, right)
                label = "変更なし"
                if diff.getbbox():
                    label = "変更あり"
                    mask = ImageChops.lighter(
                        ImageChops.lighter(diff.getchannel(0), diff.getchannel(1)),
                        diff.getchannel(2),
                    ).point(lambda x: 255 if x else 0)
                    diff = right.convert("L").convert("RGB")
                    diff.paste("#f72565", mask=mask)
                    delta = (
                        "<details><summary>差分を強調</summary>"
                        + img(diff)
                        + "</details>"
                    )
            else:
                label = "寸法変更"
        pair = "".join(
            "<div>" + (img(im) if im else "記録なし") + "</div>" for im in (left, right)
        )
        rows.append(
            (
                label == "変更なし",
                f"<details><summary>{escape(key[:-4])}　{label}</summary><label><input type=checkbox>縦に並べて拡大</label><section>{pair}</section>{delta}</details>",
            )
        )
    save("01-visual-diff", "画面の比較", "".join(x for _, x in sorted(rows)))


def compare(filename):
    x, y = [(d / (filename + ".json")).read_text().splitlines() for d in (a, b)]
    lines = []
    for kind, i, j, k, l in difflib.SequenceMatcher(
        None, x, y, autojunk=False
    ).get_opcodes():
        before, after = "\n".join(x[i:j]), "\n".join(y[k:l])
        row = "<td>" + escape(before) + "</td><td>" + escape(after) + "</td>"
        if kind != "equal":
            lines.append('<tr class="change">' + row + "</tr>")
    return (
        f"<h2>{filename}　差分 {len(lines)}件</h2><table>"
        + "".join(lines)
        + "</table><details><summary>全記録</summary><table><tr><td>"
        + escape("\n".join(x))
        + "</td><td>"
        + escape("\n".join(y))
        + "</td></tr></table></details>"
    )


def preview():
    sample = base64.b64encode((b / "sample.sarif").read_bytes()).decode()
    html = Path("dist/swarm-review-viewer.html").read_text()
    # GitHub rewrites JS Unicode control escapes such as \u0000 to caret notation.
    html = re.sub(
        r"(?<!\\)\\u00([01][0-9a-fA-F]|[89][0-9a-fA-F])", lambda m: r"\x" + m[1], html
    )
    policy = '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos;; style-src &apos;unsafe-inline&apos;; img-src data:; form-action &apos;none&apos;; base-uri &apos;none&apos;">'
    html = html.replace("<head>", "<head>" + policy, 1)
    script = """<script>addEventListener("load",()=>{const box=document.querySelector("textarea");box.value=new TextDecoder().decode(Uint8Array.from(atob("SAMPLE"),v=>v.charCodeAt(0)));box.dispatchEvent(new Event("input",{bubbles:true}));requestAnimationFrame(()=>requestAnimationFrame(()=>document.querySelector("form").dispatchEvent(new SubmitEvent("submit",{bubbles:true,cancelable:true}))))})</script>"""
    (reports / "03-viewer-preview.html").write_text(
        html.replace("</body>", script.replace("SAMPLE", sample) + "</body>")
    )


def render():
    visual()
    preview()
    for name, title, files in [
        ("02-behavior-diff", "フォーカスと操作後の状態", ["web", "extension"]),
        ("04-cli-format-diff", "CLIと保存形式", ["format"]),
        ("05-build-report", "配布物と依存関係", ["build"]),
        ("08-performance", "処理時間", ["performance"]),
    ]:
        save(name, title, "".join(compare(f) for f in files))
    for mode in ["web", "extension"]:
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-i",
                a / (mode + ".mp4"),
                "-i",
                b / (mode + ".mp4"),
                "-filter_complex",
                "[0]scale=960:-2[left];[1]scale=960:-2[right];[left][right]hstack",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-crf",
                "24",
                "-movflags",
                "+faststart",
                reports / (mode + ".mp4"),
            ],
            check=True,
        )


if __name__ == "__main__":
    render()
