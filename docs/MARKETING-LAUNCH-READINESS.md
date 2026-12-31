# Marketing launch readiness

The authenticated Marketing Overview now explains the saved prerequisites for each candidate instead of leaving the owner to discover them through a rejected publishing action.

The server returns a per-campaign `launchReadiness` summary in FORGE mode. Its operating-model checks share the same calculation used by website publication and social dispatch: the current FORGE profile, owner-attested evaluated/deployed model evidence, matching candidate and the exact paid-pilot / three-annual-tier catalogue. Only booleans and the blueprint version are added; private evidence text and credentials are not copied into the checklist.

The checklist links directly to Operating model, Website & domain, Connections, Social campaigns and Results. It distinguishes an active project, model evidence, offer alignment, website destination, cached usable LinkedIn accounts, current video approval and recorded experiments. Archived projects retain readable evidence and cannot gain launch permission.

Website publication is independent of Postiz and video preparation. LinkedIn scheduling requires a destination, an available saved LinkedIn account and at least one editable draft with exactly one HTTPS video, the script and current media/video approvals. Already scheduled approved posts are counted separately. The summary does not call any AI or publishing provider. Actual scheduling still verifies accounts with Postiz and requires explicit approval and a future start time; dispatch retains all existing checks. A saved automation setting is labelled as such, rather than proof that delivery succeeded.

The publish and scheduling controls reflect known blockers. Existing sites keep their installation instructions and are never replaced. Measurements remain separate from readiness: page requests, qualified enquiries and confirmed posts do not establish revenue or product-market fit. Model evidence remains an owner attestation, not an independent FORGE audit. Legacy snapshots without the new summary retain the previous interface. FORGE finalization copy now describes the original-count 20% Sales selection (10 → 6 → 4 → 2); one-idea projects retain their idea. Legacy projects retain half-selection copy.

## Validation

- Full regression: **730 passed, 0 failed, 0 skipped**, approximately 206 seconds. Standalone portfolio/migration checks also passed.
- After the final control/copy adjustment, all **14 Marketing dashboard/UI tests** passed, including legacy records without project parameters.
- HTTP coverage compares checklist blockers with actual publication rejections for missing evidence, another candidate and price mismatch. Reads make no Postiz account request and expose no additional model evidence or secrets.
- Pure readiness cases cover independent website launch, disabled/wrong-network accounts, approval invalidation, duplicate media, uncertain delivery, short scripts, archived projects and already scheduled posts.
- Browser verification used explicitly synthetic local data and production UI files: the checklist displayed correctly, action links selected Connections and Results, and finalization remained disabled without measurements. No console errors were recorded. Nothing was published, generated or sent by this verification.

No schema migration or dependency change is needed. Hetzner still needs the normal deployment update; this source change does not deploy the server or supply actual model evidence, video approval or a Postiz connection for the earlier live test project.
