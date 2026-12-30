# Training monitor review

The web monitor is a fictional exercise surface. It has no medical-device connection, clinical interpretation, energy advice, treatment algorithm, outcome prediction or claim to reproduce a particular monitor. Synchronized cardioversion, pacing and AED operation are unavailable. A clinical educator still needs to approve the teaching patterns, scenario choices and interactions before use in a course.

## Data and authority

The gateway calls `applyDevice` inside the authorized exercise transaction. The state belongs to one exercise, fictional patient and device member. Starting an acquisition or charge reserves a unique operation. Completing, cancelling or consuming it requires that same operation ID. The server checks its own timestamps and phase. A shock consumes the confirmed charge in the transaction. Only an enabled scenario transition or an instructor can change physiology. The simulation's charge duration, expiry and legacy energy choices are UI parameters for the exercise.

The client requests completion only while its original component owns the operation. Session, patient and device changes remount the panel. A reload cannot complete a previous operation or shock with an inherited charge. Select **Annuller** or **Aflad** to clear an interrupted operation. Power-off, pause, revocation or closure invalidates pending work. A confirmation that fails or races another server revision requires checking the current state. Do not retry a shock on uncertain acknowledgement.

The monitor projects only current connected channels and this device's own latest captures. A waveform marked **Live** follows current scenario parameters. **Målinger** shows the last accepted snapshot of each type, stamped with its acquisition time. Numeric zero remains zero. Missing values are omitted or explicitly null. A disconnected sensor has no live output. An artefact is a marked, non-measuring signal. A failed acquisition is an exercise log entry without an observation or successful trigger. A captured BP needs both components. A pulse alone cannot complete an SpO₂ measurement, and respiratory rate alone cannot complete an EtCO₂ measurement.

## ECG and drawing limitations

The instructor explicitly selects a schematic pattern and an appropriate rate. The software does not infer a rhythm from a diagnosis. Unsupported or absent signals have no default tracing. The educational strip uses its own versioned numeric recipe. The saved ECG and review export use the same recipe and UTC acquisition timestamp. Preserve the v1 renderer when introducing new versions. The debrief retains each acquisition even after a later strip is obtained. PPJ receives the acquisition reference, never a diagnosis or tracing interpretation.

The live curves and 12-lead sheet are original programmatic illustrations. The old named JPEGs have no verified licence or provenance here and are not used in the active display or export. Fiducial positions, voltages, morphology, artifactual noise and lead weights are illustrative. No ST analysis, pathology-specific localizations, real signal acquisition or clinical calibration are implemented. The display is for practicing the sequence of actions and discussing observations. It does not validate diagnostic ECG interpretation.

Orientation references for educator review, without copying diagrams or endorsing a treatment protocol

- [Open RN, Chapter 7, Interpret Basic ECG](https://www.ncbi.nlm.nih.gov/sites/books/NBK594493/) covers the 12-lead layout.
- [NCBI Bookshelf, EKG Rhythm](https://www.ncbi.nlm.nih.gov/books/NBK555952/) and [University of Pennsylvania, ECG rhythm strips](https://mss.apps.dental.upenn.edu/medical-emergencies/ecg-rhythm-strips/) provide examples of rhythm characteristics.
- [OpenAnesthesia, Capnography](https://www.openanesthesia.org/keywords/capnography/) describes the time-based curve.
- [Recent advances in pulse oximetry](https://pmc.ncbi.nlm.nih.gov/articles/PMC2948314/) discusses plethysmographic morphology.

## Educator checks before release

1. Confirm each fictional scenario's units, available observations and intended pattern/rate. Check for contradictory manually selected combinations. Verify the pattern changes only on an explicit instructor instruction.
2. With two separate clients, record measurements, introduce artefact, pause, change the scenario and restore a saved ECG. Compare the monitor, debrief and optional synthetic PPJ receipt with the same acquisition.
3. Review the manual energy menu and simulation-only delays with educators. Test rapid discharge, a single simulated shock, interruptions and device revocation. Verify that no shock alone selects a new clinical state.
4. Confirm controls and timestamps are readable on the course's actual tablets and phones, including small landscape windows, reduced motion and keyboard use.
