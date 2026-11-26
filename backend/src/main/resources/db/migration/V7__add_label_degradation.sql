-- V7: performance degradation with each labels upload (roadmap task 3.4).
--
-- The engine compares the metrics with the reference's performance baseline.
-- Its result is stored as returned. Uploads made before V7 have none (NULL).

ALTER TABLE run_labels
    ADD COLUMN degradation JSONB,
    ADD CONSTRAINT ck_run_labels_degradation_object
        CHECK (degradation IS NULL OR jsonb_typeof(degradation) = 'object');
