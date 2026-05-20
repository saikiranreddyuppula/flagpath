"""OpenFeature provider for Flagstone.

Tries to import the official ``openfeature`` SDK and subclass its
``AbstractProvider``. If the SDK is not installed, falls back to a duck-typed
provider with the same method surface so consumers can still wire it up.
"""
from __future__ import annotations

from typing import Any, Mapping, Optional

from .client import Client


def _ctx(eval_ctx: Any) -> Mapping[str, Any]:
    if eval_ctx is None:
        return {}
    targeting_key = getattr(eval_ctx, "targeting_key", None)
    attributes = getattr(eval_ctx, "attributes", None)
    if attributes is None and isinstance(eval_ctx, Mapping):
        attributes = dict(eval_ctx)
    out = dict(attributes or {})
    if targeting_key:
        out.setdefault("userId", targeting_key)
    return out


def _reason(kind: str) -> str:
    """Map our reason kinds onto OpenFeature's canonical reason vocabulary."""
    if kind in (
        "TARGETING_MATCH",
        "FALLTHROUGH",
        "DISABLED",
        "PREREQUISITE_FAILED",
        "ERROR",
    ):
        return kind
    if kind == "ARCHIVED":
        return "DISABLED"
    if kind == "PREREQUISITE_CYCLE":
        return "ERROR"
    return kind or "DEFAULT"


try:  # pragma: no cover - exercised only when SDK installed
    from openfeature.provider import AbstractProvider, Metadata
    from openfeature.flag_evaluation import FlagResolutionDetails

    class FlagstoneProvider(AbstractProvider):
        """Real OpenFeature provider when openfeature-sdk is installed."""

        def __init__(self, client: Client) -> None:
            self._client = client

        def get_metadata(self) -> Metadata:
            return Metadata(name="flagstone")

        def initialize(self, evaluation_context: Any = None) -> None:  # type: ignore[override]
            if not self._client._started:  # noqa: SLF001
                self._client.start()

        def shutdown(self) -> None:  # type: ignore[override]
            self._client.stop()

        def _resolve(self, flag_key, default, ctx, kind):
            r = self._client.evaluate(flag_key, _ctx(ctx))
            if r.reason.kind == "ERROR":
                return FlagResolutionDetails(
                    value=default,
                    reason="ERROR",
                    error_code=r.reason.error_code or "GENERAL",
                )
            value = r.value
            mismatch = (
                (kind == "bool" and not isinstance(value, bool))
                or (kind == "str" and not isinstance(value, str))
                or (kind == "num" and (
                    not isinstance(value, (int, float)) or isinstance(value, bool)
                ))
                or (kind == "obj" and not isinstance(value, (dict, list)))
            )
            if mismatch:
                return FlagResolutionDetails(
                    value=default, reason="ERROR", error_code="TYPE_MISMATCH"
                )
            return FlagResolutionDetails(
                value=value, reason=_reason(r.reason.kind), variant=r.variant
            )

        def resolve_boolean_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "bool")

        def resolve_string_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "str")

        def resolve_integer_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "num")

        def resolve_float_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "num")

        def resolve_object_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "obj")

except ImportError:  # SDK not installed - duck-typed fallback.

    class FlagstoneProvider:  # type: ignore[no-redef]
        """Duck-typed OpenFeature provider; install ``openfeature-sdk`` for the real one."""

        def __init__(self, client: Client) -> None:
            self._client = client
            self.metadata = {"name": "flagstone"}

        def initialize(self, evaluation_context: Any = None) -> None:
            if not self._client._started:  # noqa: SLF001
                self._client.start()

        def shutdown(self) -> None:
            self._client.stop()

        def _resolve(self, flag_key, default, ctx, kind):
            r = self._client.evaluate(flag_key, _ctx(ctx))
            if r.reason.kind == "ERROR":
                return {
                    "value": default,
                    "reason": "ERROR",
                    "error_code": r.reason.error_code or "GENERAL",
                }
            value = r.value
            mismatch = (
                (kind == "bool" and not isinstance(value, bool))
                or (kind == "str" and not isinstance(value, str))
                or (kind == "num" and (
                    not isinstance(value, (int, float)) or isinstance(value, bool)
                ))
                or (kind == "obj" and not isinstance(value, (dict, list)))
            )
            if mismatch:
                return {"value": default, "reason": "ERROR", "error_code": "TYPE_MISMATCH"}
            return {
                "value": value,
                "reason": _reason(r.reason.kind),
                "variant": r.variant,
            }

        def resolve_boolean_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "bool")

        def resolve_string_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "str")

        def resolve_integer_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "num")

        def resolve_float_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "num")

        def resolve_object_details(self, flag_key, default_value, evaluation_context=None):
            return self._resolve(flag_key, default_value, evaluation_context, "obj")
