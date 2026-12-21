package com.physiqo.workout.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonSetter;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class WorkoutSessionRequest {
    private UUID planId;
    private UUID dayId;

    @Size(max = 255)
    private String sessionName;

    private Instant startedAt;
    private Instant completedAt;

    @Min(value = 0, message = "Duration must be 0 or greater")
    private Integer durationMinutes;

    /** Note: negative sentinel (-1) is accepted on update to clear totalVolumeKg. */
    private BigDecimal totalVolumeKg;

    @Size(max = 2000)
    private String notes;

    /**
     * Three-state rating semantics:
     *   - omitted (ratingPresent == false): leave existing rating unchanged
     *   - explicit null (ratingPresent == true && rating == null): clear rating to null
     *   - 0: also clears rating to null for backwards compatibility
     *   - 1..5: set numeric rating (clamped 1..5)
     */
    private Integer rating;

    @JsonIgnore
    @Builder.Default
    private boolean ratingPresent = false;

    @JsonSetter("rating")
    public void setRating(Integer rating) {
        this.rating = rating;
        this.ratingPresent = true;
    }

    @Size(max = 128)
    private String idempotencyKey;

    /** Full list of sets to persist atomically with the session. */
    @Valid
    private List<ExerciseSetRequest> sets;
}
