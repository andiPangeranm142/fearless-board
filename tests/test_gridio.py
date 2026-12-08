"""Tests for the streaming .zst reader (frame boundaries, bad JSON, NaN)."""

import io
import json

import pytest
import zstandard

from pipeline.gridio import InputIntegrityError, stream_jsonl_zst


def _compress(raw: bytes) -> bytes:
    return zstandard.ZstdCompressor().compress(raw)


def _write(tmp_path, name, raw: bytes) -> str:
    p = tmp_path / name
    p.write_bytes(raw)
    return str(p)


def test_valid_file_streams(tmp_path):
    rows = [{"id": 1, "events": []}, {"id": 2, "events": []}]
    raw = b"\n".join(json.dumps(r).encode() for r in rows) + b"\n"
    got = list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))
    assert got == rows


def test_final_record_without_newline_accepted(tmp_path):
    raw = b'{"id": 1}\n{"id": 2}'
    got = list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))
    assert [g["id"] for g in got] == [1, 2]


def test_truncated_frame_rejected(tmp_path):
    raw = b'{"id": 1}\n{"id": 2}\n'
    full = _compress(raw)
    # Cut the compressed stream mid-frame: records survive, frame does not.
    got_path = _write(tmp_path, "a.zst", full[: len(full) // 2])
    with pytest.raises(InputIntegrityError, match="truncated zstd frame"):
        list(stream_jsonl_zst(got_path))


def test_truncated_final_record_rejected(tmp_path):
    raw = b'{"id": 1}\n{"id": 2'
    with pytest.raises(InputIntegrityError, match="truncated final record"):
        list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))


def test_malformed_json_names_file_and_line(tmp_path):
    raw = b'{"id": 1}\n{not json}\n'
    with pytest.raises(InputIntegrityError, match="line 2"):
        list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))


def test_nan_rejected(tmp_path):
    raw = b'{"id": 1, "x": NaN}\n'
    with pytest.raises(InputIntegrityError, match="NaN"):
        list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))


def test_non_object_record_rejected(tmp_path):
    raw = b'[1, 2, 3]\n'
    with pytest.raises(InputIntegrityError, match="expected a JSON object"):
        list(stream_jsonl_zst(_write(tmp_path, "a.zst", _compress(raw))))


def test_empty_file_rejected(tmp_path):
    with pytest.raises(InputIntegrityError, match="truncated zstd frame"):
        list(stream_jsonl_zst(_write(tmp_path, "a.zst", b"")))
