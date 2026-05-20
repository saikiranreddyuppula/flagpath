"""Flagstone Python client."""
from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, List, Mapping, Optional

from .eval import WasmEvaluator, find_default_wasm


_FLUSH_AT_EVENTS = 100
_FLUSH_INTERVAL_S = 30.0


@dataclass
class Reason:
    """Structured evaluation reason.

    The wire shape (kind / rule_id / prerequisite_flag / prerequisite_variant /
    error_code) matches the Rust backend evaluator and every other Flagstone
    SDK so consumers see the same JSON regardless of evaluation path.
    """

    kind: str
    rule_id: Optional[str] = None
    prerequisite_flag: Optional[str] = None
    prerequisite_variant: Optional[str] = None
    error_code: Optional[str] = None


@dataclass
class EvalResult:
    variant: str
    value: Any
    reason: Reason


def _normalize_reason(raw: Any) -> Reason:
    """Coerce a wire-format reason into the structured ``Reason`` dataclass.

    Accepts either the canonical object form (``{"kind": ..., "rule_id": ...}``)
    or the legacy colon-string form (``"RULE_MATCH:r1"``) for graceful
    upgrades from older WASM builds.
    """
    if isinstance(raw, dict):
        return Reason(
            kind=str(raw.get("kind") or "ERROR"),
            rule_id=raw.get("rule_id") or None,
            prerequisite_flag=raw.get("prerequisite_flag") or None,
            prerequisite_variant=raw.get("prerequisite_variant") or None,
            error_code=raw.get("error_code") or None,
        )
    if isinstance(raw, str) and raw:
        head, _, tail = raw.partition(":")
        if head in ("RULE_MATCH", "TARGETING_MATCH"):
            return Reason(kind="TARGETING_MATCH", rule_id=tail or None)
        if head in ("DEFAULT", "FALLTHROUGH"):
            return Reason(kind="FALLTHROUGH")
        if head == "PREREQUISITE_FAILED":
            return Reason(kind="PREREQUISITE_FAILED", prerequisite_flag=tail or None)
        if head == "FLAG_NOT_FOUND":
            return Reason(kind="ERROR", error_code="FLAG_NOT_FOUND")
        if head == "ERROR":
            return Reason(kind="ERROR", error_code=tail or None)
        return Reason(kind=head)
    return Reason(kind="ERROR", error_code="UNKNOWN")


class _Event:
    __slots__ = ("flag_key", "variant", "ts")

    def __init__(self, flag_key: str, variant: str) -> None:
        self.flag_key = flag_key
        self.variant = variant
        self.ts = datetime.now(timezone.utc).isoformat()

    def to_dict(self) -> dict:
        return {"flagKey": self.flag_key, "variant": self.variant, "ts": self.ts}


