"""Explicitly reviewed French fee-tax policy; no default VAT/DAC7 determination.

This is a calculation primitive, not a tax filing or evidence of approval.
A future service must load a verified policy from restricted records, never
accept the policy or approval reference from checkout request data.
"""
from dataclasses import dataclass
from datetime import date
from typing import Literal

VATMode = Literal["inclusive", "not_charged"]
ReportingStatus = Literal["reportable", "excluded_operator"]


@dataclass(frozen=True)
class ReviewedTaxPolicy:
    version: str
    effective_from: date
    effective_until: date
    accountant_reference: str
    vat_mode: VATMode
    vat_rate_basis_points: int
    reporting_status: ReportingStatus
    reporting_evidence_reference: str

    def __post_init__(self):
        if not all(isinstance(s, str) and s.strip() for s in (
            self.version, self.accountant_reference, self.reporting_evidence_reference
        )):
            raise ValueError("Version and review references required")
        if self.effective_from > self.effective_until:
            raise ValueError("Invalid effective dates")
        if self.vat_mode not in ("inclusive", "not_charged"):
            raise ValueError("VAT treatment must be explicit")
        if self.reporting_status not in ("reportable", "excluded_operator"):
            raise ValueError("Reporting determination required")
        if type(self.vat_rate_basis_points) is not int or not 0 <= self.vat_rate_basis_points <= 10000:
            raise ValueError("Invalid VAT rate")
        if (self.vat_mode == "not_charged") != (self.vat_rate_basis_points == 0):
            raise ValueError("VAT rate and treatment do not match")
        if self.reporting_status == "excluded_operator" and self.effective_from.year != self.effective_until.year:
            raise ValueError("Excluded-operator evidence must be renewed annually")


@dataclass(frozen=True)
class FeeTaxAllocation:
    gross_fee_cents: int
    net_fee_cents: int
    vat_cents: int
    policy_version: str


def allocate_fee_tax(
    gross_fee_cents: int, transaction_date: date, policy: ReviewedTaxPolicy | None
) -> FeeTaxAllocation:
    if policy is None or not policy.effective_from <= transaction_date <= policy.effective_until:
        raise ValueError("No applicable reviewed tax policy")
    if type(gross_fee_cents) is not int or not 0 <= gross_fee_cents <= 1000000:
        raise ValueError("Invalid platform fee")
    # The gross fee includes tax if policy explicitly requires it. Never tax
    # the driver's cost contribution by assuming it is platform fee income.
    denominator = 10000 + policy.vat_rate_basis_points
    vat = (gross_fee_cents * policy.vat_rate_basis_points + denominator // 2) // denominator
    return FeeTaxAllocation(gross_fee_cents, gross_fee_cents - vat, vat, policy.version)


def cumulative_fee_tax_refund(
    original_gross_fee_cents: int, prior_fee_refunds_cents: int, new_fee_refund_cents: int,
    original_transaction_date: date, original_policy: ReviewedTaxPolicy | None,
) -> FeeTaxAllocation:
    # Use the original policy for correction. Incremental cumulative rounding
    # prevents a series of partial reversals exceeding the original tax.
    if any(type(v) is not int or v < 0 for v in (
        original_gross_fee_cents, prior_fee_refunds_cents, new_fee_refund_cents
    )):
        raise ValueError("Invalid refund")
    after = prior_fee_refunds_cents + new_fee_refund_cents
    if new_fee_refund_cents <= 0 or after > original_gross_fee_cents:
        raise ValueError("Refund exceeds original fee")
    allocate_fee_tax(original_gross_fee_cents, original_transaction_date, original_policy)
    before_tax = allocate_fee_tax(prior_fee_refunds_cents, original_transaction_date, original_policy)
    after_tax = allocate_fee_tax(after, original_transaction_date, original_policy)
    vat = after_tax.vat_cents - before_tax.vat_cents
    return FeeTaxAllocation(new_fee_refund_cents, new_fee_refund_cents - vat, vat, after_tax.policy_version)
