"""Tests for the Flagstone Python Client. Mocks HTTP via ``responses``."""
from __future__ import annotations

import json

import pytest


def _have(mod: str) -> bool:
    try:
        __import__(mod)
        return True
    except Exception:
        return False


HAVE_RESPONSES = _have("responses")
HAVE_REQUESTS = _have("requests")


def test_rejects_invalid_api_key() -> None:
    from flagstone import Client

    with pytest.raises(ValueError):
        Client(api_key="not-a-flagstone-key")


def test_accepts_valid_api_keys() -> None:
    from flagstone import Client

    Client(api_key="flg_sk_abc")
    Client(api_key="flg_ck_abc")
    Client(api_key="flg_dk_abc")


@pytest.mark.skipif(
    not (HAVE_RESPONSES and HAVE_REQUESTS),
    reason="requires `requests` + `responses` to mock HTTP",
)
def test_fetch_config_sets_etag_and_ruleset() -> None:
    import responses
    import requests
    from flagstone import Client

    @responses.activate
    def _run() -> None:
        responses.add(
            responses.GET,
            "http://example.test/api/v1/sdk/v1/config",
            json={"etag": "e1", "flags": [], "segments": []},
            status=200,
            headers={"ETag": '"e1"'},
        )
        c = Client(api_key="flg_sk_abc", base_url="http://example.test", http_session=requests.Session())
        ok = c._fetch_config()  # noqa: SLF001
        assert ok is True
        assert c._ruleset is not None  # noqa: SLF001
        assert c._etag == '"e1"'  # noqa: SLF001

    _run()


@pytest.mark.skipif(
    not (HAVE_RESPONSES and HAVE_REQUESTS),
    reason="requires `requests` + `responses` to mock HTTP",
)
def test_fetch_config_handles_304() -> None:
    import responses
    import requests
    from flagstone import Client

    @responses.activate
    def _run() -> None:
        responses.add(
            responses.GET,
            "http://example.test/api/v1/sdk/v1/config",
            status=304,
        )
        c = Client(api_key="flg_sk_abc", base_url="http://example.test", http_session=requests.Session())
        c._etag = '"e1"'  # noqa: SLF001
        ok = c._fetch_config()  # noqa: SLF001
        assert ok is False
