"""Read a team's public GitHub repository as text, for the AI grader.

The archive of the default branch is downloaded and read in memory. Nothing is
written to disk, installed or run. Only source-like text files are kept, the
most telling ones first, up to a fixed size, so every team gets the same room.
Keys and passwords that look real are replaced before the text goes anywhere,
and files that exist to hold them (.env) are named but never read.
"""

from __future__ import annotations

import io
import re
import tarfile
import zlib
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx

TIMEOUT_SECONDS = 15.0
MAX_DOWNLOAD = 25 * 1024 * 1024
MAX_UNPACKED = 300 * 1024 * 1024  # stops an archive built to blow up when opened
MAX_ENTRIES = 30_000
MAX_FILE_CHARS = 12_000
MAX_REPO_CHARS = 100_000
MAX_LISTED = 250
HOSTS = {"github.com", "codeload.github.com"}

SKIP_DIRS = {
    "node_modules", "dist", "build", "out", ".next", ".git", ".venv", "venv", "env", "__pycache__", "vendor",
    "coverage", ".idea", ".vscode", "target", "bin", "obj", ".cache", ".turbo", "site-packages",
}
SOURCE = {
    ".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".html", ".css", ".scss", ".vue", ".svelte", ".java", ".kt",
    ".go", ".rb", ".php", ".cs", ".swift", ".dart", ".sql", ".sh", ".yml", ".yaml", ".toml", ".json", ".md", ".txt",
}
MANIFESTS = {"package.json", "requirements.txt", "pyproject.toml", "dockerfile", "docker-compose.yml", "procfile", "vercel.json"}
LOCKS = {"package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "composer.lock", "uv.lock"}
# Every pattern here meets whole files, so its time must grow only with their
# length: no open-ended part before a fixed word. A test times them.
SECRET = re.compile(
    r"sk-[A-Za-z0-9_\-]{16,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9]{16,}|xox[abeoprs]-[A-Za-z0-9\-]{10,}|GOCSPX-[A-Za-z0-9_\-]{10,}|AIza[0-9A-Za-z_\-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}"
    r"|eyJ[A-Za-z0-9_\-]{10,400}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)"
    r"|(?<=://)[^\s:/@\"']+:[^\s/@\"']+(?=@)",
    re.S,
)

# password = "...", "apiKey": "...", DB_SECRET: '...'. Only the value is hidden.
NAMED_SECRET = re.compile(
    r"""(?i)((?:pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)["']?\s*[:=]\s*)(["'`])([^"'`\s]{6,})\2"""
)
# OPENAI_KEY = "...": any other name ending in "key", but only for a value that
# looks random, because STORAGE_KEY = "my-app-favorites" is not a secret.
OTHER_KEY = re.compile(r"""((?:_KEY|_key|-key|Key)["']?\s*[:=]\s*)(["'`])([A-Za-z0-9_\-./+=]{20,})\2""")
# The same without quotes, one per line, as in YAML, .properties or a shell script.
CONFIG = (".yml", ".yaml", ".toml", ".sh", ".txt", ".md", "dockerfile", "procfile")
PLAIN_VALUE = re.compile(
    r"""(?im)^([ \t]*(?:-[ \t]+)?(?:export[ \t]+|env[ \t]+|arg[ \t]+)?([\w.\-]{1,100})[ \t]*[:=][ \t]*)([^\s"'`#(\[{|>&*]{8,})[ \t]*$"""
)
SECRET_NAME = re.compile(r"(?i)pass(?:word|wd|phrase)|pwd|secret|token|(?:api|access|private)[_-]?key")
# Files that exist to hold secrets: named to the team, never read. Code such as
# secrets.js is read like any other file, with its values hidden.
SECRET_FILE = re.compile(r"(?i)^(?:\.env(?:rc|\..*)?|env\.local|credentials.*\.json|service[_-]?account.*\.json|secrets?(?:\.(?:json|ya?ml|toml|ini|cfg|conf|txt|env|properties))?)$")
# Stand-ins that people write where a real value goes.
PLACEHOLDER = re.compile(r"(?i)your|example|change.?me|placeholder|xxx|\.\.\.|\*\*\*|<|\$\{|process\.env|os\.environ|insert|dummy|sample")


def hide_secrets(text: str, path: str = "") -> tuple[str, int]:
    """The text without values that look like keys or passwords, and how many
    of them looked real. It goes by pattern: an unusual secret can slip by."""
    real = 0

    def hide(m: re.Match[str], quote: str) -> str:
        nonlocal real
        if PLACEHOLDER.search(m[3]) or m[3] == "[HIDDEN":
            return m[0]
        real += 1
        return f"{m[1]}{quote}[HIDDEN KEY]{quote}"

    def random_looking(value: str) -> bool:
        return sum(c.isdigit() for c in value) >= 3 and any(c.isalpha() for c in value)

    text, known = SECRET.subn("[HIDDEN KEY]", text)
    text = NAMED_SECRET.sub(lambda m: hide(m, m[2]), text)
    text = OTHER_KEY.sub(lambda m: hide(m, m[2]) if random_looking(m[3]) else m[0], text)
    if path.lower().endswith(CONFIG):
        text = PLAIN_VALUE.sub(lambda m: hide(m, "") if SECRET_NAME.search(m[2]) else m[0], text)
    return text, known + real


class RepoUnreadable(Exception):
    """Why the repository could not be read, in words for the instructor."""


@dataclass
class RepoText:
    paths: list[str] = field(default_factory=list)  # every source file found
    files: list[tuple[str, str]] = field(default_factory=list)  # (path, text) sent, in order
    notes: list[str] = field(default_factory=list)

    def as_text(self) -> str:
        listed = self.paths[:MAX_LISTED]
        more = f"\n... and {len(self.paths) - len(listed)} more" if len(self.paths) > len(listed) else ""
        head = [f"Source files: {len(self.paths)}; contents of {len(self.files)} follow.", *self.notes, "\n".join(listed) + more]
        return "\n".join(head) + "".join(f"\n\n--- file: {path}\n{text}" for path, text in self.files)


def _download(url: str, client: httpx.Client) -> bytes:
    current = f"{url}/archive/HEAD.tar.gz"
    for _ in range(4):
        with client.stream("GET", current) as res:
            if res.is_redirect and "location" in res.headers:
                current = str(res.url.join(res.headers["location"]))
                if urlsplit(current).scheme != "https" or urlsplit(current).hostname not in HOSTS:
                    raise RepoUnreadable("GitHub sent the download somewhere unexpected")
                continue
            if res.status_code == 404:
                raise RepoUnreadable("its GitHub repository is private, empty or gone")
            if res.status_code != 200:
                raise RepoUnreadable(f"GitHub answered {res.status_code} for its repository")
            data = bytearray()
            for chunk in res.iter_bytes():
                data += chunk
                if len(data) > MAX_DOWNLOAD:
                    raise RepoUnreadable(f"its repository is over {MAX_DOWNLOAD // 1024 // 1024} MB")
            return bytes(data)
    raise RepoUnreadable("GitHub kept redirecting the download")


def _rank(path: str) -> tuple[int, int, str]:
    name = path.rsplit("/", 1)[-1].lower()
    parts = path.lower().split("/")
    if name.startswith("readme"):
        kind = 0
    elif name in MANIFESTS:
        kind = 1
    elif name.endswith((".md", ".txt", ".json", ".yml", ".yaml", ".toml", ".css", ".scss")):
        kind = 4
    elif any("test" in p or "spec" in p for p in parts):
        kind = 3
    else:
        kind = 2
    return kind, len(parts), path


def read_repo(url: str, transport: httpx.BaseTransport | None = None) -> RepoText:
    """The repository at https://github.com/<owner>/<name> as text."""
    try:
        with httpx.Client(transport=transport, timeout=TIMEOUT_SECONDS, follow_redirects=False) as client:
            data = _download(url, client)
    except httpx.HTTPError:
        raise RepoUnreadable("GitHub could not be reached for its repository")

    out = RepoText()
    found: dict[str, str] = {}
    unpacked = entries = 0
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
            for member in tar:
                entries += 1
                unpacked += max(member.size, 0)
                if entries > MAX_ENTRIES or unpacked > MAX_UNPACKED:
                    out.notes.append("The repository is very large; only the first part of it was read.")
                    break
                path = member.name.split("/", 1)[-1]
                name = path.rsplit("/", 1)[-1].lower()
                if not member.isfile() or SKIP_DIRS & set(path.lower().split("/")[:-1]):
                    continue
                if SECRET_FILE.match(name) and "example" not in name and "sample" not in name:
                    out.notes.append(f"WARNING: {path} is in the public repository (it usually holds passwords or keys). Not read.")
                    continue
                dot = name.rfind(".")
                if name in LOCKS or ".min." in name or (name not in MANIFESTS and (dot < 0 or name[dot:] not in SOURCE)):
                    continue
                out.paths.append(path)
                fh = tar.extractfile(member)
                raw = fh.read(MAX_FILE_CHARS * 4) if fh else b""
                if b"\0" not in raw:
                    found[path] = raw.decode("utf-8", errors="replace")
    except (tarfile.TarError, zlib.error, EOFError, OSError, ValueError) as exc:
        raise RepoUnreadable("the download of its repository could not be opened") from exc
    if not found:
        raise RepoUnreadable("its repository has no source files to read")

    out.paths.sort(key=_rank)
    room = MAX_REPO_CHARS
    for path in sorted(found, key=_rank):
        text, keys = hide_secrets(found[path], path)
        if keys:
            out.notes.append(f"WARNING: {path} seems to contain a password or key. Hidden here, but it is public on GitHub.")
        if len(text) > MAX_FILE_CHARS:
            text = text[:MAX_FILE_CHARS] + "\n[... file cut here]"
        if len(text) > room:
            continue
        room -= len(text)
        out.files.append((path, text))
    return out
