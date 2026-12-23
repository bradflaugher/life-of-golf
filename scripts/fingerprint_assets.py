#!/usr/bin/env python3
"""Give every staged asset a content-addressed URL.

Usage:
    python3 scripts/fingerprint_assets.py <staged_dir>

1. Code, styles, fonts and model weights (``src/``, ``models/``) move together to
   ``assets/app-<hash>/`` and ``vendor/`` moves to ``assets/vendor-<hash>/``. The hash
   is in the path, so a URL can only ever mean one version of a file: it is safe to
   cache forever, and a page can never mix files from two releases. (A ``?v=`` query
   can't promise that, because the static host ignores it and serves whatever it has.)
2. Icons and the social card need stable paths, so web app manifests and the
   ``<link>`` and ``<meta>`` tags in top-level HTML get a ``?v=<hash>`` query instead.

External URLs, and URLs that don't resolve to a staged file, are left untouched.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

HASH_LEN = 8

# Folders published together under one content-addressed directory.
BUNDLES = {"app": ("src", "models"), "vendor": ("vendor",)}

FINGERPRINTED_LINK_RELS = frozenset(
    {
        "icon",
        "shortcut icon",
        "apple-touch-icon",
        "mask-icon",
        "manifest",
        "stylesheet",
    }
)
FINGERPRINTED_META_KEYS = frozenset(
    {
        "og:image",
        "og:image:secure_url",
        "twitter:image",
    }
)

TAG_RE = re.compile(r"<(link|script|meta)\b([^>]*?)(/?)>", re.IGNORECASE | re.DOTALL)
ATTR_RE = re.compile(
    r"""([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')""",
    re.DOTALL,
)


def file_hash(path: Path) -> str:
    """Return the first ``HASH_LEN`` hex chars of ``path``'s SHA-256 digest."""
    return hashlib.sha256(path.read_bytes()).hexdigest()[:HASH_LEN]


def is_already_hashed_bundle(url_path: str) -> bool:
    """Skip content-hashed output under ``/assets/``."""
    return url_path.startswith("/assets/") or url_path.startswith("./assets/")


def resolve_local_file(
    site_root: Path,
    base_dir: Path,
    raw_url: str,
    *,
    allow_absolute_http: bool = False,
) -> Path | None:
    """Resolve a local asset URL to a file inside ``site_root``, or ``None``."""
    parsed = urlsplit(raw_url)
    if parsed.scheme in {"data", "blob", "mailto", "javascript"}:
        return None
    if parsed.scheme in {"http", "https"}:
        if not allow_absolute_http or not parsed.path or parsed.path.endswith("/"):
            return None
        candidate = (site_root / parsed.path.lstrip("/")).resolve()
    elif parsed.scheme:
        return None
    else:
        if not parsed.path or parsed.path.endswith("/") or is_already_hashed_bundle(parsed.path):
            return None
        if parsed.path.startswith("/"):
            candidate = (site_root / parsed.path.lstrip("/")).resolve()
        else:
            candidate = (base_dir / parsed.path).resolve()

    try:
        candidate.relative_to(site_root)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def with_version_query(raw_url: str, version: str) -> str:
    """Return ``raw_url`` with ``v=<version>`` set (replacing any prior ``v``)."""
    parsed = urlsplit(raw_url)
    params = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if k != "v"]
    params.append(("v", version))
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(params), parsed.fragment))


def tree_hash(site_root: Path, folders: tuple[str, ...]) -> str:
    """Hash the paths and contents of every file in ``folders``."""
    digest = hashlib.sha256()
    for folder in folders:
        for path in sorted(p for p in (site_root / folder).rglob("*") if p.is_file()):
            data = path.read_bytes()
            digest.update(f"{path.relative_to(site_root).as_posix()}\0{len(data)}\0".encode())
            digest.update(data)
    return digest.hexdigest()[:HASH_LEN]


def bundle_assets(site_root: Path) -> list[str]:
    """Move each bundle under ``assets/<name>-<hash>/`` and point the HTML at it."""
    published = []
    for name, folders in BUNDLES.items():
        folders = tuple(f for f in folders if (site_root / f).is_dir())
        if not folders:
            continue
        bundle = f"assets/{name}-{tree_hash(site_root, folders)}"
        (site_root / bundle).mkdir(parents=True)
        for folder in folders:
            (site_root / folder).rename(site_root / bundle / folder)
            for html_path in site_root.glob("*.html"):
                html = html_path.read_text(encoding="utf-8")
                moved = re.sub(rf"""(["'])\./{folder}/""", rf"\1./{bundle}/{folder}/", html)
                if moved != html:
                    html_path.write_text(moved, encoding="utf-8")
        published.append(bundle)
    return published


