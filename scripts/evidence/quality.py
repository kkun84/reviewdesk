import html
import os
import re
import subprocess
import sys
from pathlib import Path


def coverage(path, diff):
    changed = {}
    file = None
    for line in diff.splitlines():
        if line.startswith("+++ b/"):
            file = line[6:]
            changed[file] = set()
        elif file and (m := re.match(r"@@ -\S+ \+(\d+)(?:,(\d+))? @@", line)):
            start = int(m[1])
            changed[file].update(range(start, start + int(m[2] or "1")))
    rows = []
    for record in path.read_text().split("end_of_record"):
        values = {}
        for line in record.splitlines():
            key, _, value = line.partition(":")
            values.setdefault(key, []).append(value)
        if "SF" not in values:
            continue
        file = values["SF"][0]
        lines = {
            int(v.split(",")[0]): int(v.split(",")[1]) for v in values.get("DA", [])
        }
        delta = changed.pop(file, set()).intersection(lines)
        missing = [str(i) for i in sorted(delta) if not lines[i]]
        branches = [
            v.split(",")[0]
            for v in values.get("BRDA", [])
            if v.split(",")[-1] in ("0", "-") and int(v.split(",")[0]) in delta
        ]
        stats = " / ".join(
            f"{values.get(k + 'H', ['0'])[0]} of {values.get(k + 'F', ['0'])[0]}"
            for k in ["L", "FN", "BR"]
        )
        rows.append(
            (
                not delta,
                f"| {file} | {stats} | {len(delta) - len(missing)} of {len(delta)} | {', '.join(missing)} | {', '.join(branches)} |",
            )
        )
    return "\n".join(
        [
            "| File | Lines / Functions / Branches | Changed | Missing | Branch gaps |",
            "|---|---|---|---|---|",
            *(row for _, row in sorted(rows)),
            *(
                f"| {name} | Outside coverage | | | |"
                for name in sorted(changed)
                if name.startswith("src/")
            ),
        ]
    )


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "06-coverage":
        diff = subprocess.check_output(
            ["git", "diff", "-U0", os.environ["BASE"], "HEAD", "--", "src"], text=True
        )
        report = coverage(Path("coverage/lcov.info"), diff)
    else:
        report = Path(sys.argv[2]).read_text()
    output = Path(os.environ["RUNNER_TEMP"]) / (mode + ".html")
    output.write_text(
        '<!doctype html><meta charset="utf-8"><style>body{font:16px system-ui;margin:3%;color:#173450}pre{background:#f1f5f9;padding:20px;line-height:1.8;white-space:pre-wrap}</style><h1>'
        + html.escape(mode)
        + "</h1>"
        + html.escape(os.environ["GITHUB_SHA"])
        + "<pre>"
        + html.escape(report)
        + "</pre>"
    )
