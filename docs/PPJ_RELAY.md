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
