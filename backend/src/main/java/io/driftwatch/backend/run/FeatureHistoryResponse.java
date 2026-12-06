package io.driftwatch.backend.run;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * One feature across a page of a model's runs, newest first, aligned with the run history.
 *
 * @param feature the feature name that was asked for
 * @param items one per run, in the same order as {@code GET /api/v1/models/{id}/runs}
 */
public record FeatureHistoryResponse(
    UUID modelId,
    String feature,
    List<Item> items,
    int page,
    int size,
    long totalItems,
    int totalPages) {

  /**
   * @param result the engine's {@code FeatureDriftResult} for this feature, as stored (snake_case),
   *     without the per-bin and per-category arrays; {@code null} when the run is not SUCCEEDED or
   *     did not monitor the feature
   */
  public record Item(UUID runId, RunStatus status, Instant createdAt, JsonNode result) {}

  static FeatureHistoryResponse of(
      UUID modelId, String feature, RunQueries.FeatureHistoryPage page, JsonMapper json) {
    List<Item> items =
        page.items().stream()
            .map(row ->
                new Item(
                    row.runId(),
                    row.status(),
                    row.createdAt(),
                    row.feature() == null ? null : json.readTree(row.feature())))
            .toList();
    return new FeatureHistoryResponse(
        modelId,
        feature,
        items,
        page.page(),
        page.size(),
        page.totalItems(),
        (int) ((page.totalItems() + page.size() - 1) / page.size()));
  }
}