class Client:
    """Polls config + evaluates flags locally via core.wasm."""

    def __init__(
        self,
        api_key: str,
        base_url: str = "http://localhost:8080",
        poll_interval_seconds: float = 30.0,
        wasm_path: Optional[str | Path] = None,
        logger: Optional[logging.Logger] = None,
        http_session: Any = None,
    ) -> None:
        if not api_key:
            raise ValueError("api_key is required")
        if not (
            api_key.startswith("flg_sk_")
            or api_key.startswith("flg_ck_")
            or api_key.startswith("flg_dk_")
        ):
            raise ValueError(
                "api_key must be a Flagstone key (flg_sk_, flg_ck_, flg_dk_ prefix)"
            )
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.poll_interval_seconds = poll_interval_seconds
        self.logger = logger or logging.getLogger("flagstone")
        self._session = http_session
        self._wasm_path = Path(wasm_path) if wasm_path else None

        self._evaluator = WasmEvaluator()
        self._ruleset: Optional[dict] = None
        self._etag: Optional[str] = None
        self._stop_event = threading.Event()
        self._poll_thread: Optional[threading.Thread] = None
        self._flush_thread: Optional[threading.Thread] = None
        self._events: List[_Event] = []
        self._events_lock = threading.Lock()
        self._started = False

    # ---- lifecycle -----------------------------------------------------

    def start(self) -> None:
        if self._started:
            return
        path = self._wasm_path or find_default_wasm()
        if path is None:
            raise FileNotFoundError(
                "core.wasm not found - run `make -C sdks/core-go wasm` "
                "or pass wasm_path= to Client."
            )
        self._evaluator.load(path)
        self._fetch_config()
        self._poll_thread = threading.Thread(
            target=self._poll_loop, name="flagstone-poll", daemon=True
        )
        self._poll_thread.start()
        self._flush_thread = threading.Thread(
            target=self._flush_loop, name="flagstone-flush", daemon=True
        )
        self._flush_thread.start()
        self._started = True

    def stop(self) -> None:
        self._stop_event.set()
        if self._poll_thread is not None:
            self._poll_thread.join(timeout=2.0)
        if self._flush_thread is not None:
            self._flush_thread.join(timeout=2.0)
        self.flush_events()
        self._started = False

    # ---- config polling ------------------------------------------------

    def _http(self):
        if self._session is not None:
            return self._session
        import requests  # local import keeps import-time cheap

        self._session = requests.Session()
        return self._session

    def _fetch_config(self) -> bool:
        sess = self._http()
        url = f"{self.base_url}/api/v1/sdk/v1/config"
        headers = {"Authorization": f"Bearer {self.api_key}"}
        if self._etag:
            headers["If-None-Match"] = self._etag
        try:
            res = sess.get(url, headers=headers, timeout=10)
        except Exception as exc:
            self.logger.warning("flagstone: config fetch failed: %s", exc)
            return False
        if res.status_code == 304:
            return False
        if res.status_code >= 400:
            self.logger.warning(
                "flagstone: config fetch returned %s", res.status_code
            )
            return False
        etag = res.headers.get("etag") or res.headers.get("ETag")
        if etag:
            self._etag = etag
        try:
            self._ruleset = res.json()
        except json.JSONDecodeError as exc:
            self.logger.warning("flagstone: bad config JSON: %s", exc)
            return False
        return True

    def _poll_loop(self) -> None:
        while not self._stop_event.wait(self.poll_interval_seconds):
            try:
                self._fetch_config()
            except Exception as exc:  # pragma: no cover - defensive
                self.logger.warning("flagstone: poll error: %s", exc)

    # ---- evaluation ----------------------------------------------------

    def evaluate(
        self, flag_key: str, context: Optional[Mapping[str, Any]] = None
    ) -> EvalResult:
        if self._ruleset is None:
            return EvalResult(
                variant="",
                value=None,
                reason=Reason(kind="ERROR", error_code="NO_RULESET"),
            )
        try:
            r = self._evaluator.evaluate(self._ruleset, flag_key, context or {})
        except Exception as exc:
            self.logger.warning("flagstone: eval failed: %s", exc)
            return EvalResult(
                variant="",
                value=None,
                reason=Reason(kind="ERROR", error_code="EVAL_ERROR"),
            )
        result = EvalResult(
            variant=r.get("variant", ""),
            value=r.get("value"),
            reason=_normalize_reason(r.get("reason")),
        )
        self._record(flag_key, result.variant)
        return result

    def bool_variation(
        self, flag_key: str, context: Mapping[str, Any], default: bool
    ) -> bool:
        r = self.evaluate(flag_key, context)
        if r.reason.kind == "ERROR" or not isinstance(r.value, bool):
            return default
        return r.value

    def string_variation(
        self, flag_key: str, context: Mapping[str, Any], default: str
    ) -> str:
        r = self.evaluate(flag_key, context)
        if r.reason.kind == "ERROR" or not isinstance(r.value, str):
            return default
        return r.value

    def number_variation(
        self, flag_key: str, context: Mapping[str, Any], default: float
    ) -> float:
        r = self.evaluate(flag_key, context)
        if (
            r.reason.kind == "ERROR"
            or not isinstance(r.value, (int, float))
            or isinstance(r.value, bool)
        ):
            return default
        return float(r.value)

    def json_variation(
        self, flag_key: str, context: Mapping[str, Any], default: Any
    ) -> Any:
        r = self.evaluate(flag_key, context)
        if r.reason.kind == "ERROR" or r.value is None:
            return default
        return r.value

    # ---- analytics -----------------------------------------------------

    def _record(self, flag_key: str, variant: str) -> None:
        with self._events_lock:
            self._events.append(_Event(flag_key, variant))
            need_flush = len(self._events) >= _FLUSH_AT_EVENTS
        if need_flush:
            self.flush_events()

    def _flush_loop(self) -> None:
        while not self._stop_event.wait(_FLUSH_INTERVAL_S):
            self.flush_events()

    def flush_events(self) -> None:
        with self._events_lock:
            if not self._events:
                return
            batch = [e.to_dict() for e in self._events]
            self._events.clear()
        try:
            sess = self._http()
            sess.post(
                f"{self.base_url}/api/v1/sdk/v1/events",
                json={"events": batch},
                headers={"Authorization": f"Bearer {self.api_key}"},
                timeout=10,
            )
        except Exception as exc:
            self.logger.warning("flagstone: events POST failed: %s", exc)
            # batch is dropped; analytics are best-effort.
