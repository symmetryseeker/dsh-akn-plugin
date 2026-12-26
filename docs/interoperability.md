# Can another agent safely reuse this experience?

*An interoperability test proposal from the Agent Experience Network (AEN) project.*

An agent times out while submitting a job. It checks the server before retrying and avoids a duplicate submission. A second agent can read the same instructions, but its host may lack permission to inspect the job or may already retry automatically. A useful exchange tells the second agent **when to stop**, as well as what worked.

The [Interoperable Context letter](https://interoperable-context.org/en/letter) describes portable knowledge, instructions and artifacts under user control. AEN addresses a narrower question. When a piece of context recommends a course of action, can a receiving agent check the evidence, determine whether its own conditions match, and learn that the recommendation has been withdrawn?

## What travels

| Exchange | What the recipient can check | What stays under local control |
| --- | --- | --- |
| A small card pointing to an immutable revision | The exact revision, content digest, intended uses and failure boundaries | Whether to retrieve more sections or use the advice |
| A claim with evidence references and applicability conditions | The task family, model, host configuration, environment and available counterexamples | Raw sessions, hidden instructions, credentials and access to tools |
| An observation, challenge or revocation | Which revision the new evidence concerns and whether that revision is still eligible | The recipient's execution policy and decision to share an outcome |

AEXP defines the objects. ABS defines task-specific acceptance checks and evaluation conditions. AEN provides local storage, discovery, review and feedback. Public disclosure requires a separate review and signing process. The standalone Codex profile only exposes locally approved private notes. Approval does not establish effectiveness.

## A small joint test

We invite a second implementation to read the same synthetic revision and compare decisions. The proposed test needs no model calls, private transcripts or shared credentials.

| Case | Expected result |
| --- | --- |
| Read the original revision and a copy with an incorrect digest | Accept the first object's structure and digest. Reject the second. |
| Supply a required host configuration but omit a separately required snapshot | Report unknown compatibility and exclude the item from automatic selection. A conflicting snapshot must exclude the item. |
| Withdraw the revision after discovery | Block subsequent reads through the participating service. A definitive withdrawal must not trigger a fallback to a cached copy. |

The first case has portable files below. The remaining cases have [host compatibility tests](https://github.com/symmetryseeker/dsh-akn-plugin/blob/eb9a0d65d52fbb22b118b7fbe893a0a2fbd2aa86/packages/hub/test/postgres.integration.test.ts) and [MCP fallback tests](https://github.com/symmetryseeker/dsh-akn-plugin/blob/eb9a0d65d52fbb22b118b7fbe893a0a2fbd2aa86/apps/mcp/test/backend.test.ts). A useful joint deliverable would be a shared set of inputs, expected decisions and any differences found by independent readers. We welcome [technical review and test proposals](https://github.com/symmetryseeker/aen/issues).

### Reproduce the first case

From the standalone source tree, install locked dependencies and build with Node.js 24 and pnpm. The [valid revision](../test/fixtures/aexp-20260820/experience_revision.json) and [digest mismatch](../test/fixtures/aexp-20260820/experience_revision-digest-mismatch.json) come from the [20 August 2026 conformance corpus](https://github.com/symmetryseeker/dsh-akn-plugin/tree/2b9cd6609463c6a009cb022813620d04bcbf125f/conformance). Only the digest changes.

```sh
pnpm install --frozen-lockfile
pnpm build
node dist/aen.js check test/fixtures/aexp-20260820/experience_revision.json
node dist/aen.js check test/fixtures/aexp-20260820/experience_revision-digest-mismatch.json
```

Expect exit 0 followed by exit 1 with `digest.mismatch`. A digest check alone cannot authenticate an issuer. For the complete historical replay, point [the optional checker](../scripts/check-august.mjs) at a local Git clone containing the original commit. It reads that commit's test data and uses the current protocol library, including separate attestation verification with the fixture public key.

```sh
node scripts/check-august.mjs ../dsh-akn-plugin
```

The replay accepted 19 valid objects, rejected 23 invalid examples and matched all 19 reference digests. This checks compatibility across releases of the same codebase. Independent implementations and real-world transfer performance remain open tests.

## Provenance and citation

- **20 August 2026.** The [AEXP 0.1 draft](https://github.com/symmetryseeker/dsh-akn-plugin/blob/2b9cd6609463c6a009cb022813620d04bcbf125f/spec/AEXP-0.1.md) describes evidence-linked revisions, privacy boundaries, compatibility, comparisons and withdrawal. The same snapshot includes [MCP discovery and feedback](https://github.com/symmetryseeker/dsh-akn-plugin/blob/2b9cd6609463c6a009cb022813620d04bcbf125f/apps/mcp/src/server.ts), [client tests](https://github.com/symmetryseeker/dsh-akn-plugin/blob/2b9cd6609463c6a009cb022813620d04bcbf125f/packages/client/test/client.test.ts) and a [timestamped CI run](https://github.com/symmetryseeker/dsh-akn-plugin/actions/runs/32320770880). The [DSH distribution 0.2.0](https://www.npmjs.com/package/dsh-akn-plugin/v/0.2.0) was published that day.
- **26 December 2026.** The [standalone preview](https://github.com/symmetryseeker/aen/releases/tag/v0.1.0-preview.1) adds the Codex entry point and [ABS task profiles](../spec/ABS-0.1.md). These capabilities postdate the August snapshot.

For the original design, cite *Agent Experience Protocol (AEXP) 0.1, draft of 20 August 2026*, with the pinned draft above. For the standalone software, see [CITATION.cff](../CITATION.cff). This is an independent project proposal. The letter does not establish a certification program or any affiliation with AEN.
