# India Google Places live benchmark

## Scope

The existing fixture contains 120 representative queries across all 28 Indian states and 8 Union Territories, with education, streets, points of interest, hostels, buildings, postal codes and regional-script cases.

The existing benchmark script checks whether one of the top five Places Autocomplete predictions matches the expected name, then verifies that the selected Place Details result resolves inside India and the expected state. The acceptance threshold is 114/120 (95%).

This is a representative search benchmark, not proof that every Indian location is indexed or that a pin is at the exact pickup entrance. Entrance-level precision needs a separate coordinate ground-truth dataset and manual review.

## Live run

1. Add a restricted Google Places API key as the repository Actions secret `GOOGLE_MAPS_SERVER_KEY`. Do not commit it or paste it into source code.
2. Confirm Places API (New) is enabled and billing, quotas and API restrictions are configured in the matching Google Cloud project.
3. In GitHub Actions, run **India Google Places Live Benchmark** manually and select `yes` for the billable-request confirmation.
4. The script uses the India region restriction, a fresh session token per query, minimal field masks, no persistent response cache and a bounded request delay.
5. Review the pass count, state/UT breakdown and failed case IDs in the workflow log. A score below 95% fails the workflow.

The live run makes up to 120 Autocomplete requests plus up to 120 Place Details requests. Abandoned sessions can be billed per request, so review the current Google Maps Platform pricing and quota before running. The workflow does not run on push or pull request events.
