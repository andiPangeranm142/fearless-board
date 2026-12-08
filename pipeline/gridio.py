"""Streaming I/O for the FEARLESS BOARD aggregation pipeline.

Reads GRID `.zst` JSONL files by streaming decompression only: a file is
never decompressed to disk or held whole in memory. Input-integrity checks
mirror the proven SIGHTLINE pattern (frame-boundary, truncated final
record, malformed JSON, NaN/Infinity rejection) without importing any
SIGHTLINE code, so this repo stays self-contained.

Data layout (outside the repo; GRID raw data is hackathon-only licensed):

    <data>/lol/events_<series_id>_grid.jsonl.zst
    <data>/lol/series.csv
    <data>/meta/*.csv
"""

from __future__ import annotations

import csv
import json
import math
import os
from typing import Any, Iterator

import zstandard


class InputIntegrityError(ValueError):
    """Raised when a raw input file is truncated, corrupt, or malformed.

    Carries the file path and the problem so the pipeline fails
    explicitly (non-zero exit) instead of silently producing partial
    aggregates.
    """


def _reject_non_json_constant(value: str) -> Any:
    """``json.loads`` parse_constant: NaN / Infinity are not valid data."""
    raise InputIntegrityError(
        f"non-finite JSON number {value!r} (NaN/Infinity are rejected)")


def stream_jsonl_zst(path: str) -> Iterator[dict[str, Any]]:
    """Yield JSON objects from a `.jsonl.zst` file via streaming decompression.

    Integrity checks (any failure raises ``InputIntegrityError`` naming
    the file and the problem):

    * **Truncated zstd frame**: the stream must end exactly at a frame
      boundary (``decompressobj.eof``).
    * **Truncated final record**: a final line that does not parse as a
      complete JSON object means the file was cut short. A final record
      WITHOUT a trailing newline is accepted when it parses (GRID omits
      the trailing newline on the last record of some series).
    * **Malformed JSON**: parse errors name the file and line number.
    * **NaN / Infinity**: rejected via ``parse_constant``.
    * **Non-object records**: every line must decode to a JSON object.
    * **Non-finite numbers**: overflowed values such as ``1e9999``
      (parsed as ``inf``) are rejected at any depth.
    * **Invalid UTF-8**: undecodable bytes are reported as an integrity
      error naming the file and line, not a raw decode error.

    Streaming contract: records are yielded as they are read, before the
    integrity of the final frame is known. A truncated frame is only
    detected when the stream is exhausted, so callers must consume the
    iterator to the end before trusting any of the records it yielded.
    """
    dctx = zstandard.ZstdDecompressor()
    dobj = dctx.decompressobj()
    buf = b""
    line_no = 0
    frames_seen = 0
    saw_any_byte = False
    ended_at_boundary = False
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(1 << 15)  # 32 KiB compressed chunks keep the
            # decompressed buffer to a few MiB at GRID ratios.
            if not chunk:
                break
            saw_any_byte = True
            data = chunk
            # A fresh chunk resets the boundary flag: bytes after the last
            # completed frame in this chunk are not yet a complete frame.
            ended_at_boundary = False
            while True:
                try:
                    out = dobj.decompress(data)
                except zstandard.ZstdError as exc:
                    raise InputIntegrityError(
                        f"{path}: corrupt zstd frame near line "
                        f"{line_no + 1}: {exc}") from exc
                buf += out
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    line_no += 1
                    if line.strip():
                        yield _parse_line(path, line, line_no)
                if dobj.eof:
                    frames_seen += 1
                    data = dobj.unused_data
                    # A frame that ends exactly at a read boundary leaves
                    # the finished decompressor in place; feeding the next
                    # chunk to it raises "cannot use a decompressobj
                    # multiple times". Always switch to a fresh
                    # decompressor and remember the boundary so the final
                    # check below does not report a false truncation.
                    dobj = dctx.decompressobj()
                    if not data:
                        ended_at_boundary = True
                        break
                    continue
                break
    if not saw_any_byte or frames_seen == 0 or (
            not dobj.eof and not ended_at_boundary):
        raise InputIntegrityError(
            f"{path}: truncated zstd frame (stream ends mid-frame after "
            f"{line_no} complete lines; {frames_seen} frame(s) completed)")
    if buf.strip():
        line_no += 1
        try:
            yield _parse_line(path, buf, line_no)
        except InputIntegrityError as exc:
            raise InputIntegrityError(
                f"{path}: truncated final record (line {line_no} is not "
                f"complete JSON)") from exc


def _parse_line(path: str, line: bytes, line_no: int) -> dict[str, Any]:
    """Parse one JSONL line; failures name the file and line number."""
    try:
        obj = json.loads(line, parse_constant=_reject_non_json_constant)
    except InputIntegrityError as exc:
        raise InputIntegrityError(f"{path} line {line_no}: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise InputIntegrityError(
            f"{path} line {line_no}: malformed JSON: {exc}") from exc
    except UnicodeDecodeError as exc:
        raise InputIntegrityError(
            f"{path} line {line_no}: invalid UTF-8: {exc}") from exc
    if not isinstance(obj, dict):
        raise InputIntegrityError(
            f"{path} line {line_no}: expected a JSON object, got "
            f"{type(obj).__name__}")
    _reject_non_finite(path, line_no, obj)
    return obj


def _reject_non_finite(path: str, line_no: int, value: Any) -> None:
    """Reject overflowed floats (``1e9999`` parses as ``inf``) at any depth."""
    if isinstance(value, float):
        if not math.isfinite(value):
            raise InputIntegrityError(
                f"{path} line {line_no}: non-finite number {value!r}")
    elif isinstance(value, dict):
        for item in value.values():
            _reject_non_finite(path, line_no, item)
    elif isinstance(value, list):
        for item in value:
            _reject_non_finite(path, line_no, item)


def coords_finite(x: Any, y: Any) -> bool:
    """True when both coordinates are finite numbers (not null/NaN)."""
    return (isinstance(x, (int, float)) and isinstance(y, (int, float))
            and math.isfinite(x) and math.isfinite(y))


# ---------------------------------------------------------------------------
# Meta CSVs
# ---------------------------------------------------------------------------


def load_csv_rows(path: str) -> list[dict[str, str]]:
    """Load a CSV file as a list of dict rows (UTF-8)."""
    with open(path, newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def data_dir() -> str:
    """Raw-data root: $FB_DATA_DIR, else ../data/raw relative to the repo."""
    env = os.environ.get("FB_DATA_DIR")
    if env:
        return env
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(repo_root, "..", "data", "raw")


# Summoner's Rift map bounds documented in DATA_SPEC §1.4 (x, y in
# [300, 16000]). The game snapshot carries no usable bounds object, so
# normalisation uses this fixed, documented range.
RIFT_MIN = 300.0
RIFT_MAX = 16000.0


def normalise_xy(x: float, y: float) -> tuple[int, int]:
    """Map raw Rift coordinates to the 0-1000 contract grid (clamped)."""
    nx = (x - RIFT_MIN) / (RIFT_MAX - RIFT_MIN) * 1000.0
    ny = (y - RIFT_MIN) / (RIFT_MAX - RIFT_MIN) * 1000.0
    return (round(min(1000.0, max(0.0, nx))),
            round(min(1000.0, max(0.0, ny))))
