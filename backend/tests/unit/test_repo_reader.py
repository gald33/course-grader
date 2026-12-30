from __future__ import annotations

import io
import tarfile

import httpx
import pytest

from app.services import repo_reader
from app.services.repo_reader import RepoUnreadable, read_repo

URL = "https://github.com/a-team/app"
KEY = "sk-" + "a1B2c3D4e5F6g7H8i9J0"


def _archive(files: dict[str, bytes | str]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for path, data in files.items():
            data = data.encode() if isinstance(data, str) else data
            info = tarfile.TarInfo(f"app-main/{path}")
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


def _github(files: dict[str, bytes | str]) -> httpx.MockTransport:
    data = _archive(files)

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.host == "github.com":
            assert request.url.path == "/a-team/app/archive/HEAD.tar.gz"
            return httpx.Response(302, headers={"location": "https://codeload.github.com/a-team/app/tar.gz/HEAD"})
        return httpx.Response(200, content=data)

    return httpx.MockTransport(answer)


def test_reads_the_telling_source_files_first_and_skips_the_rest():
    repo = read_repo(URL, _github({
        "src/deep/util.ts": "export const x = 1", "tests/app.test.ts": "test()", "server.py": "print('hi')", "README.md": "# App",
        "package.json": "{}", "node_modules/lib/index.js": "SHOULD NOT APPEAR", "package-lock.json": "SHOULD NOT APPEAR",
        "logo.png": b"\x89PNG\0\0", "app.min.js": "SHOULD NOT APPEAR", "data.txt": b"\0\1binary",
    }))
    assert [p for p, _ in repo.files] == ["README.md", "package.json", "server.py", "src/deep/util.ts", "tests/app.test.ts"]
    assert "SHOULD NOT APPEAR" not in repo.as_text() and "logo.png" not in repo.as_text()


def test_keys_never_leave_and_are_pointed_out():
    repo = read_repo(URL, _github({
        ".env": f"OPENAI_API_KEY={KEY}", ".env.example": "", "config.js": f"const key = '{KEY}'", "db.py": "url = 'postgres://admin:hunter2@db.example/x'",
        "ok.py": "task-manager = 'sk-short'",
    }))
    text = repo.as_text()
    assert KEY not in text and "hunter2" not in text and "[HIDDEN KEY]" in text
    assert "WARNING: .env is in the public repository" in text and "WARNING: config.js" in text and "WARNING: db.py" in text
    assert "sk-short" in text and "WARNING: ok.py" not in text


def test_every_repository_gets_the_same_room(monkeypatch):
    monkeypatch.setattr(repo_reader, "MAX_FILE_CHARS", 100)
    monkeypatch.setattr(repo_reader, "MAX_REPO_CHARS", 250)
    repo = read_repo(URL, _github({"a.py": "a" * 500, "b.py": "b" * 90, "c.py": "c" * 90, "d.py": "d" * 5}))
    assert [p for p, _ in repo.files] == ["a.py", "b.py", "d.py"] and "[... file cut here]" in repo.files[0][1]
    assert len(repo.paths) == 4 and "Source files: 4; contents of 3 follow." in repo.as_text()


def test_says_why_a_repository_cannot_be_read(monkeypatch):
    def fails(transport, said):
        with pytest.raises(RepoUnreadable, match=said):
            read_repo(URL, transport)

    fails(httpx.MockTransport(lambda r: httpx.Response(404)), "private")
    fails(httpx.MockTransport(lambda r: httpx.Response(200, content=b"not an archive")), "could not be opened")
    fails(httpx.MockTransport(lambda r: httpx.Response(302, headers={"location": "http://169.254.169.254/latest"})), "unexpected")
    fails(_github({"logo.png": b"\x89PNG"}), "no source files")
    monkeypatch.setattr(repo_reader, "MAX_DOWNLOAD", 10)
    fails(_github({"a.py": "x"}), "over 0 MB")


def test_an_archive_built_to_blow_up_stops_early(monkeypatch):
    monkeypatch.setattr(repo_reader, "MAX_UNPACKED", 1_000)
    repo = read_repo(URL, _github({"a.py": "print(1)", "zeros.txt": "0" * 50_000, "later.py": "print(2)"}))
    assert [p for p, _ in repo.files] == ["a.py"] and "very large" in repo.as_text()
