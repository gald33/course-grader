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


def test_named_passwords_are_hidden_and_stand_ins_are_not():
    repo = read_repo(URL, _github({
        "a.py": "DB_PASSWORD = 'Sunny-day-42'\npassword: str = ''\nlabel = 'Password: '",
        "b.json": '{"apiKey": "abc123def456", "name": "token"}',
        "c.js": "const token = process.env.TOKEN; const secret = 'your-secret-here'; const apiKey = `${KEY}`",
    }))
    text = repo.as_text()
    assert "Sunny-day-42" not in text and "abc123def456" not in text
    assert "DB_PASSWORD = '[HIDDEN KEY]'" in text and '"apiKey": "[HIDDEN KEY]"' in text
    assert "your-secret-here" in text and "process.env.TOKEN" in text and "label = 'Password: '" in text
    assert "WARNING: a.py" in text and "WARNING: b.json" in text and "WARNING: c.js" not in text


@pytest.mark.parametrize("damage", ["cut", "flip"])
def test_a_damaged_download_is_unreadable_not_a_crash(damage):
    import random

    noise = random.Random(1).randbytes(60_000)
    data = bytearray(_archive({"a.py": "print(1)", "noise.txt": noise, "b.py": "print(2)"}))
    if damage == "cut":
        data = data[: len(data) // 2]
    else:
        data[len(data) // 2 : len(data) // 2 + 64] = b"\xff" * 64
    try:
        read_repo(URL, httpx.MockTransport(lambda r: httpx.Response(200, content=bytes(data))))
    except RepoUnreadable as exc:
        assert "could not be opened" in str(exc)


def test_a_broken_stream_is_reported(monkeypatch):
    import zlib

    def broken(*args, **kwargs):
        raise zlib.error("Error -3 while decompressing data")

    transport = _github({"a.py": "x"})
    monkeypatch.setattr(repo_reader.tarfile, "open", broken)
    with pytest.raises(RepoUnreadable, match="could not be opened"):
        read_repo(URL, transport)


def test_more_key_formats_and_the_files_that_hold_them():
    values = {
        "a.js": "sk_" + "live_" + "4eC39HqLyjWDarjtT1", "b.py": "xox" + "b-1234567890-abcdefghij", "c.ts": "GOC" + "SPX-abcdef123456_-x",
        "d.yml": "Winter-is-coming-9", "e.sh": "Summer-is-over-77", "f.py": "Autumn-leaves-31",
    }
    repo = read_repo(URL, _github({
        "a.js": f"pay('{values['a.js']}')", "b.py": f"slack = '{values['b.py']}'", "c.ts": f"g('{values['c.ts']}')",
        "d.yml": f"db:\n  password: {values['d.yml']}\n  passwordFile: /run/x\n  token: ${{TOKEN}}", "e.sh": f"export API_KEY={values['e.sh']}", "f.py": f"password=\"{values['f.py']}\"",
        "conf/credentials-prod.json": "NEVER READ", "secrets.yaml": "NEVER READ", ".envrc": "NEVER READ", "env.local": "NEVER READ", ".env.example": "", "types.ts": "type A = { password: string; token: AccessToken }",
    }))
    text = repo.as_text()
    assert not [v for v in values.values() if v in text] and "NEVER READ" not in text
    for path in ("conf/credentials-prod.json", "secrets.yaml", ".envrc", "env.local"):
        assert f"WARNING: {path} is in the public repository" in text
    assert "type A = { password: string; token: AccessToken }" in text and "token: ${TOKEN}" in text


def test_other_keys_are_hidden_only_when_they_look_random_and_secret_code_is_read():
    value = "a81bc81b-dead-4e5d-abff-90865d1e13b1"
    repo = read_repo(URL, _github({
        "a.js": f"const OPENAI_KEY = '{value}'; const weatherKey = \"{value}\"; const STORAGE_KEY = 'my-joke-app-favorites-v1'; el.key = 'Enter'",
        "secrets.js": "export const wifi = 1; const password = 'Rainy-day-77'", "src/secret.py": "import secrets\nprint(secrets.token_hex(8))", "secrets.toml": "NEVER READ",
    }))
    text = repo.as_text()
    assert value not in text and "Rainy-day-77" not in text and "NEVER READ" not in text
    assert "STORAGE_KEY = 'my-joke-app-favorites-v1'" in text and "el.key = 'Enter'" in text
    assert "export const wifi = 1" in text and "secrets.token_hex(8)" in text


@pytest.mark.parametrize(
    "piece",
    ["a", "Key", "eyJ", "token", "token_", "password-", "_KEY='1a", "sk-", "://a:", "-----BEGIN A ", " ", "\t", "=", "==;", "= ", "team ", "team key ", "end of text for "],
)
def test_no_file_can_make_reading_slow(piece):
    # Patterns that try again from every position took minutes on files like
    # these, and the time is shared by every team in the round.
    import time

    from app.services.llm_peer_review import _quoted

    text = "x " + piece * (48_000 // len(piece))
    start = time.perf_counter()
    repo_reader.hide_secrets(text, "a.yml")
    _quoted(text)
    assert time.perf_counter() - start < 2
