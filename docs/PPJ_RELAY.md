# Optional PPJ observation relay

Only for fictional simulations. The contract pin is **SimulationObservationEvent 1.0** and **PpjIntegrationReceiptV1 1.0** at PPJ commit `518cf9dd0452f25da2651da6d7d17e79b23267db`, based on CF canonical device event v1 at `4038df7956e7a65048fe437942a9e5be5bdc05ae`. The golden vectors in [relay-v1.json](../tests/relay-v1.json) cover nine outputs, including a draft, a true zero, a trace reference and a non-vital device event. These vectors passed both the pinned PPJ validator and its in-memory ingestor including duplicate delivery. This only tests wire compatibility. That ingestor does not enforce assignment, transactional storage, authentication or immutable histories.

## Projection

One immutable capture can contain independent observations. Use its ID plus a deterministic observation type suffix for each PPJ event and its server revision as sequence number. Scope and deduplicate on the verified session, exercise, device and event ID. A changed payload under a previously accepted key is a conflict. ISO measurement and generation times stay fixed on retry. Only server-verified fields cross the boundary. Never relay raw payloads, instructor material, rhythm labels or a substitute value for a missing reading.

| Device event | PPJ observation | Unit |
| --- | --- | --- |
| SAT | SPO2 and HEART_RATE when present | %, bpm |
| NIBP | NIBP, both systolic and diastolic | mmHg |
| ETCO2 | ETCO2 and RESPIRATORY_RATE when present | kPa, breaths/min |
| TEMP | TEMPERATURE | °C |
| BS | BLOOD_GLUCOSE | mmol/L |
| EKG12 | ECG_12_LEAD_ACQUIRED with an opaque frozen trace reference | event |
| SHOCK | SHOCK in device history only | event |

Other device actions stay in CF. ECG metadata conveys the original capture reference, never a new lookup of the patient's current rhythm. PPJ needs a separate authorised read of a frozen strip before it can display an image. Receipt correlation is the exact child event ID. Only ACCEPTED and DUPLICATE terminate successfully. CONFLICT and REJECTED require review.

## Authority

The PPJ service owns journal writes. Its receiver must authenticate CF, verify the fictional scope, active session and entitled mapping, check the exact assignment version and reciprocal current unit assignment, deduplicate transactionally and append the receipt and immutable observation together. A missing patient is only valid for a specifically authorised incident/unit draft. PPJ must attach a draft once, without mutating its measurements or allowing attachment to a second patient. A stale delivery must never be remapped to the next patient. None of the observation endpoints can issue commands or change patient physiology.

## Runtime and release boundary

The production handler has no PPJ transport. The protected `review/cf-2027-simulation-workflow` deployment can pair to a named synthetic PPJ sandbox. Bind three additional secrets only to this Git branch in Preview. Set `CF_REHEARSAL_RECEIVER` to the exact HTTPS sandbox origin plus `/api/observations`. Set `CF_REHEARSAL_RELAY_TOKEN` to the receiver's random 32-byte hex credential. Use an independent random `CF_REHEARSAL_CONTROL` for the private PPJ rehearsal runner. Never put these in a browser, a URL or a public CI job.

The server-only control route accepts bind, inspect and revoke for the fictional exercise, A1 and one existing active monitor. PPJ verifies the assignment and reciprocal versions in its own transaction on every delivery. The browser has no grant creation command. The private PPJ rehearsal runs the actual receiver behind a credential gate, deliberately loses a successful response and verifies the retry. Once that sandbox stops, new CF sessions remain standalone until the next isolated pairing. Rotate the rehearsal credentials and point the branch at the new sandbox before a new run. The ordinary CF emulator suite continues to use a synthetic receiver.

The opt-in server adapter expects one explicitly paired source device per exercise. A trusted provisioning service must authorise an active, time-bounded `RelayLink` at `simulationSessions/{exerciseId}/ppj/link` and increment the assignment version whenever ownership changes. It must revoke the link on withdrawal of access. The PPJ session, incident and unit are mandatory. The patient is explicitly null for a draft. Other devices remain local. The aggregate receipt counters refer to the paired stream.

The CF commit stores immutable observation bodies in `ppjOutbox` under that same exercise. Delivery attempts only update receipt and retry state. Each authorised poll or command checks at most eight due items, checks the current link and exercise membership, and claims each before sending outside the retryable transaction. A lost response reuses the same ID and body. A request times out after three seconds. Transient errors back off for one, two and four seconds with at most four attempts. A six-second lease limits duplicate sends after a worker crash. Expired mappings, revoked devices, closed exercises, conflicting or mismatched receipts and exhausted retries stop delivery with a visible failure. Unsent items persist while no authorised client is polling. Do not recapture or retarget to fix a receipt. Reconcile the original event ID with the receiving service first.

Before enabling a real connection, jointly verify the PPJ receiver URL, its credential and revocation model, exercise-to-unit provisioning and reciprocal assignment changes. `authenticatedTransport` supports explicit server-only HTTPS bearer authentication, forbids redirects and has no implicit runtime configuration. Review the receiver's authorization, deduplication, historical attachment, device event handling and retention against these fixtures in an isolated connected deployment. A PPJ rejection never rolls back a saved local exercise.