def stamp_manifests(site_root: Path) -> int:
    """Stamp icon and screenshot ``src`` entries in all ``*.webmanifest`` files."""
    count = 0
    for manifest_path in sorted(site_root.glob("*.webmanifest")):
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        modified = False
        for section in ("icons", "screenshots"):
            entries = data.get(section)
            if not isinstance(entries, list):
                continue
            for entry in entries:
                src = entry.get("src") if isinstance(entry, dict) else None
                if not isinstance(src, str):
                    continue
                target = resolve_local_file(site_root, manifest_path.parent, src)
                if target is None:
                    continue
                stamped = with_version_query(src, file_hash(target))
                if stamped != src:
                    entry["src"] = stamped
                    modified = True
                    count += 1
        if modified:
            manifest_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return count


def _parse_attrs(attr_text: str) -> dict[str, str]:
    attrs: dict[str, str] = {}
    for m in ATTR_RE.finditer(attr_text):
        key = m.group(1).lower()
        val = m.group(2) if m.group(2) is not None else (m.group(3) or "")
        attrs[key] = val
    return attrs


def _replace_attr_value(tag_text: str, attr_name: str, new_value: str) -> str:
    pattern = re.compile(
        rf"""(\b{re.escape(attr_name)}\s*=\s*)(["'])([^"']*)\2""",
        re.IGNORECASE,
    )
    return pattern.sub(lambda m: f"{m.group(1)}{m.group(2)}{new_value}{m.group(2)}", tag_text, count=1)


def stamp_html_files(site_root: Path) -> int:
    """Stamp local asset URLs in all top-level ``*.html`` files."""
    count = 0
    for html_path in sorted(site_root.glob("*.html")):
        original = html_path.read_text(encoding="utf-8")

        def _replace_tag(match: re.Match[str], base: Path = html_path.parent) -> str:
            nonlocal count
            tag = match.group(1).lower()
            attrs = _parse_attrs(match.group(2))
            full_tag = match.group(0)

            attr_to_stamp: str | None = None
            allow_http = False

            if tag == "link":
                rel = " ".join(attrs.get("rel", "").lower().split())
                if rel in FINGERPRINTED_LINK_RELS and "href" in attrs:
                    attr_to_stamp = "href"
            elif tag == "script":
                if "src" in attrs:
                    attr_to_stamp = "src"
            elif tag == "meta":
                key = (attrs.get("property") or attrs.get("name") or "").lower()
                if key in FINGERPRINTED_META_KEYS and "content" in attrs:
                    attr_to_stamp = "content"
                    allow_http = True

            if attr_to_stamp is None:
                return full_tag

            raw_url = attrs[attr_to_stamp]
            target = resolve_local_file(site_root, base, raw_url, allow_absolute_http=allow_http)
            if target is None:
                return full_tag

            stamped = with_version_query(raw_url, file_hash(target))
            if stamped == raw_url:
                return full_tag
            count += 1
            return _replace_attr_value(full_tag, attr_to_stamp, stamped)

        updated = TAG_RE.sub(_replace_tag, original)
        if updated != original:
            html_path.write_text(updated, encoding="utf-8")
    return count


def fingerprint_site(site_dir: Path) -> dict:
    """Run all fingerprinting passes on a staged site directory."""
    site_root = site_dir.resolve()
    if not site_root.is_dir():
        raise FileNotFoundError(f"Staged directory not found: {site_root}")
    bundles = bundle_assets(site_root)
    manifest_updates = stamp_manifests(site_root)
    html_updates = stamp_html_files(site_root)
    return {
        "bundles": bundles,
        "manifest_urls_stamped": manifest_updates,
        "html_urls_stamped": html_updates,
    }


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(f"Usage: {argv[0]} <staged_dir>", file=sys.stderr)
        return 2
    summary = fingerprint_site(Path(argv[1]))
    print(
        f"Fingerprinted {argv[1]}: "
        f"{summary['html_urls_stamped']} HTML URLs, "
        f"{summary['manifest_urls_stamped']} manifest URLs, "
        f"bundles: {', '.join(summary['bundles'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
