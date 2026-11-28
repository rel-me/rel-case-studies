# Verify the study's assessment comparisons

## User request

> **[507 Riverview Dr](https://rel.me/case-studies/prop13-santa-cruz?location=\&q=\&type=\&sort=assessment-percent-gap\&direction=desc\&areas=santa-cruz-city%2Clive-oak%2Ccapitola%2Csoquel\&layout=map\&property=42d0cfe25cfac9) has assessed value of 772.. this is wrong... must be a bug to fix... after fixing, go through all the highest value difference and percentage diff and verify the results**

## Delegated prompt to GPT-6 Luna

> Monitor the verified assessments PR after it opens. Check GitHub checks and run the study suite if checks are absent. Review the county assessment source validation, the 507 Riverview regression, and fiscal year selection. Fix related failures on the PR branch and recheck after changes. Leave live deployment and private data verification to me.

### Delegated follow-up

> Proceed with the fiscal-year guard and test. I have no pending code edits in that section. The current export passed an independent structural audit of all 16,522 comparisons and I am verifying 507’s live county bill through a separate REL Session. I will regenerate the export after your changes and recheck the audit.

> Recheck PR #29 at the updated head after the fiscal-year correction. Confirm GitHub check status and the local study suite. Keep live deployment and private records untouched.
