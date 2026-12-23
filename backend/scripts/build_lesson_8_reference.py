"""Build lesson 8's download: the bakery orders reference (SQLite) as a zip.

    python scripts/build_lesson_8_reference.py            # write the file
    python scripts/build_lesson_8_reference.py --check    # exit 1 if it is stale

Source: content/course-42052/materials/lesson-08/bakery-orders-reference/.
Fixed timestamps and order, no compression: the same files always give the
same bytes, and the lesson fixture records their sha256. Local data (data/),
.env and node_modules are never packed.
"""

from __future__ import annotations

import argparse
import io
import sys
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FOLDER = "bakery-orders-reference"
SOURCE = REPO / "content" / "course-42052" / "materials" / "lesson-08" / FOLDER
ZIP = REPO / "frontend" / "public" / "lessons" / "lesson-08" / "v1" / f"{FOLDER}.zip"
NEVER = {".env", "node_modules", "data"}


def build() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as archive:
        for path in sorted(p for p in SOURCE.rglob("*") if p.is_file()):
            name = path.relative_to(SOURCE)
            if NEVER & set(name.parts):
                continue
            info = zipfile.ZipInfo(f"{FOLDER}/{name.as_posix()}", date_time=(2026, 12, 23, 0, 0, 0))
            info.external_attr = 0o644 << 16
            archive.writestr(info, path.read_bytes())
    return buffer.getvalue()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--check", action="store_true", help="report a stale zip; write nothing")
    args = parser.parse_args(argv)
    data = build()
    if ZIP.is_file() and ZIP.read_bytes() == data:
        print("up to date")
        return 0
    if args.check:
        print(f"stale: {ZIP}", file=sys.stderr)
        return 1
    ZIP.parent.mkdir(parents=True, exist_ok=True)
    ZIP.write_bytes(data)
    print(f"wrote {ZIP}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
