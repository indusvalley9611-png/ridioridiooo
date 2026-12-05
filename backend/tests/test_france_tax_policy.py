"""Synthetic tax policies used only for arithmetic tests, never approval."""
from dataclasses import replace
from datetime import date

import pytest

from backend.app.services.france_tax_policy import (
    ReviewedTaxPolicy,
    allocate_fee_tax,
    cumulative_fee_tax_refund,
)

DAY = date(2026, 12, 5)
POLICY = ReviewedTaxPolicy(
    "fixture-v1", date(2026, 1, 1), date(2026, 12, 31),
    "synthetic-accountant-fixture", "inclusive", 2000,
    "reportable", "synthetic-reporting-fixture",
)


def test_inclusive_tax_only_on_platform_fee():
    result = allocate_fee_tax(1200, DAY, POLICY)
    assert result.net_fee_cents == 1000
    assert result.vat_cents == 200
    assert result.policy_version == "fixture-v1"


def test_explicit_not_charged_policy():
    policy = replace(POLICY, vat_mode="not_charged", vat_rate_basis_points=0)
    assert allocate_fee_tax(200, DAY, policy).net_fee_cents == 200
    assert allocate_fee_tax(200, DAY, policy).vat_cents == 0


@pytest.mark.parametrize("policy,day", [(None, DAY), (POLICY, date(2027, 1, 1))])
def test_missing_or_expired_policy_blocks_calculation(policy, day):
    with pytest.raises(ValueError):
        allocate_fee_tax(200, day, policy)


@pytest.mark.parametrize("gross", [-1, True, 2.5, 1000001])
def test_invalid_fee(gross):
    with pytest.raises(ValueError):
        allocate_fee_tax(gross, DAY, POLICY)


@pytest.mark.parametrize("changes", [
    {"accountant_reference": ""},
    {"reporting_evidence_reference": ""},
    {"version": ""},
    {"vat_rate_basis_points": 0},
    {"vat_rate_basis_points": -1},
    {"vat_mode": "unknown"},
    {"reporting_status": "unknown"},
    {"effective_until": date(2025, 1, 1)},
    {"reporting_status": "excluded_operator", "effective_until": date(2027, 1, 1)},
])
def test_invalid_policy(changes):
    with pytest.raises(ValueError):
        replace(POLICY, **changes)


def test_partial_refunds_conserve_original_tax():
    original = allocate_fee_tax(173, DAY, POLICY)
    tax_total = 0
    net_total = 0
    for previous in range(173):
        result = cumulative_fee_tax_refund(173, previous, 1, DAY, POLICY)
        tax_total += result.vat_cents
        net_total += result.net_fee_cents
    assert tax_total == original.vat_cents
    assert net_total == original.net_fee_cents


@pytest.mark.parametrize("original,prior,new", [(200, 100, 101), (200, 0, 0), (200, -1, 1), (200, 0, True)])
def test_invalid_refund(original, prior, new):
    with pytest.raises(ValueError):
        cumulative_fee_tax_refund(original, prior, new, DAY, POLICY)
