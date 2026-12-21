"""Lightweight, configurable token pricing estimator (stdlib only).

NOTE: Rates below are indicative public list prices used ONLY to produce rough
per-report cost estimates when a provider returns token usage metadata. Update
rates to match your actual billing tier before publishing any cost figures.
If a model or token count is unknown, estimate_cost_usd returns None rather
than fabricating a number.
"""

from typing import Optional

# (input_usd_per_1m_tokens, output_usd_per_1m_tokens)
DEFAULT_MODEL_RATES_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-1.5-flash": (0.075, 0.30),
    "gemini-1.5-pro": (1.25, 5.00),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
}


def estimate_cost_usd(
    model_name: Optional[str],
    prompt_tokens: Optional[int],
    completion_tokens: Optional[int],
    rate_table: Optional[dict[str, tuple[float, float]]] = None,
) -> Optional[float]:
    """Return estimated USD cost for a single call, or None if inputs are unavailable."""
    if not model_name or prompt_tokens is None or completion_tokens is None:
        return None
    if prompt_tokens < 0 or completion_tokens < 0:
        return None

    table = rate_table if rate_table is not None else DEFAULT_MODEL_RATES_PER_1M
    normalized = model_name.strip().lower()

    rates = table.get(normalized)
    if rates is None:
        # Match prefix for versioned model aliases (e.g. gemini-2.0-flash-001)
        for key, candidate in table.items():
            if normalized.startswith(key):
                rates = candidate
                break

    if rates is None:
        return None

    in_rate, out_rate = rates
    cost = (prompt_tokens / 1_000_000.0) * in_rate + (completion_tokens / 1_000_000.0) * out_rate
    return round(cost, 6)
